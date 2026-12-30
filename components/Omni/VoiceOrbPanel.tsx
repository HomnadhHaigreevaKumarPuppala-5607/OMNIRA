import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Flex,
  HStack,
  Input,
  Select,
  Text,
  VStack,
} from '@chakra-ui/react'
import {
  MdCallEnd,
  MdGraphicEq,
  MdMic,
  MdMicOff,
  MdStopCircle,
  MdVolumeUp,
} from 'react-icons/md'
import { omniColors } from '@/styles/omniTokens'
import {
  applyPersonalityPreset,
  loadVoicePreferences,
  resetVoicePreferences,
  saveVoicePreferences,
  VOICE_PROFILES,
  type VoicePersonalityId,
  type VoicePreferences,
} from '@/lib/voicePreferences'
import {
  computeRmsLevel,
  mergePartialTranscript,
  OrderedAudioQueue,
  voiceLangToLocale,
  VoiceSessionController,
  type VoiceCapabilities,
  type VoiceLang,
  type VoiceOperationMode,
  type VoiceState,
  type VoiceTelemetry,
} from '@/lib/voiceSessionEngine'

interface VoiceOrbPanelProps {
  conversationId?: string
  initialLang?: 'en' | 'te'
  onTranscriptTurn: (transcript: string, lang: VoiceLang, signal: AbortSignal) => Promise<{
    answer: string
    routedModule?: string
    safetyNotice?: string
  }>
  onCloseVoiceMode: () => void
}

