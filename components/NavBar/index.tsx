import React from 'react'
import { Avatar, Box, Flex, HStack, IconButton, Text, useMediaQuery } from '@chakra-ui/react'
import {
  MdDarkMode,
  MdKeyboardArrowDown,
  MdLanguage,
  MdLightMode,
  MdMenu,
  MdSettings,
  MdShowChart,
} from 'react-icons/md'
import { useGlobalContext } from '@/contexts/GlobalContext'
import { getOmniUiPalette } from '@/styles/omniTokens'

export default function NavBar() {
  const {
    isCollapsed,
    setIsCollapsed,
    lang,
    setLang,
    themeMode,
    toggleThemeMode,
    operatingMode,
    userProfile,
    setActivePanel,
  } = useGlobalContext()
  const [isMobile] = useMediaQuery('(max-width: 768px)')
  const palette = getOmniUiPalette(themeMode)
  const isDark = themeMode === 'dark'

  const modeMeta: Record<string, { label: string; color: string; sub: string }> = {
    online: { label: 'Online', color: palette.success, sub: 'qwen2.5-3b-instruct (Local + Ready)' },
    local_ai: { label: 'Local AI', color: '#38BDF8', sub: 'qwen2.5-3b-instruct (Local Node)' },
    offline_limited: { label: 'Offline Limited', color: palette.warning, sub: 'Local knowledge fallback' },
    connecting: { label: 'Connecting…', color: palette.textSecondary, sub: 'Checking local service…' },
    unavailable: { label: 'Unavailable', color: palette.danger, sub: 'Backend unreachable' },
  }
  const currentMode = modeMeta[operatingMode] || modeMeta.connecting

  return (
    <Flex
      as="header"
      h="60px"
      px={{ base: 3, md: 5 }}
      align="center"
      justify="space-between"
      bg={isDark ? 'rgba(11, 15, 25, 0.72)' : 'rgba(248, 250, 252, 0.85)'}
      backdropFilter="blur(14px)"
      borderBottom={`1px solid ${palette.border}`}
      flexShrink={0}
      zIndex={10}
    >
      <HStack spacing={2.5} minW={0}>
        {(isCollapsed || isMobile) && (
          <IconButton
            aria-label="Open menu"
            icon={<MdMenu size={20} />}
            size="sm"
            variant="ghost"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => setIsCollapsed(false)}
          />
        )}
        <Box minW={0}>
          <Text
            fontSize="14.5px"
            fontWeight="600"
            color={palette.textPrimary}
            letterSpacing="0.01em"
            lineHeight="1.2"
            noOfLines={1}
          >
            OMNIRA AI • Local Node
          </Text>
          <HStack spacing={1.5} display={{ base: 'none', sm: 'flex' }}>
            <MdShowChart size={12} color="#2DD4BF" />
            <Text fontSize="11px" color={palette.textSecondary} noOfLines={1}>
              {currentMode.sub}
            </Text>
          </HStack>
        </Box>
      </HStack>

      <HStack spacing={{ base: 1, md: 2 }}>
        <HStack
          display={{ base: 'none', lg: 'flex' }}
          px={3}
          py={1.5}
          borderRadius="10px"
          bg={palette.surface}
          border={`1px solid ${palette.border}`}
          spacing={1.5}
          cursor="pointer"
          _hover={{ bg: palette.surfaceHover }}
          onClick={() => setActivePanel('projects')}
        >
          <Text fontSize="12px" color={palette.textSecondary}>
            Workspace:
          </Text>
          <Text fontSize="12px" fontWeight="600" color={palette.textPrimary}>
            Default
          </Text>
          <MdKeyboardArrowDown size={15} color={palette.textSecondary} />
        </HStack>

        <HStack
          px={2.5}
          py={1}
          borderRadius="full"
          bg={isDark ? 'rgba(34, 197, 94, 0.12)' : 'rgba(22, 163, 74, 0.1)'}
          border={`1px solid ${currentMode.color}55`}
          spacing={1.5}
        >
          <Box
            w="7px"
            h="7px"
            borderRadius="full"
            bg={currentMode.color}
            boxShadow={`0 0 8px ${currentMode.color}`}
          />
          <Text fontSize="11.5px" fontWeight="600" color={currentMode.color}>
            {currentMode.label}
          </Text>
        </HStack>

        <HStack
          as="button"
          px={2}
          py={1}
          borderRadius="8px"
          spacing={1}
          color={palette.textSecondary}
          _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
          onClick={() => setLang(lang === 'en' ? 'te' : 'en')}
          title="Switch language"
        >
          <MdLanguage size={16} />
          <Text fontSize="xs" fontWeight="600">
            {lang === 'en' ? 'EN' : 'తె'}
          </Text>
        </HStack>

        <IconButton
          aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
          icon={isDark ? <MdLightMode size={18} /> : <MdDarkMode size={18} />}
          size="sm"
          variant="ghost"
          color={palette.textSecondary}
          _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
          onClick={toggleThemeMode}
        />

        <IconButton
          aria-label="Open settings"
          icon={<MdSettings size={18} />}
          size="sm"
          variant="ghost"
          display={{ base: 'none', sm: 'inline-flex' }}
          color={palette.textSecondary}
          _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
          onClick={() => setActivePanel('settings')}
        />

        <Avatar
          size="xs"
          name={userProfile.name}
          bg={isDark ? 'rgba(99, 102, 241, 0.35)' : palette.accent}
          color="#fff"
          border={`1px solid ${palette.border}`}
          cursor="pointer"
          onClick={() => setActivePanel('settings')}
        />
      </HStack>
    </Flex>
  )
}
