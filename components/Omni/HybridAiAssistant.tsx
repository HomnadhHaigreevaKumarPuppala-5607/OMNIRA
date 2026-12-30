import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Flex,
  HStack,
  IconButton,
  SimpleGrid,
  Spinner,
  Switch,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdAdd,
  MdBarChart,
  MdCheck,
  MdClose,
  MdCode,
  MdContentCopy,
  MdGraphicEq,
  MdMic,
  MdPublic,
  MdRefresh,
  MdSearch,
  MdSend,
  MdStop,
} from 'react-icons/md'
import { useGlobalContext } from '@/contexts/GlobalContext'
import { getOmniUiPalette } from '@/styles/omniTokens'
import OmniMarkdown from '@/components/Omni/OmniMarkdown'
import VoiceOrbPanel from '@/components/Omni/VoiceOrbPanel'
import {
  getConversationMessages,
  saveAiInteraction,
  type AiMessageEntity,
} from '@/lib/aiConversationStore'

type ModuleId = 'auto' | 'general' | 'krishi' | 'aapda' | 'swasthya' | 'vidya'

interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
  routedModule?: string
  provider?: string
  modelUsed?: string
  routingReason?: string
  routingDecision?: {
    task_category?: string
    complexity_label?: string
    execution_mode?: string
    capability_status?: string
    fallback_used?: boolean
  }
  citations?: Array<{ id: string; title: string; source: string }>
  safetyNotice?: string
}

interface PendingAttachment {
  name: string
  text: string
  size: number
}

