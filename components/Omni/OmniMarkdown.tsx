import React, { useState } from 'react'
import { Box, Button, Code, HStack, Text } from '@chakra-ui/react'
import { MdCheck, MdContentCopy } from 'react-icons/md'
import type { OmniUiPalette } from '@/styles/omniTokens'

function CodeBlock({
  language,
  code,
  palette,
}: {
  language: string
  code: string
  palette: OmniUiPalette
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard?.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <Box
      my={3}
      borderRadius="12px"
      overflow="hidden"
      border={`1px solid ${palette.border}`}
      bg={palette.codeBg}
    >
      <HStack
        px={3.5}
        py={1.5}
        bg={palette.codeHeader}
        justify="space-between"
        borderBottom={`1px solid ${palette.border}`}
      >
        <Text fontSize="xs" fontWeight="500" color={palette.textSecondary} fontFamily="mono">
          {language || 'code'}
        </Text>
        <Button
          size="xs"
          variant="ghost"
          color={palette.textSecondary}
          _hover={{ bg: palette.surfaceHover, color: palette.textPrimary }}
          leftIcon={copied ? <MdCheck size={14} /> : <MdContentCopy size={14} />}
          onClick={handleCopy}
          fontWeight="500"
          h="24px"
          px={2}
        >
          {copied ? 'Copied' : 'Copy code'}
        </Button>
      </HStack>
      <Box
        as="pre"
        p={3.5}
        overflowX="auto"
        fontSize="13px"
        lineHeight="1.55"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        color={palette.textPrimary}
        m={0}
      >
        <code>{code}</code>
      </Box>
    </Box>
  )
}

function renderInline(text: string, palette: OmniUiPalette, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = []
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let idx = 0

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const raw = match[0]
    if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push(
        <Code
          key={`${keyPrefix}-c-${idx++}`}
          bg={palette.surfaceHover}
          color={palette.textPrimary}
          px={1.5}
          py={0.5}
          borderRadius="6px"
          fontSize="0.88em"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {raw.slice(1, -1)}
        </Code>,
      )
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      nodes.push(
        <Text as="strong" key={`${keyPrefix}-b-${idx++}`} fontWeight="600">
          {raw.slice(2, -2)}
        </Text>,
      )
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      nodes.push(
        <Text as="em" key={`${keyPrefix}-i-${idx++}`} fontStyle="italic">
          {raw.slice(1, -1)}
        </Text>,
      )
    }
    lastIndex = tokenRegex.lastIndex
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

export default function OmniMarkdown({
  content,
  palette,
}: {
  content: string
  palette: OmniUiPalette
}) {
  const segments = content.split(/(```[\w-]*\n[\s\S]*?```)/g)

  return (
    <Box fontSize="15px" lineHeight="1.65" color={palette.textPrimary} wordBreak="break-word">
      {segments.map((seg, sIdx) => {
        if (seg.startsWith('```') && seg.endsWith('```')) {
          const firstNewline = seg.indexOf('\n')
          const lang = firstNewline > 3 ? seg.slice(3, firstNewline).trim() : ''
          const code = firstNewline > -1 ? seg.slice(firstNewline + 1, -3).replace(/\n$/, '') : seg.slice(3, -3)
          return <CodeBlock key={`cb-${sIdx}`} language={lang} code={code} palette={palette} />
        }

        const lines = seg.split('\n')
        const blocks: React.ReactNode[] = []
        let listItems: string[] = []
        let listType: 'ul' | 'ol' | null = null

        const flushList = (key: string) => {
          if (!listItems.length || !listType) return
          const Tag = listType
          blocks.push(
            <Box
              as={Tag}
              key={key}
              pl={5}
              my={2}
              style={{ listStyleType: listType === 'ul' ? 'disc' : 'decimal' }}
            >
              {listItems.map((item, iIdx) => (
                <Box as="li" key={`${key}-${iIdx}`} mb={1}>
                  {renderInline(item, palette, `${key}-${iIdx}`)}
                </Box>
              ))}
            </Box>,
          )
          listItems = []
          listType = null
        }

        lines.forEach((line, lIdx) => {
          const trimmed = line.trim()
          const key = `s${sIdx}-l${lIdx}`

          if (!trimmed) {
            flushList(`${key}-flush`)
            return
          }
          if (trimmed.startsWith('### ')) {
            flushList(`${key}-flush`)
            blocks.push(
              <Text key={key} fontSize="15px" fontWeight="600" mt={3} mb={1}>
                {renderInline(trimmed.slice(4), palette, key)}
              </Text>,
            )
            return
          }
          if (trimmed.startsWith('## ')) {
            flushList(`${key}-flush`)
            blocks.push(
              <Text key={key} fontSize="17px" fontWeight="600" mt={3.5} mb={1.5}>
                {renderInline(trimmed.slice(3), palette, key)}
              </Text>,
            )
            return
          }
          if (trimmed.startsWith('# ')) {
            flushList(`${key}-flush`)
            blocks.push(
              <Text key={key} fontSize="19px" fontWeight="700" mt={4} mb={1.5}>
                {renderInline(trimmed.slice(2), palette, key)}
              </Text>,
            )
            return
          }
          const ulMatch = /^[-*]\s+(.*)$/.exec(trimmed)
          if (ulMatch) {
            if (listType && listType !== 'ul') flushList(`${key}-sw`)
            listType = 'ul'
            listItems.push(ulMatch[1])
            return
          }
          const olMatch = /^\d+\.\s+(.*)$/.exec(trimmed)
          if (olMatch) {
            if (listType && listType !== 'ol') flushList(`${key}-sw`)
            listType = 'ol'
            listItems.push(olMatch[1])
            return
          }

          flushList(`${key}-flush`)
          blocks.push(
            <Text key={key} mb={1.5}>
              {renderInline(line, palette, key)}
            </Text>,
          )
        })

        flushList(`s${sIdx}-end`)
        return <React.Fragment key={`seg-${sIdx}`}>{blocks}</React.Fragment>
      })}
    </Box>
  )
}
