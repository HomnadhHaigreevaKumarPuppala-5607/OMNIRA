import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  SimpleGrid,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdArrowBack,
  MdBackup,
  MdCloudSync,
  MdRestore,
  MdWarning,
} from 'react-icons/md'
import { omniColors } from '@/styles/omniTokens'
import type { ClinicianSession } from '@/lib/swasthyaValidation'
import type { EncryptedBackupEnvelope } from '@/lib/backupCrypto'
import {
  exportEncryptedBackupOffline,
  getSyncConflictsOffline,
  getSyncQueueOffline,
  resolveSyncConflictOffline,
  restoreEncryptedBackupOffline,
  runSyncEngineOffline,
  type SyncConflictItem,
  type SyncQueueItem,
} from '@/offline/swasthyaDb'

interface CloudBackupMeta {
  backupId: string
  createdAt: string
  schemaVersion: number
  envelopeSha256: string
  ipfsCid: string | null
}

export function SyncBackupPanel({
  session,
  isOnline,
  onBack,
  onDataChanged,
}: {
  session: ClinicianSession
  isOnline: boolean
  onBack: () => void
  onDataChanged: () => Promise<void>
}) {
  const toast = useToast()
  const [clinicId, setClinicId] = useState('PHC-GUNTUR-01')
  const [queue, setQueue] = useState<SyncQueueItem[]>([])
  const [conflicts, setConflicts] = useState<SyncConflictItem[]>([])
  const [syncState, setSyncState] = useState<
    'idle' | 'synchronizing' | 'synchronized' | 'failed'
  >('idle')
  const [passphrase, setPassphrase] = useState('')
  const [uploadToIpfs, setUploadToIpfs] = useState(false)
  const [ipfsState, setIpfsState] = useState<string>('IPFS optional (not requested)')
  const [cloudBackups, setCloudBackups] = useState<CloudBackupMeta[]>([])
  const [lastEnvelope, setLastEnvelope] =
    useState<EncryptedBackupEnvelope | null>(null)
  const [approveRestore, setApproveRestore] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const [q, c] = await Promise.all([
      getSyncQueueOffline(),
      getSyncConflictsOffline(),
    ])
    setQueue(q)
    setConflicts(c)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const handleSyncNow = async () => {
    if (!isOnline) {
      setSyncState('failed')
      setErrorMsg('Device is Offline. Local records remain queued safely.')
      return
    }
    setErrorMsg(null)
    setSyncState('synchronizing')
    const res = await runSyncEngineOffline({ session, clinicId })
    await refresh()
    await onDataChanged()
    if (res.failed > 0) {
      setSyncState('failed')
      setErrorMsg('Sync failed for one or more operations; retry queued with backoff.')
    } else {
      setSyncState('synchronized')
      toast({
        status: res.conflicts > 0 ? 'warning' : 'success',
        title: `Synced: ${res.acknowledged} ack, ${res.duplicates} dup, ${res.conflicts} conflict(s)`,
      })
    }
  }

  const handleCreateBackup = async () => {
    setErrorMsg(null)
    try {
      const envelope = await exportEncryptedBackupOffline({
        clinicId,
        passphrase,
        session,
      })
      setLastEnvelope(envelope)

      if (isOnline) {
        const resp = await fetch('/api/v1/ehr/backups', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-clinician-id': session.clinicianId,
            'x-clinician-role': session.role,
            'x-clinic-id': clinicId,
          },
          body: JSON.stringify({ envelope, uploadToIpfs }),
        })
        const data = await resp.json()
        if (resp.ok && data.ok) {
          setIpfsState(data.ipfs?.message || data.ipfs?.status || 'IPFS unavailable')
          await handleListBackups()
        }
      } else {
        setIpfsState('IPFS unavailable (offline) — encrypted backup ready locally')
      }

      toast({
        status: 'success',
        title: 'Encrypted AES-256-GCM backup created',
      })
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup creation failed.')
    }
  }

  const handleListBackups = async () => {
    if (!isOnline) return
    const resp = await fetch('/api/v1/ehr/backups', {
      headers: {
        'x-clinician-id': session.clinicianId,
        'x-clinician-role': session.role,
        'x-clinic-id': clinicId,
      },
    })
    const data = await resp.json()
    if (resp.ok && data.ok) {
      setCloudBackups(data.backups || [])
    }
  }

  const handleRestoreEnvelope = async (envelope: EncryptedBackupEnvelope) => {
    setErrorMsg(null)
    try {
      const res = await restoreEncryptedBackupOffline({
        envelope,
        passphrase,
        approveRestore,
        session,
      })
      await refresh()
      await onDataChanged()
      toast({
        status: 'success',
        title: `Restored ${res.restoredPatients} patient(s), ${res.restoredVisits} visit(s)`,
      })
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? `Backup verification failed: ${err.message}`
          : 'Backup verification failed.',
      )
    }
  }

  const pendingOps = queue.filter(
    (q) => q.syncStatus === 'pending' || q.syncStatus === 'failed',
  ).length
  const pendingConflicts = conflicts.filter(
    (c) => c.status === 'pending_review',
  ).length

  return (
    <Box
      bg={omniColors.surfaceLight}
      color={omniColors.textOnLight}
      p={6}
      borderRadius="16px"
    >
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={2}>
        <HStack>
          <MdCloudSync size="24px" color={omniColors.accentBlue} />
          <Heading size="md">Cloud Sync, Conflicts & Encrypted Backup</Heading>
        </HStack>
        <Button size="sm" leftIcon={<MdArrowBack />} onClick={onBack}>
          Back
        </Button>
      </Flex>

      {/* Status Pills */}
      <HStack spacing={2} flexWrap="wrap" mb={4}>
        <Badge colorScheme={isOnline ? 'teal' : 'orange'}>
          {isOnline ? 'Online' : 'Offline'}
        </Badge>
        <Badge colorScheme={pendingOps > 0 ? 'orange' : 'teal'}>
          Pending sync: {pendingOps}
        </Badge>
        <Badge colorScheme="blue">State: {syncState}</Badge>
        {pendingConflicts > 0 && (
          <Badge colorScheme="red">
            Conflict requires review: {pendingConflicts}
          </Badge>
        )}
        <Badge colorScheme={lastEnvelope ? 'teal' : 'gray'}>
          {lastEnvelope ? 'Backup available' : 'No local backup in memory'}
        </Badge>
        <Badge colorScheme="purple">{ipfsState}</Badge>
      </HStack>

      {errorMsg && (
        <Alert status="error" borderRadius="10px" mb={4}>
          <AlertIcon />
          {errorMsg}
        </Alert>
      )}

      {/* Sync Controls */}
      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1" mb={5}>
        <Flex justify="space-between" align="flex-end" flexWrap="wrap" gap={3}>
          <FormControl maxW="280px">
            <FormLabel fontSize="xs">Clinic Boundary ID</FormLabel>
            <Input
              size="sm"
              value={clinicId}
              onChange={(e) => setClinicId(e.target.value)}
            />
          </FormControl>
          <Button
            size="sm"
            bg={omniColors.accentBlue}
            color="white"
            isLoading={syncState === 'synchronizing'}
            onClick={handleSyncNow}
          >
            Sync Now
          </Button>
        </Flex>
        <Text fontSize="xs" color={omniColors.textMutedLight} mt={3}>
          Queue operations: {queue.length} total ({pendingOps} pending/failed).
          All offline records remain safe locally regardless of network state.
        </Text>
      </Box>

      {/* Conflict Review */}
      {pendingConflicts > 0 && (
        <Box
          p={4}
          bg="white"
          borderRadius="12px"
          border={`2px solid ${omniColors.statusDanger}`}
          mb={5}
        >
          <HStack mb={3}>
            <MdWarning color={omniColors.statusDanger} />
            <Heading size="xs">Conflicts Requiring Human Review</Heading>
          </HStack>
          <VStack align="stretch" spacing={3}>
            {conflicts
              .filter((c) => c.status === 'pending_review')
              .map((c) => (
                <Box key={c.id} p={3} bg={omniColors.surfaceLightMuted} borderRadius="8px">
                  <Text fontSize="xs" fontWeight="700">
                    {c.patientCode} ({c.recordType}) — {c.reason}
                  </Text>
                  <HStack mt={2}>
                    <Button
                      size="xs"
                      colorScheme="teal"
                      onClick={async () => {
                        await resolveSyncConflictOffline(c.id, 'resolved_keep_local')
                        await refresh()
                      }}
                    >
                      Keep Local Version
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={async () => {
                        await resolveSyncConflictOffline(
                          c.id,
                          'resolved_accept_remote',
                        )
                        await refresh()
                        await onDataChanged()
                      }}
                    >
                      Accept Server Version
                    </Button>
                  </HStack>
                </Box>
              ))}
          </VStack>
        </Box>
      )}

      {/* Encrypted Backup & Restore */}
      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1">
        <HStack mb={3}>
          <MdBackup color={omniColors.accentTeal} />
          <Heading size="xs">
            End-to-End Encrypted Backup & Restore (AES-256-GCM)
          </Heading>
        </HStack>
        <Text fontSize="xs" color={omniColors.textMutedLight} mb={3}>
          Backups are encrypted client-side before upload. If you lose your
          passphrase, encrypted backups cannot be recovered by the server.
        </Text>

        <SimpleGrid columns={[1, 2]} spacing={3} mb={3}>
          <FormControl>
            <FormLabel fontSize="xs">
              Backup Passphrase (min 12 characters)
            </FormLabel>
            <Input
              size="sm"
              type="password"
              placeholder="Enter strong passphrase..."
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
          </FormControl>
          <Flex align="flex-end">
            <Checkbox
              size="sm"
              isChecked={uploadToIpfs}
              onChange={(e) => setUploadToIpfs(e.target.checked)}
              colorScheme="teal"
            >
              Also pin encrypted blob to optional IPFS (when configured)
            </Checkbox>
          </Flex>
        </SimpleGrid>

        <HStack spacing={2} flexWrap="wrap">
          <Button
            size="sm"
            bg={omniColors.accentTeal}
            color="white"
            onClick={handleCreateBackup}
          >
            Create Encrypted Backup
          </Button>
          <Button size="sm" variant="outline" onClick={handleListBackups}>
            Refresh Cloud Backups
          </Button>
        </HStack>

        <Divider my={4} />

        <Checkbox
          size="sm"
          isChecked={approveRestore}
          onChange={(e) => setApproveRestore(e.target.checked)}
          colorScheme="teal"
          mb={3}
        >
          I explicitly approve restoring verified records (duplicates skipped,
          newer local versions preserved)
        </Checkbox>

        {lastEnvelope && (
          <Button
            size="xs"
            leftIcon={<MdRestore />}
            colorScheme="blue"
            mb={3}
            onClick={() => handleRestoreEnvelope(lastEnvelope)}
          >
            Restore Latest Local Backup ({lastEnvelope.createdAt.slice(0, 16)})
          </Button>
        )}

        {cloudBackups.length > 0 && (
          <VStack align="stretch" spacing={2} mt={2}>
            {cloudBackups.map((b) => (
              <Flex
                key={b.backupId}
                p={2.5}
                bg={omniColors.surfaceLightMuted}
                borderRadius="8px"
                justify="space-between"
                align="center"
              >
                <Text fontSize="xs">
                  {b.createdAt} • SHA: {b.envelopeSha256.slice(0, 10)}...
                  {b.ipfsCid ? ` • IPFS: ${b.ipfsCid.slice(0, 10)}...` : ''}
                </Text>
                <Button
                  size="xs"
                  onClick={async () => {
                    const resp = await fetch(
                      `/api/v1/ehr/backups?id=${encodeURIComponent(b.backupId)}`,
                      {
                        headers: {
                          'x-clinician-id': session.clinicianId,
                          'x-clinician-role': session.role,
                          'x-clinic-id': clinicId,
                        },
                      },
                    )
                    const data = await resp.json()
                    if (resp.ok && data.envelope) {
                      await handleRestoreEnvelope(data.envelope)
                    }
                  }}
                >
                  Restore
                </Button>
              </Flex>
            ))}
          </VStack>
        )}
      </Box>
    </Box>
  )
}
