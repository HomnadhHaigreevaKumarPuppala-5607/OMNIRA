import React, { useCallback, useEffect, useState } from 'react'
import {
  Badge,
  Box,
  Button,
  Divider,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  IconButton,
  Input,
  SimpleGrid,
  Switch,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdAutoAwesome,
  MdClose,
  MdCode,
  MdDarkMode,
  MdFolderOpen,
  MdImage,
  MdLightMode,
  MdMemory,
  MdNotificationsActive,
  MdPsychology,
  MdPublic,
  MdUploadFile,
} from 'react-icons/md'
import { useGlobalContext } from '@/contexts/GlobalContext'
import { getOmniUiPalette } from '@/styles/omniTokens'
import ImageStudioPanel from '@/components/Omni/ImageStudioPanel'
import WorkflowMonitorPanel from '@/components/Omni/WorkflowMonitorPanel'
import CodeWorkspacePanel from '@/components/Omni/CodeWorkspacePanel'

export default function SidebarFeatureModal() {
  const {
    activePanel,
    setActivePanel,
    themeMode,
    toggleThemeMode,
    lang,
    setLang,
    isOnline,
    userProfile,
    activeConvId,
  } = useGlobalContext()
  const palette = getOmniUiPalette(themeMode)
  const toast = useToast()

  const [kbDocs, setKbDocs] = useState<any[]>([])
  const [kbTitle, setKbTitle] = useState('')
  const [kbSource, setKbSource] = useState('')
  const [kbText, setKbText] = useState('')
  const [routerStatus, setRouterStatus] = useState<any>(null)
  const [activeTool, setActiveTool] = useState<'none' | 'image' | 'workflow' | 'workspace'>('none')

  const loadLibrary = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/ai/kb?module=general')
      if (r.ok) {
        const d = await r.json()
        setKbDocs(d.documents || [])
      }
    } catch {
      setKbDocs([])
    }
  }, [])

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/ai/status')
      if (r.ok) setRouterStatus(await r.json())
    } catch {
      setRouterStatus(null)
    }
  }, [])

  useEffect(() => {
    if (activePanel === 'library') loadLibrary()
    if (activePanel === 'plugins' || activePanel === 'settings') loadStatus()
    if (activePanel === null) setActiveTool('none')
  }, [activePanel, loadLibrary, loadStatus])

  if (!activePanel) return null

  const handleIngest = async () => {
    if (!kbTitle.trim() || !kbSource.trim() || !kbText.trim()) return
    try {
      const res = await fetch('/api/v1/ai/kb', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-zeroai-role': 'system_admin',
        },
        body: JSON.stringify({
          doc_id: `kb-general-${Date.now()}`,
          module: 'general',
          title: kbTitle.trim(),
          source: kbSource.trim(),
          text: kbText.trim(),
          verification_status: 'reviewed',
          lang,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.detail || data?.error?.message || 'Ingest failed')
      setKbTitle('')
      setKbSource('')
      setKbText('')
      loadLibrary()
      toast({ title: 'Document indexed locally', status: 'success', duration: 2000 })
    } catch (err: any) {
      toast({ title: 'Ingest failed', description: err?.message, status: 'warning' })
    }
  }

  const titleMap = {
    library: 'Library',
    plugins: 'Plugins & Tools',
    projects: 'Projects',
    settings: 'Profile & Settings',
  }

  const plugins = [
    {
      id: 'workflow',
      name: 'Agent Workflows',
      desc: 'Multi-step autonomous task planning & approval gates (/api/v1/ai/workflows).',
      status: 'Active',
      color: 'green',
      icon: <MdAutoAwesome size={18} />,
      onOpen: () => setActiveTool('workflow'),
    },
    {
      id: 'workspace',
      name: 'Code Workspace',
      desc: 'Repo search, AST outline, error debugging, patches & tests (/api/v1/ai/workspace).',
      status: 'Active',
      color: 'green',
      icon: <MdCode size={18} />,
      onOpen: () => setActiveTool('workspace'),
    },
    {
      id: 'image',
      name: 'Image Studio',
      desc: 'Local Pillow edits + optional Cloudflare FLUX.1 schnell (free tier).',
      status: routerStatus?.imageConfigured ? 'Active' : 'Free-Tier Setup Required',
      color: routerStatus?.imageConfigured ? 'green' : 'yellow',
      icon: <MdImage size={18} />,
      onOpen: () => setActiveTool('image'),
    },
    {
      id: 'research',
      name: 'Advanced Research',
      desc: 'Live Wikimedia & multi-source research with citations (/api/v1/ai/research).',
      status: isOnline ? 'Online Ready' : 'Offline',
      color: isOnline ? 'blue' : 'orange',
      icon: <MdPublic size={18} />,
    },
    {
      id: 'decision',
      name: 'Decision Intelligence',
      desc: 'Currency-safe MCDA, Pareto & risk analysis (/api/v1/ai/decision).',
      status: 'Active',
      color: 'green',
      icon: <MdPsychology size={18} />,
    },
    {
      id: 'memory',
      name: 'Encrypted Memory',
      desc: 'AES-256-GCM local long-term memory (/api/v1/ai/memory).',
      status: 'Local',
      color: 'teal',
      icon: <MdMemory size={18} />,
    },
    {
      id: 'proactive',
      name: 'Reminders & Proactive Feed',
      desc: 'Pull-based reminders & monitoring rules (/api/v1/ai/proactive).',
      status: 'Local',
      color: 'teal',
      icon: <MdNotificationsActive size={18} />,
    },
  ]

  return (
    <Flex
      position="fixed"
      inset={0}
      zIndex={1400}
      bg={palette.overlay}
      align="center"
      justify="center"
      p={{ base: 3, md: 6 }}
      onClick={() => setActivePanel(null)}
    >
      <Box
        w="100%"
        maxW="920px"
        maxH="88vh"
        overflowY="auto"
        bg={palette.sidebar}
        color={palette.textPrimary}
        borderRadius="18px"
        border={`1px solid ${palette.border}`}
        p={{ base: 4, md: 6 }}
        onClick={(e) => e.stopPropagation()}
      >
        <Flex justify="space-between" align="center" mb={5}>
          <Heading size="md" fontWeight="600">
            {titleMap[activePanel]}
          </Heading>
          <IconButton
            aria-label="Close panel"
            icon={<MdClose size={20} />}
            size="sm"
            variant="ghost"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => setActivePanel(null)}
          />
        </Flex>

        {activePanel === 'library' && (
          <VStack align="stretch" spacing={5}>
            <Box
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <HStack mb={3} justify="space-between">
                <HStack>
                  <MdImage size={18} color={palette.accent} />
                  <Text fontSize="sm" fontWeight="600">
                    Image Studio & Generated Assets
                  </Text>
                </HStack>
                <Button
                  size="xs"
                  bg={palette.accent}
                  color="#fff"
                  _hover={{ bg: palette.accentHover }}
                  onClick={() => setActiveTool(activeTool === 'image' ? 'none' : 'image')}
                >
                  {activeTool === 'image' ? 'Hide Studio' : 'Open Image Studio'}
                </Button>
              </HStack>
              {activeTool === 'image' && (
                <ImageStudioPanel onClose={() => setActiveTool('none')} />
              )}
              {activeTool !== 'image' && (
                <Text fontSize="xs" color={palette.textSecondary}>
                  Browse saved images or run local edits via `/api/v1/ai/image-studio`. Cloudflare FLUX.1 schnell requires free-tier credentials in `ai-service/.env`.
                </Text>
              )}
            </Box>

            <Box
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <HStack mb={3}>
                <MdUploadFile size={18} color={palette.accent} />
                <Text fontSize="sm" fontWeight="600">
                  Local RAG Knowledge Base ({kbDocs.length} documents)
                </Text>
              </HStack>
              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3} mb={3}>
                <FormControl>
                  <FormLabel fontSize="xs" color={palette.textSecondary}>Title</FormLabel>
                  <Input
                    size="sm"
                    bg={palette.canvas}
                    borderColor={palette.border}
                    value={kbTitle}
                    onChange={(e) => setKbTitle(e.target.value)}
                    placeholder="Document title"
                  />
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs" color={palette.textSecondary}>Source</FormLabel>
                  <Input
                    size="sm"
                    bg={palette.canvas}
                    borderColor={palette.border}
                    value={kbSource}
                    onChange={(e) => setKbSource(e.target.value)}
                    placeholder="Source / URL / author"
                  />
                </FormControl>
              </SimpleGrid>
              <Textarea
                size="sm"
                bg={palette.canvas}
                borderColor={palette.border}
                placeholder="Paste verified text to index into local SQLite RAG..."
                value={kbText}
                onChange={(e) => setKbText(e.target.value)}
                mb={3}
              />
              <Button
                size="sm"
                bg={palette.accent}
                color="#fff"
                _hover={{ bg: palette.accentHover }}
                onClick={handleIngest}
              >
                Index Document Locally
              </Button>

              {kbDocs.length > 0 && (
                <>
                  <Divider borderColor={palette.border} my={4} />
                  <VStack align="stretch" spacing={2}>
                    {kbDocs.map((d) => (
                      <HStack
                        key={d.doc_id}
                        justify="space-between"
                        p={2.5}
                        bg={palette.canvas}
                        borderRadius="10px"
                        border={`1px solid ${palette.border}`}
                      >
                        <Box>
                          <Text fontSize="xs" fontWeight="600">{d.title}</Text>
                          <Text fontSize="2xs" color={palette.textSecondary}>
                            {d.source} • {d.verification_status}
                          </Text>
                        </Box>
                        <Badge variant="subtle" fontSize="2xs">{d.collection}</Badge>
                      </HStack>
                    ))}
                  </VStack>
                </>
              )}
            </Box>
          </VStack>
        )}

        {activePanel === 'plugins' && (
          <VStack align="stretch" spacing={4}>
            {activeTool === 'workflow' && (
              <WorkflowMonitorPanel
                conversationId={activeConvId}
                lang={lang}
                onClose={() => setActiveTool('none')}
              />
            )}
            {activeTool === 'workspace' && (
              <CodeWorkspacePanel onClose={() => setActiveTool('none')} />
            )}
            {activeTool === 'image' && (
              <ImageStudioPanel onClose={() => setActiveTool('none')} />
            )}
            <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3}>
              {plugins.map((p) => (
                <Box
                  key={p.id}
                  p={4}
                  bg={palette.surface}
                  borderRadius="14px"
                  border={`1px solid ${palette.border}`}
                >
                  <HStack justify="space-between" mb={2}>
                    <HStack spacing={2}>
                      <Box color={palette.accent}>{p.icon}</Box>
                      <Text fontSize="sm" fontWeight="600">{p.name}</Text>
                    </HStack>
                    <Badge colorScheme={p.color} fontSize="2xs" borderRadius="full" px={2}>
                      {p.status}
                    </Badge>
                  </HStack>
                  <Text fontSize="xs" color={palette.textSecondary} mb={p.onOpen ? 3 : 0}>
                    {p.desc}
                  </Text>
                  {p.onOpen && (
                    <Button
                      size="xs"
                      variant="outline"
                      borderColor={palette.border}
                      color={palette.textPrimary}
                      _hover={{ bg: palette.surfaceHover }}
                      onClick={p.onOpen}
                    >
                      Open
                    </Button>
                  )}
                </Box>
              ))}
            </SimpleGrid>
          </VStack>
        )}

        {activePanel === 'projects' && (
          <VStack py={10} spacing={3} textAlign="center">
            <Box
              p={4}
              borderRadius="full"
              bg={palette.surface}
              color={palette.textSecondary}
            >
              <MdFolderOpen size={32} />
            </Box>
            <Text fontSize="md" fontWeight="600">No projects yet</Text>
            <Text fontSize="xs" color={palette.textSecondary} maxW="360px">
              Persistent project containers are not yet backed by the database schema. All saved conversations remain available under Pinned and Recents in the sidebar.
            </Text>
          </VStack>
        )}

        {activePanel === 'settings' && (
          <VStack align="stretch" spacing={4}>
            <Box
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <Text fontSize="sm" fontWeight="600" mb={1}>{userProfile.name}</Text>
              <Text fontSize="xs" color={palette.textSecondary}>
                {userProfile.role} • {userProfile.region}
              </Text>
            </Box>

            <Flex
              justify="space-between"
              align="center"
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <HStack spacing={2.5}>
                {themeMode === 'dark' ? <MdDarkMode size={18} /> : <MdLightMode size={18} />}
                <Box>
                  <Text fontSize="sm" fontWeight="600">Appearance</Text>
                  <Text fontSize="xs" color={palette.textSecondary}>
                    {themeMode === 'dark' ? 'Pure Dark (default)' : 'Light Mode'}
                  </Text>
                </Box>
              </HStack>
              <Switch
                isChecked={themeMode === 'dark'}
                onChange={toggleThemeMode}
                colorScheme="blue"
              />
            </Flex>

            <Flex
              justify="space-between"
              align="center"
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <Box>
                <Text fontSize="sm" fontWeight="600">Language</Text>
                <Text fontSize="xs" color={palette.textSecondary}>
                  English or Telugu interface
                </Text>
              </Box>
              <HStack spacing={2}>
                <Button
                  size="xs"
                  bg={lang === 'en' ? palette.accent : 'transparent'}
                  color={lang === 'en' ? '#fff' : palette.textSecondary}
                  border={`1px solid ${palette.border}`}
                  onClick={() => setLang('en')}
                >
                  EN
                </Button>
                <Button
                  size="xs"
                  bg={lang === 'te' ? palette.accent : 'transparent'}
                  color={lang === 'te' ? '#fff' : palette.textSecondary}
                  border={`1px solid ${palette.border}`}
                  onClick={() => setLang('te')}
                >
                  తెలుగు
                </Button>
              </HStack>
            </Flex>

            <Box
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <Text fontSize="sm" fontWeight="600" mb={2}>System Status</Text>
              <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={2}>
                <Text fontSize="xs" color={palette.textSecondary}>
                  Connectivity:{' '}
                  <Text as="span" color={isOnline ? palette.success : palette.warning} fontWeight="600">
                    {isOnline ? 'Online' : 'Offline'}
                  </Text>
                </Text>
                <Text fontSize="xs" color={palette.textSecondary}>
                  Ollama:{' '}
                  <Text as="span" color={routerStatus?.ollamaAvailable ? palette.success : palette.warning} fontWeight="600">
                    {routerStatus?.ollamaAvailable ? 'Ready' : 'Offline'}
                  </Text>
                </Text>
                <Text fontSize="xs" color={palette.textSecondary}>
                  Local model: {routerStatus?.localModel || 'qwen2.5:3b-instruct'}
                </Text>
                <Text fontSize="xs" color={palette.textSecondary}>
                  Cloud (opt-in): {routerStatus?.cloudConfigured ? 'Configured' : 'Disabled'}
                </Text>
              </SimpleGrid>
            </Box>

            <Box
              p={4}
              bg={palette.surface}
              borderRadius="14px"
              border={`1px solid ${palette.border}`}
            >
              <Text fontSize="sm" fontWeight="600" mb={1}>
                About OMNIRA
              </Text>
              <Text fontSize="xs" color={palette.textSecondary}>
                One Intelligence. Infinite Possibilities.
              </Text>
              <Text fontSize="xs" color={palette.textSecondary} mt={1}>
                OMNIRA — An AI product by BlueSky Intelligence
              </Text>
            </Box>
          </VStack>
        )}
      </Box>
    </Flex>
  )
}