export default function HybridAiAssistant() {
  const toast = useToast()
  const {
    lang,
    isOnline,
    themeMode,
    activeConvId,
    setActiveConvId,
    newChatVersion,
    bumpHistory,
    setActivePanel,
  } = useGlobalContext()
  const palette = getOmniUiPalette(themeMode)
  const isTe = lang === 'te'

  const [moduleId] = useState<ModuleId>('auto')
  const [agentMode, setAgentMode] = useState<'auto' | 'local_only'>('auto')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [voiceMode, setVoiceMode] = useState(false)
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])

  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const lastLoadedConvRef = useRef<string | undefined>(undefined)

  // Load selected conversation from Sidebar
  useEffect(() => {
    if (!activeConvId) {
      if (lastLoadedConvRef.current) {
        setTurns([])
        setLastFailedPrompt(null)
        setStreamingContent('')
        lastLoadedConvRef.current = undefined
      }
      return
    }
    if (activeConvId === lastLoadedConvRef.current) return
    lastLoadedConvRef.current = activeConvId
    let cancelled = false
    getConversationMessages(activeConvId).then((msgs: AiMessageEntity[]) => {
      if (cancelled) return
      setTurns(
        msgs.map((m) => ({
          role: m.role,
          content: m.content,
          routedModule: m.moduleId,
          provider: m.provider,
          modelUsed: m.modelUsed,
          routingReason: m.routingReason,
          citations: m.citations,
          safetyNotice: m.safetyNotice,
        })),
      )
      setLastFailedPrompt(null)
    })
    return () => {
      cancelled = true
    }
  }, [activeConvId])

  // Reset on New Chat trigger from Sidebar
  useEffect(() => {
    if (newChatVersion === 0) return
    abortRef.current?.abort()
    abortRef.current = null
    setTurns([])
    setQuery('')
    setAttachments([])
    setLastFailedPrompt(null)
    setStreamingContent('')
    setLoading(false)
    lastLoadedConvRef.current = undefined
  }, [newChatVersion])

  // Auto-scroll on new messages / stream tokens
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [turns, streamingContent, loading])

  const handleStop = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setStreamingContent('')
    setLoading(false)
  }

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      setAttachments((prev) => [
        ...prev,
        { name: file.name, text: text.slice(0, 12000), size: file.size },
      ])
      toast({ title: `Attached ${file.name}`, status: 'success', duration: 1800 })
    } catch {
      toast({
        title: 'Could not read file text',
        description: 'Attach plain text, markdown, CSV, or JSON files directly in the browser.',
        status: 'warning',
      })
    }
  }

  const runAssistantRequest = useCallback(
    async (userMsg: string, historyForCall: ChatTurn[], signal: AbortSignal) => {
      const payload = {
        module: moduleId,
        query: userMsg,
        lang,
        isOnline: agentMode === 'local_only' ? false : isOnline,
        agentMode,
        sessionId: activeConvId || `web-${moduleId}`,
        history: historyForCall.slice(-6).map((t) => ({ role: t.role, content: t.content })),
      }

      // Attempt SSE streaming first via existing /api/v1/ai/stream proxy
      let streamedText = ''
      let metaPayload: any = null
      try {
        const streamRes = await fetch('/api/v1/ai/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify(payload),
        })
        const contentType = streamRes.headers.get('content-type') || ''
        if (streamRes.ok && contentType.includes('text/event-stream') && streamRes.body) {
          const reader = streamRes.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() || ''
            for (const line of lines) {
              const trimmed = line.trim()
              if (!trimmed.startsWith('data:')) continue
              const raw = trimmed.slice(5).trim()
              if (!raw || raw === '[DONE]') continue
              try {
                const evt = JSON.parse(raw)
                if (evt.token || evt.delta) {
                  streamedText += evt.token || evt.delta
                  setStreamingContent(streamedText)
                } else if (evt.done === true || evt.answer || evt.type === 'done' || evt.type === 'complete') {
                  metaPayload = evt
                  if (evt.answer && !streamedText) streamedText = evt.answer
                }
              } catch {
                // ignore malformed chunk
              }
            }
          }
          if (streamedText) {
            return {
              answer: metaPayload?.answer || streamedText,
              routedModule: metaPayload?.routedModule || metaPayload?.module || 'general',
              provider: metaPayload?.provider || 'local',
              modelUsed: metaPayload?.modelUsed,
              routingReason: metaPayload?.routingReason,
              routingDecision: metaPayload?.routingDecision,
              citations: metaPayload?.citations || [],
              safetyNotice: metaPayload?.safetyNotice,
            }
          }
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') throw err
        // fall through to standard /api/v1/ai/query
      }

      const res = await fetch('/api/v1/ai/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.error?.message || `HTTP ${res.status}`)
      }
      return data
    },
    [activeConvId, agentMode, isOnline, lang, moduleId],
  )

  const handleSend = async (overridePrompt?: string) => {
    if (loading) return
    const baseMsg = (overridePrompt ?? query).trim()
    if (!baseMsg && attachments.length === 0) return

    const attachmentContext =
      !overridePrompt && attachments.length > 0
        ? `\n\n[Attached files:\n${attachments.map((a) => `--- ${a.name} ---\n${a.text}`).join('\n')}\n]`
        : ''
    const displayMsg = baseMsg || `Analyze attached file(s): ${attachments.map((a) => a.name).join(', ')}`
    const finalMsg = `${displayMsg}${attachmentContext}`

    if (!overridePrompt) {
      setQuery('')
      setAttachments([])
      setTurns((prev) => [...prev, { role: 'user', content: displayMsg }])
    }

    setLastFailedPrompt(null)
    setStreamingContent('')
    setLoading(true)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      const data = await runAssistantRequest(finalMsg, turns, controller.signal)
      const resolvedMod = (data.routedModule || data.module || 'general') as Exclude<ModuleId, 'auto'>
      const savedId = await saveAiInteraction({
        conversationId: activeConvId,
        moduleId: resolvedMod,
        userQuestion: displayMsg,
        assistantAnswer: data.answer,
        provider: data.provider,
        modelUsed: data.modelUsed,
        routingReason: data.routingReason,
        citations: data.citations || [],
        safetyNotice: data.safetyNotice,
      })
      lastLoadedConvRef.current = savedId
      setActiveConvId(savedId)
      bumpHistory()
      setTurns((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: data.answer,
          routedModule: resolvedMod,
          provider: data.provider,
          modelUsed: data.modelUsed,
          routingReason: data.routingReason,
          routingDecision: data.routingDecision,
          citations: data.citations,
          safetyNotice: data.safetyNotice,
        },
      ])
    } catch (err: any) {
      if (err?.name === 'AbortError') return
      setLastFailedPrompt(displayMsg)
      toast({
        title: 'Unable to reach AI service',
        description: err?.message || 'Check that FastAPI and Ollama are running.',
        status: 'error',
        duration: 3500,
      })
    } finally {
      abortRef.current = null
      setStreamingContent('')
      setLoading(false)
    }
  }

  const handleRegenerate = () => {
    const lastUser = [...turns].reverse().find((t) => t.role === 'user')
    if (!lastUser) return
    setTurns((prev) => (prev[prev.length - 1]?.role === 'assistant' ? prev.slice(0, -1) : prev))
    handleSend(lastUser.content)
  }

  const renderComposer = (centered: boolean) => {
    const hasContent = query.trim().length > 0 || attachments.length > 0

    return (
      <Box w="100%" maxW="820px" mx="auto" px={centered ? 0 : { base: 3, md: 4 }}>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.csv,.json"
          style={{ display: 'none' }}
          onChange={handleFilePick}
        />

        {attachments.length > 0 && (
          <HStack mb={2} spacing={2} flexWrap="wrap">
            {attachments.map((att, idx) => (
              <HStack
                key={`${att.name}-${idx}`}
                px={2.5}
                py={1}
                borderRadius="full"
                bg={palette.surface}
                border={`1px solid ${palette.border}`}
                spacing={1.5}
              >
                <Text fontSize="xs" color={palette.textPrimary} noOfLines={1} maxW="180px">
                  {att.name}
                </Text>
                <Box
                  as="button"
                  color={palette.textSecondary}
                  _hover={{ color: palette.textPrimary }}
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <MdClose size={14} />
                </Box>
              </HStack>
            ))}
          </HStack>
        )}

        <Box className="omni-composer-shell" borderRadius="18px" overflow="hidden">
          <Flex
            align="center"
            justify="space-between"
            px={3}
            pt={2.5}
            pb={1.5}
            gap={2}
            flexWrap="wrap"
            borderBottom={`1px solid ${palette.border}`}
          >
            <HStack spacing={1.5} flexWrap="wrap">
              {[
                { label: '[/] Tools', onClick: () => setActivePanel('plugins') },
                { label: '@ Models', onClick: () => setActivePanel('settings') },
                { label: '# Files', onClick: () => fileInputRef.current?.click() },
                {
                  label: '[!] Web Search',
                  onClick: () => setQuery('Research and summarize with sources: '),
                },
              ].map((chip) => (
                <Box
                  key={chip.label}
                  as="button"
                  px={2.5}
                  py={0.5}
                  borderRadius="8px"
                  fontSize="11.5px"
                  fontWeight="500"
                  color={palette.textSecondary}
                  bg={themeMode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)'}
                  border={`1px solid ${palette.border}`}
                  _hover={{ color: palette.textPrimary, bg: palette.surfaceHover }}
                  onClick={chip.onClick}
                >
                  {chip.label}
                </Box>
              ))}
            </HStack>

            <HStack spacing={2.5} display={{ base: 'none', sm: 'flex' }}>
              <HStack
                spacing={1.5}
                cursor="pointer"
                onClick={() => setAgentMode((m) => (m === 'auto' ? 'local_only' : 'auto'))}
                title={
                  agentMode === 'local_only'
                    ? 'Local-only offline mode active'
                    : 'Auto routing (local + approved online)'
                }
              >
                <Text fontSize="11.5px" fontWeight="600" color={palette.textSecondary}>
                  {agentMode === 'local_only' ? 'Local Only' : 'Think'}
                </Text>
                <Switch
                  size="sm"
                  colorScheme="purple"
                  isChecked={agentMode === 'auto'}
                  onChange={() => setAgentMode((m) => (m === 'auto' ? 'local_only' : 'auto'))}
                  pointerEvents="none"
                />
              </HStack>
              <HStack
                as="button"
                px={2.5}
                py={0.5}
                borderRadius="full"
                fontSize="11.5px"
                fontWeight="500"
                color={palette.textSecondary}
                bg={themeMode === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)'}
                border={`1px solid ${palette.border}`}
                spacing={1}
                _hover={{ color: palette.textPrimary, bg: palette.surfaceHover }}
                onClick={() => setQuery('Research and summarize with sources: ')}
              >
                <MdPublic size={13} />
                <Text as="span">Web Search</Text>
              </HStack>
            </HStack>
          </Flex>

          <Flex align="center" gap={2} px={3} py={2}>
            <IconButton
              aria-label="Attach file"
              icon={<MdAdd size={20} />}
              size="sm"
              variant="ghost"
              borderRadius="full"
              color={palette.textSecondary}
              _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
              onClick={() => fileInputRef.current?.click()}
            />

            <Textarea
              rows={1}
              resize="none"
              variant="unstyled"
              flex={1}
              py={1.5}
              fontSize="14.5px"
              lineHeight="1.5"
              maxH="140px"
              overflowY="auto"
              color={palette.textPrimary}
              _placeholder={{ color: palette.textSecondary }}
              placeholder={
                isTe
                  ? 'OMNIRA ని ఏదైనా అడగండి... లేదా డాక్యుమెంట్ పేస్ట్ చేయండి'
                  : 'Ask OMNIRA anything... or paste a document'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSend()
                }
              }}
            />

            <IconButton
              aria-label="Voice input"
              icon={<MdMic size={19} />}
              size="sm"
              variant="ghost"
              borderRadius="full"
              color={voiceMode ? '#38BDF8' : palette.textSecondary}
              _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
              onClick={() => setVoiceMode((v) => !v)}
            />

            <IconButton
              aria-label="Open voice mode"
              icon={<MdGraphicEq size={19} />}
              size="sm"
              variant="ghost"
              borderRadius="full"
              color={voiceMode ? '#A78BFA' : palette.textSecondary}
              _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
              onClick={() => setVoiceMode(true)}
            />

            {loading ? (
              <IconButton
                aria-label="Stop generation"
                icon={<MdStop size={18} />}
                size="sm"
                borderRadius="10px"
                bg={palette.danger}
                color="#fff"
                _hover={{ opacity: 0.9 }}
                onClick={handleStop}
              />
            ) : (
              <IconButton
                aria-label="Send message"
                icon={<MdSend size={16} />}
                size="sm"
                borderRadius="10px"
                bgGradient="linear(135deg, #38BDF8, #818CF8, #FBBF24)"
                color="#0B0F19"
                opacity={hasContent ? 1 : 0.72}
                _hover={{ filter: 'brightness(1.08)', opacity: 1 }}
                onClick={() => handleSend()}
              />
            )}
          </Flex>
        </Box>
      </Box>
    )
  }

  const isEmpty = turns.length === 0 && !loading && !streamingContent

  return (
    <Flex direction="column" h="100%" w="100%" className="omni-spatial-bg" position="relative">
      {/* Live Voice Orb Overlay (existing working component) */}
      {voiceMode && (
        <Box maxW="768px" w="100%" mx="auto" px={4} pt={3}>
          <VoiceOrbPanel
            conversationId={activeConvId}
            initialLang={lang}
            onCloseVoiceMode={() => setVoiceMode(false)}
            onTranscriptTurn={async (transcript, vLang, signal) => {
              setTurns((prev) => [...prev, { role: 'user', content: transcript }])
              const data = await runAssistantRequest(transcript, turns, signal)
              const resolvedMod = (data.routedModule || data.module || 'general') as Exclude<ModuleId, 'auto'>
              const savedId = await saveAiInteraction({
                conversationId: activeConvId,
                moduleId: resolvedMod,
                userQuestion: transcript,
                assistantAnswer: data.answer,
                provider: data.provider,
                modelUsed: data.modelUsed,
                routingReason: data.routingReason,
                citations: data.citations || [],
                safetyNotice: data.safetyNotice,
              })
              lastLoadedConvRef.current = savedId
              setActiveConvId(savedId)
              bumpHistory()
              setTurns((prev) => [
                ...prev,
                {
                  role: 'assistant',
                  content: data.answer,
                  routedModule: resolvedMod,
                  provider: data.provider,
                  modelUsed: data.modelUsed,
                  routingReason: data.routingReason,
                  citations: data.citations,
                  safetyNotice: data.safetyNotice,
                },
              ])
              return { answer: data.answer, routedModule: resolvedMod, safetyNotice: data.safetyNotice }
            }}
          />
        </Box>
      )}

      {isEmpty ? (
        /* Cosmic-glass welcome hero inspired by reference screenshot */
        <Flex
          flex={1}
          direction="column"
          align="center"
          justify="center"
          px={{ base: 4, md: 6 }}
          py={6}
          overflowY="auto"
        >
          {/* Glowing neural constellation globe SVG */}
          <Box mb={4} position="relative" w="112px" h="112px" flexShrink={0}>
            <Box
              position="absolute"
              inset="-16px"
              borderRadius="full"
              bg="radial-gradient(circle, rgba(139,92,246,0.34) 0%, rgba(56,189,248,0.18) 42%, transparent 72%)"
              filter="blur(10px)"
            />
            <svg viewBox="0 0 120 120" width="112" height="112" style={{ position: 'relative' }}>
              <defs>
                <radialGradient id="omniOrbCore" cx="50%" cy="42%" r="50%">
                  <stop offset="0%" stopColor="#E0F2FE" stopOpacity="0.95" />
                  <stop offset="35%" stopColor="#A78BFA" stopOpacity="0.58" />
                  <stop offset="72%" stopColor="#38BDF8" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#0B0F19" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="omniRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="50%" stopColor="#C084FC" />
                  <stop offset="100%" stopColor="#FBBF24" />
                </linearGradient>
              </defs>
              <circle cx="60" cy="60" r="34" fill="url(#omniOrbCore)" stroke="url(#omniRingGrad)" strokeOpacity="0.55" strokeWidth="1" />
              <g className="omni-orbit-a">
                <ellipse cx="60" cy="60" rx="52" ry="18" fill="none" stroke="url(#omniRingGrad)" strokeWidth="1.2" strokeOpacity="0.7" transform="rotate(-18 60 60)" />
                <circle cx="108" cy="48" r="2.2" fill="#67E8F9" />
              </g>
              <g className="omni-orbit-b">
                <ellipse cx="60" cy="60" rx="50" ry="15" fill="none" stroke="#A78BFA" strokeWidth="1.1" strokeOpacity="0.55" transform="rotate(24 60 60)" />
                <circle cx="16" cy="42" r="2" fill="#FDE68A" />
              </g>
              <g stroke="#E0F2FE" strokeOpacity="0.45" strokeWidth="0.7">
                <line x1="42" y1="46" x2="60" y2="38" />
                <line x1="60" y1="38" x2="78" y2="48" />
                <line x1="42" y1="46" x2="52" y2="68" />
                <line x1="52" y1="68" x2="74" y2="66" />
                <line x1="78" y1="48" x2="74" y2="66" />
                <line x1="60" y1="38" x2="52" y2="68" />
              </g>
              {[
                [42, 46, '#67E8F9'],
                [60, 38, '#FFFFFF'],
                [78, 48, '#FDE68A'],
                [52, 68, '#C4B5FD'],
                [74, 66, '#67E8F9'],
              ].map(([cx, cy, fill], idx) => (
                <circle key={idx} cx={cx as number} cy={cy as number} r="2.3" fill={fill as string} />
              ))}
            </svg>
          </Box>

          <Text
            className="omni-hero-gradient"
            fontSize={{ base: '26px', md: '38px' }}
            fontWeight="700"
            letterSpacing="-0.02em"
            lineHeight="1.18"
            mb={2}
            textAlign="center"
          >
            {isTe ? 'ఈరోజు నేను మీ ఆలోచనకు ఎలా సహాయపడగలను?' : 'How can I assist your thinking today?'}
          </Text>
          <Text
            fontSize={{ base: '12.5px', md: '13.5px' }}
            fontWeight="400"
            color={palette.textSecondary}
            mb={7}
            textAlign="center"
          >
            {isTe
              ? 'లోకల్ సర్వర్‌కు కనెక్ట్ చేయబడింది • qwen2.5-3b-instruct'
              : 'Connected to local server • Powered by qwen2.5-3b-instruct • 127.0.0.1:3000'}
          </Text>

          <SimpleGrid
            columns={{ base: 1, md: 3 }}
            spacing={4}
            w="100%"
            maxW="860px"
            mb={7}
          >
            {[
              {
                cls: 'omni-card-amber',
                icon: <MdSearch size={17} color="#FBBF24" />,
                title: isTe ? 'పరిశోధన & విశ్లేషణ' : 'RESEARCH & SYNTHESIS',
                desc: isTe
                  ? 'ఫైళ్లను అప్‌లోడ్ చేసి ముఖ్యమైన సమాచారం పొందండి'
                  : 'Upload files, synthesize notes, or extract key insights',
                chips: ['Summarize paper', 'Literature review', 'Fact check'],
              },
              {
                cls: 'omni-card-cyan',
                icon: <MdCode size={17} color="#38BDF8" />,
                title: isTe ? 'డెవలప్‌మెంట్ & కోడ్' : 'DEVELOPMENT & CODE',
                desc: isTe
                  ? 'స్క్రిప్ట్‌లు రాయండి, బగ్‌లను పరిష్కరించండి'
                  : 'Write scripts, debug code, or design architecture',
                chips: ['Refactor function', 'Debug error', 'Explain architecture'],
              },
              {
                cls: 'omni-card-violet',
                icon: <MdBarChart size={17} color="#A78BFA" />,
                title: isTe ? 'డేటా & క్రియేటివ్' : 'DATA & CREATIVE',
                desc: isTe
                  ? 'వ్యాసాలు రాయండి, ఆలోచనలు రూపొందించండి'
                  : 'Draft essays, create content, or ideate concepts',
                chips: ['Analyze CSV', 'Draft content', 'Brainstorm ideas'],
              },
            ].map((card) => (
              <Box key={card.title} className={card.cls} borderRadius="16px" p={4}>
                <HStack spacing={2} mb={1.5}>
                  {card.icon}
                  <Text
                    fontSize="12px"
                    fontWeight="700"
                    letterSpacing="0.06em"
                    color={palette.textPrimary}
                  >
                    {card.title}
                  </Text>
                </HStack>
                <Text fontSize="12.5px" color={palette.textSecondary} lineHeight="1.45" mb={3}>
                  {card.desc}
                </Text>
                <HStack spacing={1.5} flexWrap="wrap">
                  {card.chips.map((chip) => (
                    <Box
                      key={chip}
                      as="button"
                      px={2.5}
                      py={1}
                      borderRadius="full"
                      fontSize="11px"
                      fontWeight="500"
                      color={palette.textPrimary}
                      bg={themeMode === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'}
                      border={`1px solid ${palette.border}`}
                      _hover={{ bg: palette.surfaceHover, transform: 'translateY(-1px)' }}
                      transition="all 140ms ease"
                      onClick={() => setQuery(`${chip}: `)}
                    >
                      {chip}
                    </Box>
                  ))}
                </HStack>
              </Box>
            ))}
          </SimpleGrid>

          {renderComposer(true)}
        </Flex>
      ) : (
        /* Active Conversation Stream */
        <>
          <Box ref={scrollRef} flex={1} overflowY="auto" px={{ base: 3, md: 6 }} py={6}>
            <VStack align="stretch" spacing={6} maxW="768px" mx="auto">
              {turns.map((t, i) => (
                <Box key={i} w="100%">
                  {t.role === 'user' ? (
                    <Flex justify="flex-end">
                      <Box
                        maxW={{ base: '88%', md: '75%' }}
                        px={4}
                        py={2.5}
                        borderRadius="20px"
                        bg={palette.userBubble}
                        color={palette.textPrimary}
                        fontSize="15px"
                        lineHeight="1.55"
                        whiteSpace="pre-wrap"
                      >
                        {t.content}
                      </Box>
                    </Flex>
                  ) : (
                    <Box w="100%">
                      <OmniMarkdown content={t.content} palette={palette} />

                      {t.citations && t.citations.length > 0 && (
                        <HStack mt={2.5} spacing={1.5} flexWrap="wrap">
                          {t.citations.map((c, cIdx) => (
                            <Badge
                              key={`${c.id}-${cIdx}`}
                              bg={palette.surface}
                              color={palette.textSecondary}
                              border={`1px solid ${palette.border}`}
                              borderRadius="full"
                              px={2.5}
                              py={0.5}
                              fontSize="11px"
                              fontWeight="500"
                              textTransform="none"
                            >
                              {c.title} ({c.source})
                            </Badge>
                          ))}
                        </HStack>
                      )}

                      {t.safetyNotice && (
                        <Alert
                          status="info"
                          mt={3}
                          py={2}
                          borderRadius="10px"
                          bg={palette.surface}
                          border={`1px solid ${palette.border}`}
                          color={palette.textPrimary}
                          fontSize="xs"
                        >
                          <AlertIcon color={palette.accent} />
                          {t.safetyNotice}
                        </Alert>
                      )}

                      <HStack mt={2} spacing={1} color={palette.textSecondary}>
                        <IconButton
                          aria-label="Copy response"
                          icon={copiedIdx === i ? <MdCheck size={15} /> : <MdContentCopy size={15} />}
                          size="xs"
                          variant="ghost"
                          color={palette.textSecondary}
                          _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
                          onClick={() => {
                            navigator.clipboard?.writeText(t.content)
                            setCopiedIdx(i)
                            setTimeout(() => setCopiedIdx(null), 1500)
                          }}
                        />
                        {i === turns.length - 1 && (
                          <IconButton
                            aria-label="Regenerate response"
                            icon={<MdRefresh size={16} />}
                            size="xs"
                            variant="ghost"
                            color={palette.textSecondary}
                            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
                            onClick={handleRegenerate}
                          />
                        )}
                        {t.modelUsed && (
                          <Text fontSize="11px" pl={1} color={palette.textSecondary}>
                            {t.modelUsed}
                          </Text>
                        )}
                      </HStack>
                    </Box>
                  )}
                </Box>
              ))}

              {streamingContent && (
                <Box w="100%">
                  <OmniMarkdown content={streamingContent} palette={palette} />
                </Box>
              )}

              {loading && !streamingContent && (
                <HStack spacing={2.5} color={palette.textSecondary}>
                  <Spinner size="xs" color={palette.accent} />
                  <Text fontSize="13.5px">Thinking…</Text>
                </HStack>
              )}
            </VStack>
          </Box>

          {lastFailedPrompt && (
            <Flex
              maxW="768px"
              w="100%"
              mx="auto"
              mb={2}
              px={4}
            >
              <HStack
                w="100%"
                justify="space-between"
                px={3.5}
                py={2}
                bg={palette.surface}
                border={`1px solid ${palette.danger}`}
                borderRadius="12px"
              >
                <Text fontSize="xs" color={palette.textPrimary}>
                  Request failed. Your prompt was preserved.
                </Text>
                <Button
                  size="xs"
                  bg={palette.danger}
                  color="#fff"
                  onClick={() => handleSend(lastFailedPrompt)}
                >
                  Retry
                </Button>
              </HStack>
            </Flex>
          )}

          <Box pt={2} pb={1} flexShrink={0}>
            {renderComposer(false)}
          </Box>
        </>
      )}

      {/* Mandatory footer caption */}
      <Text
        fontSize="12px"
        color={palette.textSecondary}
        textAlign="center"
        py={2}
        flexShrink={0}
      >
        AI can make mistakes. Check important info. • OMNIRA by BlueSky Intelligence
      </Text>
    </Flex>
  )
}
