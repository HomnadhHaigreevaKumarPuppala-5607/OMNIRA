import React from 'react'
import {
  Badge,
  Box,
  Button,
  Flex,
  Heading,
  HStack,
  Text,
  VStack,
} from '@chakra-ui/react'
import { useRouter } from 'next/router'
import {
  MdAgriculture,
  MdArrowBack,
  MdChevronRight,
  MdCloudDone,
  MdCloudOff,
  MdEmergency,
  MdHealthAndSafety,
  MdSchool,
} from 'react-icons/md'
import {
  omniColors,
  omniModuleThemes,
  omniShadows,
  omniTransitions,
  OmniModuleId,
} from '@/styles/omniTokens'
import { OmniLang, omniStrings } from '@/i18n/strings'

const MODULE_META: Record<
  OmniModuleId,
  { accent: string; route: string; Icon: React.ElementType; tagEn: string; tagTe: string }
> = {
  krishi: {
    accent: omniModuleThemes.krishi.accent,
    route: '/krishi',
    Icon: MdAgriculture,
    tagEn: 'Offline Ready',
    tagTe: 'ఆఫ్‌లైన్ సిద్ధం',
  },
  aapda: {
    accent: omniModuleThemes.aapda.accent,
    route: '/aapda',
    Icon: MdEmergency,
    tagEn: 'Instant SOS',
    tagTe: 'తక్షణ SOS',
  },
  swasthya: {
    accent: omniModuleThemes.swasthya.accent,
    route: '/swasthya',
    Icon: MdHealthAndSafety,
    tagEn: 'EHR + QR + Merkle',
    tagTe: 'EHR + QR + మెర్కిల్',
  },
  vidya: {
    accent: omniModuleThemes.vidya.accent,
    route: '/vidya',
    Icon: MdSchool,
    tagEn: 'Tutor + Quizzes',
    tagTe: 'ట్యూటర్ + క్విజ్',
  },
}

export function OnlineStatusBadge({
  isOnline,
  lang,
}: {
  isOnline: boolean
  lang: OmniLang
}) {
  const t = omniStrings[lang]
  const color = isOnline
    ? omniColors.accentTealBright
    : omniColors.statusWarning

  return (
    <HStack
      spacing={1.5}
      px={3}
      py={1.5}
      borderRadius="full"
      border={`1px solid ${color}`}
      bg="rgba(18, 28, 46, 0.9)"
      aria-live="polite"
    >
      <Box as={isOnline ? MdCloudDone : MdCloudOff} color={color} size="14px" />
      <Text fontSize="xs" fontWeight="600" color={color}>
        {isOnline ? t.online : t.offline}
      </Text>
    </HStack>
  )
}

export function LanguageToggle({
  lang,
  onChange,
}: {
  lang: OmniLang
  onChange: (next: OmniLang) => void
}) {
  const nextLang: OmniLang = lang === 'en' ? 'te' : 'en'
  return (
    <Button
      size="sm"
      h="36px"
      bg={omniColors.bgNavy}
      color={omniColors.textOnDark}
      border={`1px solid ${omniColors.bgNavyBorder}`}
      _hover={{ borderColor: omniColors.accentTealBright }}
      onClick={() => onChange(nextLang)}
      aria-label="Switch language between English and Telugu"
    >
      {lang === 'te' ? 'EN | తెలుగు' : 'EN | తె'}
    </Button>
  )
}

export function OmniModuleCard({
  moduleId,
  lang,
}: {
  moduleId: OmniModuleId
  lang: OmniLang
}) {
  const router = useRouter()
  const t = omniStrings[lang]
  const meta = MODULE_META[moduleId]
  const copy = t.modules[moduleId]

  return (
    <Box
      as="button"
      type="button"
      textAlign="left"
      w="100%"
      bg={omniColors.surfaceLight}
      color={omniColors.textOnLight}
      borderRadius="16px"
      p={5}
      border="1px solid #E2E8F0"
      boxShadow={omniShadows.subtle}
      transition={omniTransitions.fast}
      _hover={{ transform: 'translateY(-3px)', borderColor: meta.accent, boxShadow: omniShadows.cardHover }}
      _focusVisible={{ outline: `2px solid ${meta.accent}` }}
      onClick={() => router.push(meta.route)}
    >
      <Flex align="center" justify="space-between" gap={4}>
        <HStack spacing={4} align="flex-start">
          <Flex
            w="48px"
            h="48px"
            minW="48px"
            borderRadius="12px"
            align="center"
            justify="center"
            bg={`${meta.accent}20`}
            color={meta.accent}
          >
            <Box as={meta.Icon} size="26px" />
          </Flex>
          <VStack align="flex-start" spacing={1}>
            <HStack spacing={2} flexWrap="wrap">
              <Text fontWeight="700" fontSize="md" color={omniColors.textOnLight}>
                {copy.title}
              </Text>
              <Badge
                bg={`${meta.accent}18`}
                color={meta.accent}
                fontSize="2xs"
                fontWeight="700"
                px={2}
                py={0.5}
                borderRadius="full"
              >
                {lang === 'te' ? meta.tagTe : meta.tagEn}
              </Badge>
            </HStack>
            <Text fontSize="sm" color={omniColors.textMutedLight} lineHeight="1.5">
              {copy.subtitle}
            </Text>
          </VStack>
        </HStack>
        <Box as={MdChevronRight} size="22px" color={omniColors.textMutedLight} />
      </Flex>
    </Box>
  )
}

export function ModuleComingSoonView({
  moduleId,
  lang,
}: {
  moduleId: OmniModuleId
  lang: OmniLang
}) {
  const router = useRouter()
  const t = omniStrings[lang]
  const meta = MODULE_META[moduleId]
  const copy = t.modules[moduleId]

  return (
    <Box
      bg={omniColors.surfaceLight}
      color={omniColors.textOnLight}
      borderRadius="18px"
      p={[6, 8]}
      maxW="680px"
      mx="auto"
      mt={6}
    >
      <VStack spacing={4} align="center" textAlign="center">
        <Flex
          w="64px"
          h="64px"
          borderRadius="full"
          align="center"
          justify="center"
          bg={`${meta.accent}20`}
          color={meta.accent}
        >
          <Box as={meta.Icon} size="32px" />
        </Flex>
        <Heading size="lg">{copy.title}</Heading>
        <Badge
          bg={omniColors.surfaceLightMuted}
          color={omniColors.textOnLight}
          px={3}
          py={1}
          borderRadius="full"
        >
          {t.comingSoon}
        </Badge>
        <Text color={omniColors.textMutedLight} lineHeight="1.65">
          {t.comingSoonDetail}
        </Text>
        <Button
          leftIcon={<MdArrowBack />}
          bg={omniColors.accentTeal}
          color="white"
          _hover={{ bg: omniColors.accentTealBright }}
          onClick={() => router.push('/')}
        >
          {t.backToHub}
        </Button>
      </VStack>
    </Box>
  )
}
