import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Code,
  Flex,
  HStack,
  Input,
  Text,
  Textarea,
  VStack,
} from '@chakra-ui/react'
import { omniColors } from '@/styles/omniTokens'

interface CodeWorkspacePanelProps {
  onClose: () => void
}

export default function CodeWorkspacePanel({ onClose }: CodeWorkspacePanelProps) {
  const [tree, setTree] = useState<any[]>([])
  const [selectedPath, setSelectedPath] = useState('')
  const [fileContent, setFileContent] = useState('')
  const [patch, setPatch] = useState<any>(null)
  const [testOutput, setTestOutput] = useState<string | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const loadTree = useCallback(async (dir = '.') => {
    try {
      const r = await fetch(`/api/v1/ai/workspace?type=tree&relPath=${encodeURIComponent(dir)}`)
      if (r.ok) {
        const d = await r.json()
        if (Array.isArray(d.items)) setTree(d.items)
      }
    } catch {}
  }, [])

  useEffect(() => {
    loadTree('.')
  }, [loadTree])

  const openFile = async (relPath: string) => {
    setErrorText(null)
    try {
      const r = await fetch(`/api/v1/ai/workspace?type=read&relPath=${encodeURIComponent(relPath)}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`)
      setSelectedPath(d.rel_path)
      setFileContent(d.content || '')
      setPatch(null)
    } catch (e: any) {
      setErrorText(e?.message || 'Unable to read file.')
    }
  }

  const runAction = async (payload: Record<string, any>) => {
    setBusy(true)
    setErrorText(null)
    try {
      const r = await fetch('/api/v1/ai/workspace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.detail || d?.error?.message || `HTTP ${r.status}`)
      if (d.patch) setPatch(d.patch)
      if (payload.action === 'test') {
        setTestOutput(`exit=${d.exit_code} (${d.elapsed_ms}ms)\n${d.stdout || d.stderr || ''}`)
      }
    } catch (e: any) {
      setErrorText(e?.message || 'Workspace action failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box p={4} borderRadius="xl" bg={omniColors.bgNavyDeep} border={`1px solid ${omniColors.accentCyan}`} mb={4}>
      <Flex justify="space-between" align="center" mb={3} flexWrap="wrap" gap={2}>
        <HStack>
          <Badge colorScheme="cyan">CONTROLLED CODE WORKSPACE</Badge>
          {patch && (
            <Badge colorScheme={patch.status === 'TESTED' ? 'green' : patch.status === 'APPLIED' ? 'teal' : patch.status === 'APPROVED' ? 'blue' : 'yellow'}>
              {patch.status}
            </Badge>
          )}
        </HStack>
        <Button size="xs" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </Flex>

      {errorText && (
        <Alert status="error" borderRadius="md" fontSize="xs" mb={3}>
          <AlertIcon />
          {errorText}
        </Alert>
      )}

      <HStack spacing={2} mb={3} flexWrap="wrap">
        {tree.slice(0, 10).map((it) => (
          <Button
            key={it.rel_path}
            size="xs"
            variant="outline"
            colorScheme={it.is_dir ? 'purple' : 'cyan'}
            onClick={() => (it.is_dir ? loadTree(it.rel_path) : openFile(it.rel_path))}
          >
            {it.is_dir ? `${it.name}/` : it.name}
          </Button>
        ))}
        <Button size="xs" variant="ghost" onClick={() => loadTree('.')}>
          Root
        </Button>
      </HStack>

      {selectedPath && (
        <VStack align="stretch" spacing={2}>
          <Text fontSize="xs" color={omniColors.textMutedDark}>
            Editing: {selectedPath}
          </Text>
          <Textarea
            size="xs"
            rows={6}
            fontFamily="mono"
            bg={omniColors.bgNavyElevated}
            color={omniColors.textOnDark}
            value={fileContent}
            onChange={(e) => setFileContent(e.target.value)}
          />
          <HStack spacing={2} flexWrap="wrap">
            <Button size="xs" colorScheme="cyan" isLoading={busy} onClick={() => runAction({ action: 'diff', rel_path: selectedPath, new_content: fileContent })}>
              Propose Diff
            </Button>
            {patch && patch.status === 'SUGGESTED' && (
              <Button size="xs" colorScheme="blue" isLoading={busy} onClick={() => runAction({ action: 'approve', patch_id: patch.patch_id })}>
                Approve Patch
              </Button>
            )}
            {patch && patch.status === 'APPROVED' && (
              <Button size="xs" colorScheme="teal" isLoading={busy} onClick={() => runAction({ action: 'apply', patch_id: patch.patch_id })}>
                Apply Approved Patch
              </Button>
            )}
            {patch && (patch.status === 'APPLIED' || patch.status === 'TESTED') && (
              <Button size="xs" colorScheme="orange" variant="outline" isLoading={busy} onClick={() => runAction({ action: 'rollback', patch_id: patch.patch_id })}>
                Rollback
              </Button>
            )}
          </HStack>
        </VStack>
      )}

      {patch?.diff_text && (
        <Box mt={3} p={2} borderRadius="md" bg="blackAlpha.500" maxH="160px" overflowY="auto">
          <Code display="block" whiteSpace="pre" fontSize="2xs" bg="transparent" color="green.200">
            {patch.diff_text}
          </Code>
        </Box>
      )}

      {testOutput && (
        <Box mt={2} p={2} borderRadius="md" bg="blackAlpha.500" maxH="140px" overflowY="auto">
          <Code display="block" whiteSpace="pre-wrap" fontSize="2xs" bg="transparent" color="cyan.200">
            {testOutput}
          </Code>
        </Box>
      )}
    </Box>
  )
}
