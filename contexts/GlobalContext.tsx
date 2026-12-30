import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react'
import type { OmniLang } from '@/i18n/strings'
import type { OmniThemeMode } from '@/styles/omniTokens'

export interface OmniUserProfile {
  name: string
  role: string
  region: string
}

export interface OmniNotification {
  id: string
  title: string
  module: 'krishi' | 'aapda' | 'swasthya' | 'vidya' | 'system'
  timestamp: string
}

export type OmniSidebarPanel = null | 'library' | 'plugins' | 'projects' | 'settings'
export type OmniOperatingMode =
  | 'online'
  | 'local_ai'
  | 'offline_limited'
  | 'connecting'
  | 'unavailable'

interface GlobalContextType {
  isCollapsed: boolean
  setIsCollapsed: (isCollapsed: boolean) => void
  lang: OmniLang
  setLang: (lang: OmniLang) => void
  themeMode: OmniThemeMode
  setThemeMode: (mode: OmniThemeMode) => void
  toggleThemeMode: () => void
  isOnline: boolean
  operatingMode: OmniOperatingMode
  backendReachable: boolean
  ollamaAvailable: boolean
  userProfile: OmniUserProfile
  setUserProfile: (profile: OmniUserProfile) => void
  notifications: OmniNotification[]
  activeConvId: string | undefined
  setActiveConvId: (id: string | undefined) => void
  newChatVersion: number
  triggerNewChat: () => void
  historyVersion: number
  bumpHistory: () => void
  activePanel: OmniSidebarPanel
  setActivePanel: (panel: OmniSidebarPanel) => void
}

const DEFAULT_PROFILE: OmniUserProfile = {
  name: 'Local User',
  role: 'Offline-First Workspace',
  region: 'Andhra Pradesh / Telangana',
}

const DEFAULT_NOTIFICATIONS: OmniNotification[] = [
  {
    id: 'notif-1',
    title: 'Offline knowledge packs ready (KrishiAI, AapdaSOS, VidyaMesh)',
    module: 'system',
    timestamp: 'Ready',
  },
  {
    id: 'notif-2',
    title: 'SwasthyaPocket local EHR & QR transfer active',
    module: 'swasthya',
    timestamp: 'Local',
  },
]

const GlobalContext = createContext<GlobalContextType | undefined>(undefined)

export const GlobalProvider: React.FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false)
  const [lang, setLangState] = useState<OmniLang>('en')
  const [themeMode, setThemeModeState] = useState<OmniThemeMode>('dark')
  const [isOnline, setIsOnline] = useState<boolean>(true)
  const [backendReachable, setBackendReachable] = useState<boolean>(false)
  const [ollamaAvailable, setOllamaAvailable] = useState<boolean>(false)
  const [operatingMode, setOperatingMode] = useState<OmniOperatingMode>('connecting')
  const [userProfile, setUserProfile] = useState<OmniUserProfile>(DEFAULT_PROFILE)
  const [notifications] = useState<OmniNotification[]>(DEFAULT_NOTIFICATIONS)
  const [activeConvId, setActiveConvId] = useState<string | undefined>(undefined)
  const [newChatVersion, setNewChatVersion] = useState<number>(0)
  const [historyVersion, setHistoryVersion] = useState<number>(0)
  const [activePanel, setActivePanel] = useState<OmniSidebarPanel>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const savedLang = window.localStorage.getItem('omni_lang')
    if (savedLang === 'te' || savedLang === 'en') {
      setLangState(savedLang)
    }
    const savedTheme = window.localStorage.getItem('omni_theme_mode')
    const initialTheme: OmniThemeMode = savedTheme === 'light' ? 'light' : 'dark'
    setThemeModeState(initialTheme)
    document.documentElement.dataset.theme = initialTheme

    setIsOnline(window.navigator.onLine)
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    // Visibility-aware backend & Ollama health polling with exponential backoff (15s healthy -> 60s degraded).
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let backoffMs = 15000

    const probe = async () => {
      if (cancelled || document.visibilityState === 'hidden') return
      try {
        const res = await fetch('/api/v1/ai/status', { cache: 'no-store' })
        if (!res.ok) throw new Error('status unavailable')
        const data = await res.json()
        if (cancelled) return
        const localService = Boolean(data?.localAiServiceAvailable)
        const ollamaReady = Boolean(data?.ollamaAvailable)
        const cloudReady = Boolean(data?.cloudConfigured) && window.navigator.onLine
        setBackendReachable(localService)
        setOllamaAvailable(ollamaReady)
        if (cloudReady && localService) {
          setOperatingMode('online')
          backoffMs = 15000
        } else if (ollamaReady || localService) {
          setOperatingMode('local_ai')
          backoffMs = 15000
        } else if (window.navigator.onLine) {
          setOperatingMode('offline_limited')
          backoffMs = Math.min(60000, backoffMs * 2)
        } else {
          setOperatingMode('offline_limited')
          backoffMs = Math.min(60000, backoffMs * 2)
        }
      } catch {
        if (cancelled) return
        setBackendReachable(false)
        setOllamaAvailable(false)
        setOperatingMode(window.navigator.onLine ? 'unavailable' : 'offline_limited')
        backoffMs = Math.min(60000, backoffMs * 2)
      } finally {
        if (!cancelled) {
          timer = setTimeout(probe, backoffMs)
        }
      }
    }

    probe()
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer)
        backoffMs = 15000
        probe()
      }
    }
    const handleOnlineProbe = () => {
      if (timer) clearTimeout(timer)
      backoffMs = 15000
      probe()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('online', handleOnlineProbe)

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnlineProbe)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

  const setLang = useCallback((next: OmniLang) => {
    setLangState(next)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('omni_lang', next)
    }
  }, [])

  const setThemeMode = useCallback((next: OmniThemeMode) => {
    setThemeModeState(next)
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('omni_theme_mode', next)
      document.documentElement.dataset.theme = next
    }
  }, [])

  const toggleThemeMode = useCallback(() => {
    setThemeMode(themeMode === 'dark' ? 'light' : 'dark')
  }, [setThemeMode, themeMode])

  const triggerNewChat = useCallback(() => {
    setActiveConvId(undefined)
    setActivePanel(null)
    setNewChatVersion((v) => v + 1)
  }, [])

  const bumpHistory = useCallback(() => {
    setHistoryVersion((v) => v + 1)
  }, [])

  return (
    <GlobalContext.Provider
      value={{
        isCollapsed,
        setIsCollapsed,
        lang,
        setLang,
        themeMode,
        setThemeMode,
        toggleThemeMode,
        isOnline,
        operatingMode,
        backendReachable,
        ollamaAvailable,
        userProfile,
        setUserProfile,
        notifications,
        activeConvId,
        setActiveConvId,
        newChatVersion,
        triggerNewChat,
        historyVersion,
        bumpHistory,
        activePanel,
        setActivePanel,
      }}
    >
      {children}
    </GlobalContext.Provider>
  )
}

export const useGlobalContext = (): GlobalContextType => {
  const context = useContext(GlobalContext)
  if (!context) {
    throw new Error('useGlobalContext must be used within a GlobalProvider')
  }
  return context
}
