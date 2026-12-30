import React, { useCallback, useEffect, useState } from 'react'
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
import { omniColors } from '@/styles/omniTokens'

interface WorkflowMonitorPanelProps {
  conversationId?: string
  lang?: 'en' | 'te'
  onClose: () => void
}

export default function WorkflowMonitorPanel({
  conversationId,
  lang = 'en',
  onClose,
}: WorkflowMonitorPanelProps) {
  const [goal, setGoal] = useState('')
  const [autonomyLevel, setAutonomyLevel] = useState('2')
  const [activeWf, setActiveWf] = useState<any>(null)
  const [history, setHistory] = useState<any[]>([])
  const [busy, setBusy] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const loadHistory = useCallback(async () => {
    try {
      const r = await fetch('/api/v1/ai/workflows')
      if (r.ok) {
        const d = await r.json()
        if (Array.isArray(d.workflows)) setHistory(d.workflows)
      }
    } catch {}
  }, [])

  useEffect(() => {
    loadHistory()
  }, [loadHistory])

  const callAction = async (payload: Record<string, any>) => {
    setBusy(true)
    setErrorText(null)
    try {
      const r = await fetch('/api/v1/ai/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d?.detail || d?.error?.message || `HTTP ${r.status}`)
      if (d.workflow) setActiveWf(d.workflow)
      await loadHistory()
    } catch (e: any) {
      setErrorText(e?.message || 'Workflow action failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box
      p={4}
      borderRadius="xl"
      bg={omniColors.bgNavyDeep}
      border={`1px solid ${omniColors.accentCyan}`}
      mb={4}
    >
      <Flex justify="space-between" align="center" mb={3} flexWrap="wrap" gap={2}>
        <HStack>
          <Badge colorScheme="cyan">AGENT WORKFLOWS</Badge>
          {activeWf && (
            <Badge colorScheme={activeWf.status === 'COMPLETED' ? 'green' : activeWf.status === 'WAITING_FOR_APPROVAL' ? 'yellow' : 'purple'}>
              {activeWf.status}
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
        <Input
          size="sm"
          flex="1"
          minW="220px"
          bg={omniColors.bgNavyElevated}
          color={omniColors.textOnDark}
          placeholder="Describe a multi-step goal (e.g. Analyze rice feasibility and prepare a draft report)..."
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
        <Select
          size="sm"
          maxW="190px"
          bg={omniColors.bgNavyElevated}
          color={omniColors.textOnDark}
          value={autonomyLevel}
          onChange={(e) => setAutonomyLevel(e.target.value)}
        >
          <option value="1">Level 1: Suggest Only</option>
          <option value="2">Level 2: Approve Each</option>
          <option value="3">Level 3: Approve Workflow</option>
          <option value="4">Level 4: Safe Pre-Auth</option>
        </Select>
        <Button
          size="sm"
          colorScheme="cyan"
          isLoading={busy}
          isDisabled={!goal.trim()}
          onClick={() =>
            callAction({
              action: 'plan',
              userRequest: goal,
              conversationId,
              autonomyLevel: Number(autonomyLevel),
              lang,
            })
          }
        >
          Plan Workflow
        </Button>
      </HStack>

      {activeWf && (
        <VStack align="stretch" spacing={2} p={3} borderRadius="md" bg={omniColors.bgNavyElevated} mb={3}>
          <Flex justify="space-between" align="center" flexWrap="wrap" gap={2}>
            <Text fontSize="xs" fontWeight="bold" color={omniColors.textOnDark}>
              {activeWf.name}: {activeWf.user_request}
            </Text>
            <HStack spacing={1.5}>
              <Button size="xs" colorScheme="teal" isLoading={busy} onClick={() => callAction({ action: 'execute', workflowId: activeWf.workflow_id })}>
                Run
              </Button>
              <Button size="xs" colorScheme="green" isLoading={busy} onClick={() => callAction({ action: 'approve', workflowId: activeWf.workflow_id })}>
                Approve All
              </Button>
              <Button size="xs" colorScheme="yellow" variant="outline" isLoading={busy} onClick={() => callAction({ action: 'pause', workflowId: activeWf.workflow_id })}>
                Pause
              </Button>
              <Button size="xs" colorScheme="blue" variant="outline" isLoading={busy} onClick={() => callAction({ action: 'resume', workflowId: activeWf.workflow_id })}>
                Resume
              </Button>
              <Button size="xs" colorScheme="red" variant="outline" isLoading={busy} onClick={() => callAction({ action: 'cancel', workflowId: activeWf.workflow_id })}>
                Cancel
              </Button>
            </HStack>
          </Flex>

          {(activeWf.tasks || []).map((t: any) => (
            <Flex key={t.task_id} justify="space-between" align="center" p={2} borderRadius="md" bg={omniColors.bgNavyDeep} gap={2} flexWrap="wrap">
              <Box>
                <Text fontSize="xs" color={omniColors.textOnDark}>
                  [{t.assigned_agent}] {t.description}
                </Text>
                {t.output_summary && (
                  <Text fontSize="2xs" color={omniColors.textMutedDark} noOfLines={2}>
                    {t.output_summary}
                  </Text>
                )}
                {t.error && (
                  <Text fontSize="2xs" color="red.300">
                    Error: {t.error}
                  </Text>
                )}
              </Box>
              <HStack>
                <Badge colorScheme={t.status === 'COMPLETED' ? 'green' : t.status === 'WAITING_FOR_APPROVAL' ? 'yellow' : t.status === 'FAILED' ? 'red' : 'gray'}>
                  {t.status}
                </Badge>
                {t.status === 'WAITING_FOR_APPROVAL' && (
                  <>
                    <Button size="xs" colorScheme="green" onClick={() => callAction({ action: 'approve', workflowId: activeWf.workflow_id, taskId: t.task_id })}>
                      Approve
                    </Button>
                    <Button size="xs" colorScheme="red" variant="outline" onClick={() => callAction({ action: 'reject', workflowId: activeWf.workflow_id, taskId: t.task_id })}>
                      Reject
                    </Button>
                  </>
                )}
              </HStack>
            </Flex>
          ))}

          {activeWf.final_output && (
            <Box p={2} borderRadius="md" bg="blackAlpha.400">
              <Text fontSize="xs" fontWeight="bold" color="teal.200">
                Final Output
              </Text>
              <Text fontSize="xs" color={omniColors.textOnDark} whiteSpace="pre-wrap">
                {activeWf.final_output}
              </Text>
            </Box>
          )}
        </VStack>
      )}

      {history.length > 0 && (
        <HStack spacing={2} flexWrap="wrap">
          <Text fontSize="2xs" color={omniColors.textMutedDark}>
            History:
          </Text>
          {history.slice(0, 4).map((w) => (
            <Button key={w.workflow_id} size="xs" variant="outline" colorScheme="gray" onClick={() => setActiveWf(w)}>
              {w.name} ({w.status})
            </Button>
          ))}
        </HStack>
      )}
    </Box>
  )
}