export default function VoiceOrbPanel({
  conversationId,
  initialLang = 'en',
  onTranscriptTurn,
  onCloseVoiceMode,
}: VoiceOrbPanelProps) {
  const ctrlRef = useRef(new VoiceSessionController())
  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const rafRef = useRef<number | null>(null)
  const recognitionRef = useRef<any>(null)
  const audioElemRef = useRef<HTMLAudioElement | null>(null)
  const audioUrlRef = useRef<string | null>(null)
  const audioQueueRef = useRef(new OrderedAudioQueue())
  const vadHitsRef = useRef(0)

  const [voiceState, setVoiceState] = useState<VoiceState>('IDLE')
  const [voicePrefs, setVoicePrefs] = useState<VoicePreferences>(() => loadVoicePreferences())
  const [voiceLang, setVoiceLang] = useState<VoiceLang>(() => loadVoicePreferences().preferredLang || initialLang)
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>(() => loadVoicePreferences().voiceId || '')
  const [availableVoices, setAvailableVoices] = useState<Array<{ voice_id: string; name: string; lang: string; engine: string }>>([])
  const [speechSpeed, setSpeechSpeed] = useState<number>(() => loadVoicePreferences().speed || 1.0)
  const [autoPlay, setAutoPlay] = useState<boolean>(() => loadVoicePreferences().autoPlay)
  const [personality, setPersonality] = useState<VoicePersonalityId>(() => loadVoicePreferences().personality || 'NOVA')
  const [muted, setMuted] = useState(false)
  const [audioLevel, setAudioLevel] = useState(0)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [lastHeard, setLastHeard] = useState<string>('')
  const [lastSpoken, setLastSpoken] = useState<string>('')
  const [manualInput, setManualInput] = useState('')
  const [capabilities, setCapabilities] = useState<VoiceCapabilities | null>(null)
  const [speechSupported, setSpeechSupported] = useState(true)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [attachedImage, setAttachedImage] = useState<{ name: string; mime: string; base64: string } | null>(null)
  const [attachedDoc, setAttachedDoc] = useState<{ name: string; mime: string; base64: string } | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const docInputRef = useRef<HTMLInputElement | null>(null)
  const [telemetry, setTelemetry] = useState<VoiceTelemetry>(() => ({
    turnCount: 0,
    lastTurnLatencyMs: null,
    lastTtsLatencyMs: null,
    mode: typeof navigator !== 'undefined' && navigator.onLine ? 'hybrid' : 'local',
    backendReachable: typeof navigator !== 'undefined' ? navigator.onLine : true,
  }))

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onOnline = () => setTelemetry((t) => ({ ...t, mode: 'hybrid', backendReachable: true }))
    const onOffline = () => setTelemetry((t) => ({ ...t, mode: 'local', backendReachable: false }))
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const syncState = useCallback((next: VoiceState, err?: string) => {
    ctrlRef.current.transition(next, err, true)
    setVoiceState(next)
    setErrorText(err || null)
  }, [])

  const stopAudioCapture = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop()
      } catch {
        // ignore
      }
      recognitionRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {})
      audioCtxRef.current = null
    }
    setAudioLevel(0)
  }, [])

  const stopSpeaking = useCallback(() => {
    audioQueueRef.current.clear()
    if (audioElemRef.current) {
      audioElemRef.current.pause()
      audioElemRef.current.src = ''
      audioElemRef.current = null
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current)
      audioUrlRef.current = null
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }, [])

  useEffect(() => {
    ctrlRef.current.conversationId = conversationId
  }, [conversationId])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      setSpeechSupported(Boolean(SpeechRec))
    }
    fetch('/api/v1/ai/voice')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setCapabilities(d)
      })
      .catch(() => {})
    fetch('/api/v1/ai/speech?type=voices')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.voices)) setAvailableVoices(d.voices)
      })
      .catch(() => {})
    fetch('/api/v1/ai/speech?type=preferences')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok && d?.preferences) {
          const synced = saveVoicePreferences({
            personality: d.preferences.personality,
            voiceId: d.preferences.voice_id,
            preferredLang: d.preferences.preferred_lang,
            autoDetectLang: d.preferences.auto_detect_lang,
            speed: d.preferences.speed,
            pitch: d.preferences.pitch,
            autoPlay: d.preferences.auto_play,
          })
          setVoicePrefs(synced)
          setPersonality(synced.personality)
          setVoiceLang(synced.preferredLang)
          setSelectedVoiceId(synced.voiceId || '')
          setSpeechSpeed(synced.speed)
          setAutoPlay(synced.autoPlay)
        }
      })
      .catch(() => {})

    return () => {
      stopSpeaking()
      stopAudioCapture()
    }
  }, [stopAudioCapture, stopSpeaking])

  const persistPrefs = useCallback((next: VoicePreferences) => {
    const saved = saveVoicePreferences(next)
    setVoicePrefs(saved)
    setPersonality(saved.personality)
    setVoiceLang(saved.preferredLang)
    setSelectedVoiceId(saved.voiceId || '')
    setSpeechSpeed(saved.speed)
    setAutoPlay(saved.autoPlay)
    fetch('/api/v1/ai/speech', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personality: saved.personality,
        voice_id: saved.voiceId,
        preferred_lang: saved.preferredLang,
        auto_detect_lang: saved.autoDetectLang,
        speed: saved.speed,
        pitch: saved.pitch,
        auto_play: saved.autoPlay,
      }),
    }).catch(() => {})
  }, [])

  const speakResponse = useCallback(
    async (text: string, lang: VoiceLang) => {
      setLastSpoken(text)
      stopSpeaking()
      // Prefer real local backend WAV synthesis (Piper / Windows SAPI) when available
      try {
        const resp = await fetch('/api/v1/ai/speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            lang,
            voiceId: selectedVoiceId || undefined,
            personality,
            speed: speechSpeed,
            pitch: voicePrefs.pitch,
          }),
        })
        if (resp.ok && resp.headers.get('content-type')?.includes('audio/wav')) {
          const blob = await resp.blob()
          const url = URL.createObjectURL(blob)
          audioUrlRef.current = url
          const audio = new Audio(url)
          audioElemRef.current = audio
          audio.onplay = () => syncState('SPEAKING')
          audio.onended = () => {
            stopSpeaking()
            syncState(streamRef.current ? 'LISTENING' : 'IDLE')
          }
          audio.onerror = () => {
            stopSpeaking()
            syncState('IDLE')
          }
          syncState('SPEAKING')
          await audio.play()
          return
        }
      } catch {
        // Fall through to browser speechSynthesis if backend WAV is unavailable for this language
      }

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        syncState('IDLE')
        return
      }
      const utter = new SpeechSynthesisUtterance(text)
      utter.lang = voiceLangToLocale(lang)
      utter.rate = speechSpeed
      utter.onstart = () => syncState('SPEAKING')
      utter.onend = () => {
        if (ctrlRef.current.state === 'SPEAKING') {
          syncState(streamRef.current ? 'LISTENING' : 'IDLE')
        }
      }
      utter.onerror = () => syncState('IDLE')
      syncState('SPEAKING')
      window.speechSynthesis.speak(utter)
    },
    [selectedVoiceId, speechSpeed, stopSpeaking, syncState],
  )

  const handleFilePick = useCallback((file: File | undefined, kind: 'image' | 'document') => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      if (!result) return
      if (kind === 'image') {
        setAttachedImage({ name: file.name, mime: file.type || 'image/png', base64: result })
      } else {
        setAttachedDoc({ name: file.name, mime: file.type || 'application/octet-stream', base64: result })
      }
    }
    reader.readAsDataURL(file)
  }, [])

  const handleCameraSnapshot = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorText('Camera capture is unavailable in this browser.')
      return
    }
    setCameraActive(true)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true })
      const video = document.createElement('video')
      video.srcObject = stream
      await video.play()
      const canvas = document.createElement('canvas')
      canvas.width = Math.min(video.videoWidth || 640, 1280)
      canvas.height = Math.min(video.videoHeight || 480, 960)
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)
        setAttachedImage({ name: `camera-${Date.now()}.jpg`, mime: 'image/jpeg', base64: dataUrl })
      }
    } catch (err: any) {
      setErrorText(err?.message || 'Camera permission denied or unavailable.')
    } finally {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop())
      }
      setCameraActive(false)
    }
  }, [])

  const submitTranscript = useCallback(
    async (transcript: string) => {
      if (!ctrlRef.current.shouldAcceptTranscript(transcript)) return
      setLastHeard(transcript.trim())
      syncState('PROCESSING_UTTERANCE')
      const abortCtrl = new AbortController()
      ctrlRef.current.setAbortController(abortCtrl)
      const t0 = performance.now()
      try {
        syncState('THINKING')
        let res: { answer: string; routedModule?: string; safetyNotice?: string }
        if (attachedImage || attachedDoc) {
          const mmResp = await fetch('/api/v1/ai/multimodal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortCtrl.signal,
            body: JSON.stringify({
              transcript: transcript.trim(),
              lang: voiceLang,
              voiceSessionId: ctrlRef.current.voiceSessionId || undefined,
              conversationId,
              personality,
              imageBase64: attachedImage?.base64,
              imageName: attachedImage?.name,
              imageMime: attachedImage?.mime,
              documentBase64: attachedDoc?.base64,
              documentName: attachedDoc?.name,
              documentMime: attachedDoc?.mime,
            }),
          })
          const mmData = await mmResp.json()
          if (!mmResp.ok) {
            throw new Error(mmData?.error?.message || `HTTP ${mmResp.status}`)
          }
          res = {
            answer: mmData.visionNote ? `${mmData.visionNote}\n\n${mmData.answer || ''}`.trim() : mmData.answer,
            routedModule: mmData.routedModule || mmData.module,
            safetyNotice: mmData.safety_notice || mmData.safetyNotice,
          }
          setAttachedImage(null)
          setAttachedDoc(null)
        } else {
          res = await onTranscriptTurn(transcript.trim(), voiceLang, abortCtrl.signal)
        }
        const turnMs = Math.round(performance.now() - t0)
        ctrlRef.current.clearAbortController()
        if (ctrlRef.current.state === 'INTERRUPTED' || ctrlRef.current.state === 'DISCONNECTED') {
          return
        }
        setTelemetry((t) => ({
          ...t,
          turnCount: t.turnCount + 1,
          lastTurnLatencyMs: turnMs,
          backendReachable: true,
        }))
        if (autoPlay) {
          const ttsT0 = performance.now()
          await speakResponse(res.answer, voiceLang)
          const ttsMs = Math.round(performance.now() - ttsT0)
          setTelemetry((t) => ({ ...t, lastTtsLatencyMs: ttsMs }))
        } else {
          setLastSpoken(res.answer)
          syncState('IDLE')
        }
      } catch (err: any) {
        ctrlRef.current.clearAbortController()
        if (err?.name === 'AbortError') {
          syncState('INTERRUPTED')
          return
        }
        // Preserve unsent transcript on connection/backend failure so user can retry
        setManualInput((prev) => (prev.trim() ? prev : transcript.trim()))
        setTelemetry((t) => ({ ...t, mode: 'local', backendReachable: false }))
        syncState('ERROR', err?.message || 'Voice request failed; transcript preserved for retry.')
      }
    },
    [autoPlay, onTranscriptTurn, speakResponse, syncState, voiceLang],
  )

  const handleInterrupt = useCallback(async () => {
    stopSpeaking()
    ctrlRef.current.interrupt()
    setVoiceState('INTERRUPTED')
    if (ctrlRef.current.voiceSessionId) {
      fetch('/api/v1/ai/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'interrupt', voiceSessionId: ctrlRef.current.voiceSessionId }),
      }).catch(() => {})
    }
    if (streamRef.current && !muted) {
      syncState('LISTENING')
    }
  }, [muted, stopSpeaking, syncState])

  const startVoiceSession = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      syncState('ERROR', 'Microphone API (getUserMedia) is unavailable in this browser.')
      return
    }
    syncState('REQUESTING_PERMISSION')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      })
      streamRef.current = stream

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      const ctx = new AudioCtx()
      audioCtxRef.current = ctx
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      const buf = new Uint8Array(analyser.frequencyBinCount)

      const tick = () => {
        analyser.getByteTimeDomainData(buf)
        const rms = computeRmsLevel(buf)
        setAudioLevel(rms)
        // Echo-guarded 2-frame VAD barge-in when AI is speaking
        if (ctrlRef.current.state === 'SPEAKING' && !ctrlRef.current.muted && rms > 0.35) {
          vadHitsRef.current += 1
          if (vadHitsRef.current >= 2) {
            vadHitsRef.current = 0
            handleInterrupt()
          }
        } else {
          vadHitsRef.current = 0
        }
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)

      const sessionRes = await fetch('/api/v1/ai/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', conversationId, lang: voiceLang }),
      })
      if (sessionRes.ok) {
        const data = await sessionRes.json()
        ctrlRef.current.voiceSessionId = data?.session?.voice_session_id
      }

      const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      if (SpeechRec) {
        const rec = new SpeechRec()
        rec.lang = voiceLangToLocale(voiceLang)
        rec.continuous = true
        rec.interimResults = true
        rec.onresult = (evt: any) => {
          const last = evt.results[evt.results.length - 1]
          const text = last?.[0]?.transcript || ''
          if (!text.trim()) return
          setManualInput((prev) => mergePartialTranscript(prev, text))
          if (last.isFinal) {
            submitTranscript(text)
          } else {
            syncState('PARTIAL_TRANSCRIPTION')
          }
        }
        rec.onerror = (evt: any) => {
          if (evt?.error === 'not-allowed') {
            syncState('ERROR', 'Microphone permission denied.')
          }
        }
        rec.start()
        recognitionRef.current = rec
      }

      syncState('LISTENING')
    } catch (err: any) {
      stopAudioCapture()
      syncState(
        'ERROR',
        err?.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow mic access in browser settings to use Voice Mode.'
          : err?.message || 'Unable to start microphone.',
      )
    }
  }, [conversationId, handleInterrupt, stopAudioCapture, submitTranscript, syncState, voiceLang])

  const handleToggleMute = () => {
    const next = !muted
    ctrlRef.current.muted = next
    setMuted(next)
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !next
      })
    }
  }

  const handleEndSession = () => {
    stopSpeaking()
    stopAudioCapture()
    ctrlRef.current.end()
    setVoiceState('DISCONNECTED')
    if (ctrlRef.current.voiceSessionId) {
      fetch('/api/v1/ai/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'end', voiceSessionId: ctrlRef.current.voiceSessionId }),
      }).catch(() => {})
    }
    onCloseVoiceMode()
  }

  const orbScale = reducedMotion ? 1 : 1 + Math.min(0.28, audioLevel * 0.45)
  const orbColor =
    voiceState === 'SPEAKING' || voiceState === 'GENERATING_AUDIO'
      ? '#10B981'
      : voiceState === 'LISTENING' || voiceState === 'PARTIAL_TRANSCRIPTION'
        ? '#06B6D4'
        : voiceState === 'THINKING' || voiceState === 'PROCESSING_UTTERANCE' || voiceState === 'STREAMING_RESPONSE'
          ? '#8B5CF6'
          : voiceState === 'ERROR'
            ? '#EF4444'
            : '#334155'

  return (
    <Box
      p={5}
      mb={5}
      bg="#070D19"
      borderRadius="18px"
      border={`1px solid ${omniColors.bgNavyBorder}`}
    >
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={2}>
        <HStack spacing={2}>
          <Badge colorScheme={voiceState === 'LISTENING' ? 'cyan' : voiceState === 'SPEAKING' ? 'green' : 'purple'}>
            VOICE STATE: {voiceState}
          </Badge>
          {streamRef.current && (
            <Badge colorScheme={muted ? 'orange' : 'red'}>
              {muted ? 'MIC MUTED' : 'MIC ACTIVE'}
            </Badge>
          )}
        </HStack>
        <HStack spacing={2} flexWrap="wrap">
          <Select
            size="xs"
            maxW="130px"
            bg={omniColors.bgNavyElevated}
            color={omniColors.textOnDark}
            value={voiceLang}
            onChange={(e) => persistPrefs({ ...voicePrefs, preferredLang: e.target.value as VoiceLang })}
          >
            <option value="en">English (en-IN)</option>
            <option value="te">Telugu (te-IN)</option>
            <option value="hi">Hindi (hi-IN)</option>
          </Select>
          <Select
            size="xs"
            maxW="135px"
            bg={omniColors.bgNavyElevated}
            color={omniColors.textOnDark}
            aria-label="Voice Personality"
            value={personality}
            onChange={(e) => {
              const p = e.target.value as VoicePersonalityId
              persistPrefs(applyPersonalityPreset(voicePrefs, p))
            }}
          >
            <option value="NOVA">Nova (Balanced)</option>
            <option value="ASTRA">Astra (Crisp)</option>
            <option value="ECHO">Echo (Grounded)</option>
            <option value="CUSTOM">Custom</option>
          </Select>
          {availableVoices.filter((v) => v.lang === voiceLang).length > 0 && (
            <Select
              size="xs"
              maxW="170px"
              bg={omniColors.bgNavyElevated}
              color={omniColors.textOnDark}
              value={selectedVoiceId}
              onChange={(e) => persistPrefs({ ...voicePrefs, voiceId: e.target.value || null })}
            >
              <option value="">Default Voice</option>
              {availableVoices
                .filter((v) => v.lang === voiceLang)
                .map((v) => (
                  <option key={v.voice_id} value={v.voice_id}>
                    {v.name}
                  </option>
                ))}
            </Select>
          )}
          <Select
            size="xs"
            maxW="95px"
            bg={omniColors.bgNavyElevated}
            color={omniColors.textOnDark}
            value={String(speechSpeed)}
            onChange={(e) =>
              persistPrefs({ ...voicePrefs, personality: 'CUSTOM', speed: Number(e.target.value) })
            }
          >
            <option value="0.8">0.8x</option>
            <option value="0.92">0.92x</option>
            <option value="1">1.0x</option>
            <option value="1.12">1.12x</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
          </Select>
          <Button
            size="xs"
            variant="outline"
            colorScheme="cyan"
            onClick={() => speakResponse(VOICE_PROFILES[personality].sampleText, voiceLang)}
          >
            Preview
          </Button>
          <Button
            size="xs"
            variant={autoPlay ? 'solid' : 'outline'}
            colorScheme={autoPlay ? 'teal' : 'gray'}
            onClick={() => persistPrefs({ ...voicePrefs, autoPlay: !autoPlay })}
          >
            Auto-Play: {autoPlay ? 'On' : 'Off'}
          </Button>
          <Button
            size="xs"
            variant="ghost"
            colorScheme="gray"
            onClick={() => {
              const reset = resetVoicePreferences()
              setVoicePrefs(reset)
              setPersonality(reset.personality)
              setVoiceLang(reset.preferredLang)
              setSelectedVoiceId('')
              setSpeechSpeed(reset.speed)
              setAutoPlay(reset.autoPlay)
              fetch('/api/v1/ai/speech', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reset: true }),
              }).catch(() => {})
            }}
          >
            Reset
          </Button>
        </HStack>
      </Flex>

      <VStack spacing={4} py={3}>
        {/* Animated Central Voice Orb */}
        <Flex
          w="132px"
          h="132px"
          borderRadius="full"
          align="center"
          justify="center"
          bg={`radial-gradient(circle, ${orbColor}44 0%, #0B1528 75%)`}
          border={`2px solid ${orbColor}`}
          boxShadow={reducedMotion ? 'none' : `0 0 ${18 + Math.round(audioLevel * 30)}px ${orbColor}66`}
          transform={`scale(${orbScale})`}
          transition={reducedMotion ? 'none' : 'transform 120ms ease-out'}
        >
          {voiceState === 'SPEAKING' ? (
            <MdVolumeUp size={44} color="#10B981" />
          ) : (
            <MdGraphicEq size={44} color={orbColor} />
          )}
        </Flex>

        {capabilities && (
          <Text fontSize="2xs" color={omniColors.textMutedDark} textAlign="center">
            Mode: {telemetry.mode.toUpperCase()} ({telemetry.backendReachable ? 'Backend Ready' : 'Offline Fallback'}) • STT: {capabilities.stt_engine} • TTS: {capabilities.tts_engine} • Raw audio saved: No
            {telemetry.lastTurnLatencyMs !== null ? ` • Turn: ${telemetry.lastTurnLatencyMs}ms` : ''}
            {telemetry.lastTtsLatencyMs !== null ? ` • TTS: ${telemetry.lastTtsLatencyMs}ms` : ''}
          </Text>
        )}

        {!speechSupported && (
          <Alert status="info" borderRadius="md" fontSize="xs">
            <AlertIcon />
            Browser SpeechRecognition is unavailable; use the mic level check or type your spoken turn below.
          </Alert>
        )}

        {errorText && (
          <Alert status="error" borderRadius="md" fontSize="xs">
            <AlertIcon />
            {errorText}
          </Alert>
        )}

        {lastHeard && (
          <Text fontSize="xs" color={omniColors.textMutedDark}>
            You: &ldquo;{lastHeard}&rdquo;
          </Text>
        )}
        {lastSpoken && (
          <Text fontSize="xs" color={omniColors.textOnDark} maxW="640px" textAlign="center">
            {lastSpoken}
          </Text>
        )}

        <HStack spacing={3} flexWrap="wrap" justify="center">
          {voiceState === 'IDLE' || voiceState === 'DISCONNECTED' || voiceState === 'ERROR' ? (
            <Button size="sm" colorScheme="cyan" leftIcon={<MdMic />} onClick={startVoiceSession}>
              Start Mic Session
            </Button>
          ) : (
            <Button
              size="sm"
              colorScheme={muted ? 'orange' : 'gray'}
              leftIcon={muted ? <MdMicOff /> : <MdMic />}
              onClick={handleToggleMute}
            >
              {muted ? 'Unmute' : 'Mute'}
            </Button>
          )}
          <Button
            size="sm"
            colorScheme="yellow"
            leftIcon={<MdStopCircle />}
            isDisabled={voiceState !== 'SPEAKING' && voiceState !== 'THINKING'}
            onClick={handleInterrupt}
          >
            Stop / Interrupt
          </Button>
          {lastSpoken && (
            <Button
              size="sm"
              colorScheme="teal"
              variant="outline"
              leftIcon={<MdVolumeUp />}
              onClick={() => speakResponse(lastSpoken, voiceLang)}
            >
              Replay
            </Button>
          )}
          <Button size="sm" colorScheme="red" variant="outline" leftIcon={<MdCallEnd />} onClick={handleEndSession}>
            End Voice
          </Button>
        </HStack>

        <HStack w="100%" maxW="540px" pt={1} spacing={2} flexWrap="wrap" justify="center">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: 'none' }}
            onChange={(e) => handleFilePick(e.target.files?.[0], 'image')}
          />
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json"
            style={{ display: 'none' }}
            onChange={(e) => handleFilePick(e.target.files?.[0], 'document')}
          />
          <Button size="xs" variant="outline" colorScheme="purple" onClick={() => imageInputRef.current?.click()}>
            Attach Image
          </Button>
          <Button size="xs" variant="outline" colorScheme="blue" onClick={() => docInputRef.current?.click()}>
            Attach Doc
          </Button>
          <Button
            size="xs"
            variant="outline"
            colorScheme={cameraActive ? 'red' : 'cyan'}
            isLoading={cameraActive}
            onClick={handleCameraSnapshot}
          >
            Camera Snap
          </Button>
          {attachedImage && (
            <Badge colorScheme="purple" cursor="pointer" onClick={() => setAttachedImage(null)}>
              Img: {attachedImage.name} ×
            </Badge>
          )}
          {attachedDoc && (
            <Badge colorScheme="blue" cursor="pointer" onClick={() => setAttachedDoc(null)}>
              Doc: {attachedDoc.name} ×
            </Badge>
          )}
        </HStack>

        <HStack w="100%" maxW="540px" pt={2}>
          <Input
            size="sm"
            bg={omniColors.bgNavyElevated}
            color={omniColors.textOnDark}
            placeholder="Or enter transcript to test voice turn & TTS..."
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && manualInput.trim()) {
                const txt = manualInput
                setManualInput('')
                submitTranscript(txt)
              }
            }}
          />
          <Button
            size="sm"
            colorScheme="teal"
            onClick={() => {
              if (!manualInput.trim()) return
              const txt = manualInput
              setManualInput('')
              submitTranscript(txt)
            }}
          >
            Speak Turn
          </Button>
        </HStack>
      </VStack>
    </Box>
  )
}
