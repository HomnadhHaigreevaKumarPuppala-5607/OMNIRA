import React, { useCallback, useEffect, useState } from 'react'
import {
  Avatar,
  Box,
  Flex,
  HStack,
  IconButton,
  Input,
  Menu,
  MenuButton,
  MenuItem,
  MenuList,
  Text,
  useMediaQuery,
  VStack,
} from '@chakra-ui/react'
import {
  MdAdd,
  MdChatBubbleOutline,
  MdDeleteOutline,
  MdEdit,
  MdEditSquare,
  MdFolderOpen,
  MdMemory,
  MdMoreHoriz,
  MdOutlineExtension,
  MdOutlineLibraryBooks,
  MdOutlinePushPin,
  MdOutlineWorkspaces,
  MdPushPin,
  MdSearch,
  MdSettings,
  MdViewSidebar,
} from 'react-icons/md'
import { useRouter } from 'next/router'
import { useGlobalContext } from '@/contexts/GlobalContext'
import { getOmniUiPalette } from '@/styles/omniTokens'
import {
  listAiConversations,
  pinAiConversation,
  renameAiConversation,
  softDeleteAiConversation,
  type AiConversationEntity,
} from '@/lib/aiConversationStore'

export default function SideBar() {
  const router = useRouter()
  const {
    isCollapsed,
    setIsCollapsed,
    lang,
    themeMode,
    userProfile,
    activeConvId,
    setActiveConvId,
    triggerNewChat,
    historyVersion,
    bumpHistory,
    setActivePanel,
    isOnline,
  } = useGlobalContext()
  const [isMobile] = useMediaQuery('(max-width: 768px)')
  const palette = getOmniUiPalette(themeMode)
  const isTe = lang === 'te'

  const [convs, setConvs] = useState<AiConversationEntity[]>([])
  const [showSearch, setShowSearch] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const loadHistory = useCallback(async () => {
    try {
      const list = await listAiConversations(undefined, {
        searchQuery: searchQuery.trim() || undefined,
        sortBy: 'updatedAt',
      })
      setConvs(list)
    } catch {
      setConvs([])
    }
  }, [searchQuery])

  useEffect(() => {
    loadHistory()
  }, [loadHistory, historyVersion])

  const pinnedConvs = convs.filter((c) => c.isPinned === 1)
  const recentConvs = convs.filter((c) => c.isPinned !== 1)

  const handleSelectConv = (convId: string) => {
    setActiveConvId(convId)
    setActivePanel(null)
    if (router.pathname !== '/') {
      router.push('/')
    }
    if (isMobile) setIsCollapsed(true)
  }

  const handleNewChat = () => {
    triggerNewChat()
    if (router.pathname !== '/') {
      router.push('/')
    }
    if (isMobile) setIsCollapsed(true)
  }

  const handlePin = async (c: AiConversationEntity) => {
    await pinAiConversation(c.conversationId, c.isPinned !== 1)
    bumpHistory()
    loadHistory()
  }

  const handleRename = async (c: AiConversationEntity) => {
    const next = window.prompt('Rename conversation:', c.title)
    if (next && next.trim()) {
      await renameAiConversation(c.conversationId, next)
      bumpHistory()
      loadHistory()
    }
  }

  const handleDelete = async (c: AiConversationEntity) => {
    if (!window.confirm('Delete this conversation?')) return
    await softDeleteAiConversation(c.conversationId)
    if (activeConvId === c.conversationId) {
      triggerNewChat()
    }
    bumpHistory()
    loadHistory()
  }

  if (isCollapsed) {
    if (isMobile) return null
    return (
      <Flex
        direction="column"
        align="center"
        justify="space-between"
        w="60px"
        minW="60px"
        h="100vh"
        py={3}
        bg={palette.sidebar}
        borderRight={`1px solid ${palette.border}`}
      >
        <VStack spacing={2}>
          <IconButton
            aria-label="Open sidebar"
            icon={<MdViewSidebar size={20} />}
            size="sm"
            variant="ghost"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => setIsCollapsed(false)}
          />
          <IconButton
            aria-label="New chat"
            icon={<MdEditSquare size={18} />}
            size="sm"
            variant="ghost"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={handleNewChat}
          />
          <IconButton
            aria-label="Library"
            icon={<MdOutlineLibraryBooks size={18} />}
            size="sm"
            variant="ghost"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => setActivePanel('library')}
          />
          <IconButton
            aria-label="Plugins"
            icon={<MdOutlineExtension size={18} />}
            size="sm"
            variant="ghost"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => setActivePanel('plugins')}
          />
        </VStack>
        <IconButton
          aria-label="Settings"
          icon={<MdSettings size={18} />}
          size="sm"
          variant="ghost"
          color={palette.textSecondary}
          _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
          onClick={() => setActivePanel('settings')}
        />
      </Flex>
    )
  }

  const renderConvRow = (c: AiConversationEntity) => {
    const active = activeConvId === c.conversationId
    return (
      <HStack
        key={c.conversationId}
        px={2.5}
        py={1.5}
        borderRadius="10px"
        bg={active ? palette.surfaceHover : 'transparent'}
        _hover={{ bg: palette.surfaceHover }}
        cursor="pointer"
        justify="space-between"
        role="group"
        spacing={1}
        onClick={() => handleSelectConv(c.conversationId)}
      >
        <HStack spacing={2} flex={1} minW={0}>
          <MdChatBubbleOutline size={13} color={palette.textSecondary} style={{ flexShrink: 0 }} />
          <Text
            fontSize="13px"
            color={active ? palette.textPrimary : palette.textSecondary}
            fontWeight={active ? '500' : '400'}
            noOfLines={1}
            flex={1}
            _groupHover={{ color: palette.textPrimary }}
          >
            {c.title}
          </Text>
        </HStack>
        <Menu placement="bottom-end" isLazy>
          <MenuButton
            as={IconButton}
            aria-label="Conversation options"
            icon={<MdMoreHoriz size={16} />}
            size="xs"
            variant="ghost"
            opacity={{ base: 0.7, md: 0 }}
            _groupHover={{ opacity: 1 }}
            color={palette.textSecondary}
            _hover={{ bg: palette.surface, color: palette.textPrimary }}
            onClick={(e) => e.stopPropagation()}
          />
          <MenuList
            bg={palette.surface}
            borderColor={palette.border}
            minW="150px"
            py={1}
            fontSize="sm"
            onClick={(e) => e.stopPropagation()}
          >
            <MenuItem
              bg="transparent"
              _hover={{ bg: palette.surfaceHover }}
              icon={c.isPinned === 1 ? <MdPushPin /> : <MdOutlinePushPin />}
              onClick={() => handlePin(c)}
            >
              {c.isPinned === 1 ? 'Unpin' : 'Pin'}
            </MenuItem>
            <MenuItem
              bg="transparent"
              _hover={{ bg: palette.surfaceHover }}
              icon={<MdEdit />}
              onClick={() => handleRename(c)}
            >
              Rename
            </MenuItem>
            <MenuItem
              bg="transparent"
              color={palette.danger}
              _hover={{ bg: palette.surfaceHover }}
              icon={<MdDeleteOutline />}
              onClick={() => handleDelete(c)}
            >
              Delete
            </MenuItem>
          </MenuList>
        </Menu>
      </HStack>
    )
  }

  return (
    <>
      {isMobile && (
        <Box
          position="fixed"
          inset={0}
          bg={palette.overlay}
          zIndex={1199}
          onClick={() => setIsCollapsed(true)}
        />
      )}
      <Flex
        direction="column"
        w="260px"
        minW="260px"
        h="100vh"
        bg={palette.sidebar}
        borderRight={`1px solid ${palette.border}`}
        position={isMobile ? 'fixed' : 'relative'}
        left={0}
        top={0}
        zIndex={1200}
        px={2.5}
        py={3}
      >
        {/* Top brand + search + collapse */}
        <Flex align="center" justify="space-between" px={1.5} mb={3}>
          <HStack spacing={2} cursor="pointer" onClick={handleNewChat}>
            <Box
              as="img"
              src="/logo-icon.png"
              alt="OMNIRA"
              h="26px"
              w="26px"
              borderRadius="7px"
              objectFit="contain"
            />
            <Text fontSize="15px" fontWeight="700" color={palette.textPrimary} letterSpacing="0.06em">
              OMNIRA
            </Text>
          </HStack>
          <HStack spacing={0.5}>
            <IconButton
              aria-label="Search conversations"
              icon={<MdSearch size={18} />}
              size="sm"
              variant="ghost"
              color={palette.textSecondary}
              _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
              onClick={() => setShowSearch((s) => !s)}
            />
            <IconButton
              aria-label="Collapse sidebar"
              icon={<MdViewSidebar size={18} />}
              size="sm"
              variant="ghost"
              color={palette.textSecondary}
              _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
              onClick={() => setIsCollapsed(true)}
            />
          </HStack>
        </Flex>

        {showSearch && (
          <Box px={1} mb={2.5}>
            <Input
              size="sm"
              placeholder={isTe ? 'చాట్‌లను వెతకండి...' : 'Search chats...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              bg={palette.surface}
              border={`1px solid ${palette.border}`}
              borderRadius="10px"
              color={palette.textPrimary}
              _placeholder={{ color: palette.textSecondary }}
              autoFocus
            />
          </Box>
        )}

        {/* Primary gradient CTA + EXPLORE nav */}
        <Box
          as="button"
          className="omni-new-session-btn"
          w="100%"
          py={2.5}
          px={3}
          mb={5}
          borderRadius="12px"
          display="flex"
          alignItems="center"
          justifyContent="center"
          gap={2}
          fontSize="14px"
          fontWeight="700"
          onClick={handleNewChat}
        >
          <MdAdd size={18} />
          <Text as="span">{isTe ? 'కొత్త సెషన్' : 'New Session'}</Text>
        </Box>

        <Text
          px={2.5}
          mb={1.5}
          fontSize="10.5px"
          fontWeight="700"
          letterSpacing="0.09em"
          color={palette.textSecondary}
          textTransform="uppercase"
        >
          {isTe ? 'అన్వేషించండి' : 'EXPLORE'}
        </Text>
        <VStack align="stretch" spacing={0.5} mb={5}>
          <HStack
            px={2.5}
            py={2}
            borderRadius="10px"
            bg={palette.surfaceHover}
            border={`1px solid ${palette.border}`}
            cursor="pointer"
            spacing={2.5}
            onClick={handleNewChat}
            _hover={{ opacity: 0.94 }}
          >
            <MdOutlineWorkspaces size={17} color="#A78BFA" />
            <Text fontSize="13.5px" fontWeight="600" color={palette.textPrimary}>
              {isTe ? 'వర్క్‌స్పేస్' : 'Workspace'}
            </Text>
          </HStack>
          <HStack
            px={2.5}
            py={2}
            borderRadius="10px"
            cursor="pointer"
            spacing={2.5}
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => {
              setActivePanel('library')
              if (isMobile) setIsCollapsed(true)
            }}
          >
            <MdOutlineLibraryBooks size={17} />
            <Text fontSize="13.5px" fontWeight="500">
              {isTe ? 'లైబ్రరీ' : 'Library'}
            </Text>
          </HStack>
          <HStack
            px={2.5}
            py={2}
            borderRadius="10px"
            cursor="pointer"
            spacing={2.5}
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => {
              setActivePanel('settings')
              if (isMobile) setIsCollapsed(true)
            }}
          >
            <MdMemory size={17} />
            <Text fontSize="13.5px" fontWeight="500">
              {isTe ? 'మోడల్ హబ్' : 'Model Hub'}
            </Text>
          </HStack>
          <HStack
            px={2.5}
            py={2}
            borderRadius="10px"
            cursor="pointer"
            justify="space-between"
            color={palette.textSecondary}
            _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
            onClick={() => {
              setActivePanel('plugins')
              if (isMobile) setIsCollapsed(true)
            }}
          >
            <HStack spacing={2.5}>
              <MdOutlineExtension size={17} />
              <Text fontSize="13.5px" fontWeight="500">
                {isTe ? 'ప్లగిన్‌లు' : 'Plugins'}
              </Text>
            </HStack>
            <Box
              px={2}
              py={0.5}
              borderRadius="full"
              bg={palette.surface}
              border={`1px solid ${palette.border}`}
              fontSize="10px"
              fontWeight="600"
              color={palette.textSecondary}
            >
              Active
            </Box>
          </HStack>
        </VStack>

        {/* Scrollable sections: Pinned, Projects, Recents */}
        <Box flex={1} overflowY="auto" pr={0.5}>
          {pinnedConvs.length > 0 && (
            <Box mb={4}>
              <Text
                px={2.5}
                mb={1}
                fontSize="11.5px"
                fontWeight="600"
                color={palette.textSecondary}
              >
                {isTe ? 'పిన్ చేసినవి' : 'Pinned'}
              </Text>
              <VStack align="stretch" spacing={0.5}>
                {pinnedConvs.map(renderConvRow)}
              </VStack>
            </Box>
          )}

          <Box mb={4}>
            <Flex align="center" justify="space-between" px={2.5} mb={1}>
              <Text
                fontSize="10.5px"
                fontWeight="700"
                letterSpacing="0.09em"
                color={palette.textSecondary}
                textTransform="uppercase"
              >
                {isTe ? 'ప్రాజెక్టులు' : 'PROJECTS'}
              </Text>
              <IconButton
                aria-label="Manage projects"
                icon={<MdAdd size={14} />}
                size="xs"
                variant="ghost"
                color={palette.textSecondary}
                _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
                onClick={() => {
                  setActivePanel('projects')
                  if (isMobile) setIsCollapsed(true)
                }}
              />
            </Flex>
            <HStack
              px={2.5}
              py={1.5}
              borderRadius="10px"
              cursor="pointer"
              color={palette.textSecondary}
              _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
              onClick={() => {
                setActivePanel('projects')
                if (isMobile) setIsCollapsed(true)
              }}
            >
              <MdFolderOpen size={15} />
              <Text fontSize="13px">
                {isTe ? 'ప్రాజెక్టులు లేవు' : 'Default Workspace'}
              </Text>
            </HStack>
          </Box>

          <Box>
            <Text
              px={2.5}
              mb={1.5}
              fontSize="10.5px"
              fontWeight="700"
              letterSpacing="0.09em"
              color={palette.textSecondary}
              textTransform="uppercase"
            >
              {isTe ? 'ఇటీవలి చాట్‌లు' : 'RECENT CHATS'}
            </Text>
            {recentConvs.length === 0 ? (
              <Text px={2.5} py={1.5} fontSize="12.5px" color={palette.textSecondary}>
                {searchQuery ? 'No matching chats' : 'No saved chats yet'}
              </Text>
            ) : (
              <VStack align="stretch" spacing={0.5}>
                {recentConvs.map(renderConvRow)}
              </VStack>
            )}
          </Box>
        </Box>

        {/* Bottom profile & settings */}
        <HStack
          mt={2}
          pt={2.5}
          px={2}
          py={2}
          borderTop={`1px solid ${palette.border}`}
          borderRadius="10px"
          cursor="pointer"
          _hover={{ bg: palette.surfaceHover }}
          onClick={() => {
            setActivePanel('settings')
            if (isMobile) setIsCollapsed(true)
          }}
        >
          <Avatar
            size="sm"
            name={userProfile.name}
            bg={palette.accent}
            color="#fff"
            fontSize="xs"
          />
          <Box flex={1} minW={0}>
            <Text fontSize="13px" fontWeight="600" color={palette.textPrimary} noOfLines={1}>
              {userProfile.name}
            </Text>
            <Text fontSize="11px" color={palette.textSecondary} noOfLines={1}>
              {isOnline ? 'Online' : 'Offline'} • Settings
            </Text>
          </Box>
          <MdSettings size={16} color={palette.textSecondary} />
        </HStack>
      </Flex>
    </>
  )
}
