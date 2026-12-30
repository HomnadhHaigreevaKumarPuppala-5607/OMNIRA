import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Divider,
  Flex,
  Heading,
  HStack,
  Link,
  SimpleGrid,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdArrowBack,
  MdAccountTree,
  MdLink,
  MdOpenInNew,
  MdVerifiedUser,
} from 'react-icons/md'
import { omniColors } from '@/styles/omniTokens'
import type { ClinicianSession } from '@/lib/swasthyaValidation'
import {
  buildLocalMerkleBatchOffline,
  getMerkleBatchesOffline,
  getRecordVersionsOffline,
  updateMerkleBatchAnchorOffline,
  verifyRecordVersionOffline,
  type MerkleBatchRecord,
  type RecordVerificationResult,
  type RecordVersionEntry,
} from '@/offline/swasthyaDb'

const STATUS_BADGE: Record<
  RecordVersionEntry['integrityStatus'],
  { color: string; label: string }
> = {
  verified: { color: 'teal', label: 'Verified (Local Merkle)' },
  verification_failed: { color: 'red', label: 'Verification Failed' },
  modified_detected: { color: 'red', label: 'Modified Record Detected' },
  proof_unavailable: { color: 'orange', label: 'Proof Unavailable' },
}

export function IntegrityDashboardPanel({
  session,
  isOnline,
  onBack,
}: {
  session: ClinicianSession
  isOnline: boolean
  onBack: () => void
}) {
  const toast = useToast()
  const [versions, setVersions] = useState<RecordVersionEntry[]>([])
  const [batches, setBatches] = useState<MerkleBatchRecord[]>([])
  const [selectedProof, setSelectedProof] =
    useState<RecordVerificationResult | null>(null)
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null)
  const [anchorError, setAnchorError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const [v, b] = await Promise.all([
      getRecordVersionsOffline(),
      getMerkleBatchesOffline(),
    ])
    setVersions(v)
    setBatches(b)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const handleBuildBatch = async () => {
    setBusy(true)
    setAnchorError(null)
    try {
      const batch = await buildLocalMerkleBatchOffline()
      if (!batch) {
        toast({ status: 'info', title: 'No record versions to batch yet.' })
      } else {
        toast({
          status: 'success',
          title: `Built local Merkle root (${batch.leafCount} leaves)`,
        })
      }
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const handleAnchorBatch = async (batch: MerkleBatchRecord) => {
    if (!isOnline) {
      setAnchorError('Network unavailable: offline EHR records remain safe locally.')
      return
    }
    setBusy(true)
    setAnchorError(null)
    try {
      const resp = await fetch('/api/v1/ehr/anchor', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-clinician-id': session.clinicianId,
          'x-clinician-role': session.role,
        },
        body: JSON.stringify({
          merkleRoot: batch.rootHash,
          batchId: batch.id,
          schemaVersion: '1',
          hashAlgorithm: 'SHA-256-RFC6962',
          recordCount: batch.leafCount,
          nonSensitiveMeta: 'SwasthyaPocket EHR batch',
        }),
      })
      const data = await resp.json()
      if (!resp.ok || !data.ok) {
        throw new Error(data.error?.message || 'Anchoring request failed.')
      }
      await updateMerkleBatchAnchorOffline({
        batchId: batch.id,
        anchoringStatus: 'anchored',
        txHash: data.txHash,
        blockNumber: data.blockNumber,
        explorerUrl: data.explorerUrl,
      })
      toast({
        status: 'success',
        title: `Confirmed on Polygon Amoy (block #${data.blockNumber})`,
      })
      await refresh()
    } catch (err: unknown) {
      setAnchorError(err instanceof Error ? err.message : 'Anchoring failed.')
    } finally {
      setBusy(false)
    }
  }

  const handleVerifyOnChain = async (batch: MerkleBatchRecord) => {
    if (!isOnline) {
      setOnChainStatus('Network unavailable')
      return
    }
    setAnchorError(null)
    try {
      const resp = await fetch(
        `/api/v1/ehr/verify-anchor?root=${encodeURIComponent(batch.rootHash)}`,
      )
      const data = await resp.json()
      if (!resp.ok || !data.ok) {
        throw new Error(data.error?.message || 'Verification failed.')
      }
      if (!data.configured) {
        setOnChainStatus('Polygon Amoy RPC/Contract not configured on server')
      } else if (data.anchored) {
        setOnChainStatus(
          `Blockchain root confirmed (batch ${data.batchId}, submittedBy ${data.submittedBy})`,
        )
      } else {
        setOnChainStatus('Not yet anchored on Polygon Amoy')
      }
    } catch (err: unknown) {
      setOnChainStatus(
        err instanceof Error ? err.message : 'Blockchain verification failed',
      )
    }
  }

  const handleVerifyOne = async (id: string) => {
    const res = await verifyRecordVersionOffline(id)
    setSelectedProof(res)
    await refresh()
  }

  const verifiedCount = versions.filter(
    (v) => v.integrityStatus === 'verified',
  ).length
  const tamperedCount = versions.filter(
    (v) =>
      v.integrityStatus === 'modified_detected' ||
      v.integrityStatus === 'verification_failed',
  ).length
  const anchoredCount = versions.filter(
    (v) => v.anchoringStatus === 'anchored',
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
          <MdVerifiedUser size="24px" color={omniColors.accentTeal} />
          <Heading size="md">
            Record Integrity, Merkle & Polygon Amoy Verification
          </Heading>
        </HStack>
        <Button size="sm" leftIcon={<MdArrowBack />} onClick={onBack}>
          Back
        </Button>
      </Flex>

      <Alert status="info" borderRadius="10px" mb={4}>
        <AlertIcon as={MdLink} />
        <Box fontSize="xs">
          <strong>Privacy Guarantee:</strong> Only cryptographic SHA-256 Merkle
          roots and non-sensitive batch IDs are anchored to Polygon Amoy
          (Chain ID 80002). Patient names, diagnoses, and prescriptions never
          leave your device.
        </Box>
      </Alert>

      {anchorError && (
        <Alert status="error" borderRadius="10px" mb={4}>
          <AlertIcon />
          {anchorError}
        </Alert>
      )}

      {onChainStatus && (
        <Alert status="info" borderRadius="10px" mb={4}>
          <AlertIcon />
          <Text fontSize="xs">
            <strong>Polygon Amoy Verification:</strong> {onChainStatus}
          </Text>
        </Alert>
      )}

      <SimpleGrid columns={[2, 4]} spacing={3} mb={5}>
        <Box p={3} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
          <Text fontSize="xs" color={omniColors.textMutedLight}>
            Total Versions
          </Text>
          <Text fontSize="xl" fontWeight="800">
            {versions.length}
          </Text>
        </Box>
        <Box p={3} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
          <Text fontSize="xs" color={omniColors.textMutedLight}>
            Locally Verified
          </Text>
          <Text fontSize="xl" fontWeight="800" color={omniColors.accentTeal}>
            {verifiedCount}
          </Text>
        </Box>
        <Box p={3} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
          <Text fontSize="xs" color={omniColors.textMutedLight}>
            Tamper / Failed
          </Text>
          <Text fontSize="xl" fontWeight="800" color={omniColors.statusDanger}>
            {tamperedCount}
          </Text>
        </Box>
        <Box p={3} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
          <Text fontSize="xs" color={omniColors.textMutedLight}>
            Anchored (Amoy)
          </Text>
          <Text fontSize="xl" fontWeight="800" color={omniColors.accentBlue}>
            {anchoredCount}
          </Text>
        </Box>
      </SimpleGrid>

      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1" mb={5}>
        <Flex justify="space-between" align="center" flexWrap="wrap" gap={2}>
          <HStack>
            <MdAccountTree color={omniColors.accentBlue} size="20px" />
            <Heading size="xs">Merkle Batches ({batches.length})</Heading>
          </HStack>
          <Button
            size="sm"
            bg={omniColors.accentBlue}
            color="white"
            isLoading={busy}
            onClick={handleBuildBatch}
          >
            Build Local Merkle Batch
          </Button>
        </Flex>
        {batches[0] && (
          <Box mt={3} p={3} bg={omniColors.surfaceLightMuted} borderRadius="8px">
            <Flex justify="space-between" align="center" flexWrap="wrap" gap={2}>
              <Text fontSize="xs" fontWeight="700">
                Latest Root ({batches[0].leafCount} leaves) •{' '}
                <Badge
                  colorScheme={
                    batches[0].anchoringStatus === 'anchored' ? 'teal' : 'purple'
                  }
                >
                  {batches[0].anchoringStatus === 'anchored'
                    ? 'Blockchain root confirmed'
                    : 'Not yet anchored'}
                </Badge>
              </Text>
              <HStack>
                {batches[0].anchoringStatus !== 'anchored' && (
                  <Button
                    size="xs"
                    bg={omniColors.accentTeal}
                    color="white"
                    isLoading={busy}
                    onClick={() => handleAnchorBatch(batches[0])}
                  >
                    Anchor to Polygon Amoy
                  </Button>
                )}
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => handleVerifyOnChain(batches[0])}
                >
                  Verify on Polygon Amoy
                </Button>
              </HStack>
            </Flex>
            <Text fontSize="xs" fontFamily="monospace" wordBreak="break-all" mt={1}>
              {batches[0].rootHash}
            </Text>
            {batches[0].txHash && batches[0].explorerUrl && (
              <Link
                href={batches[0].explorerUrl}
                isExternal
                fontSize="xs"
                color={omniColors.accentBlue}
                display="inline-flex"
                alignItems="center"
                gap={1}
                mt={1}
              >
                Tx: {batches[0].txHash.slice(0, 18)}... (Block #
                {batches[0].blockNumber}) <MdOpenInNew />
              </Link>
            )}
          </Box>
        )}
      </Box>

      {selectedProof && (
        <Box
          p={4}
          bg="white"
          borderRadius="12px"
          border={`2px solid ${
            selectedProof.status === 'verified'
              ? omniColors.accentTeal
              : omniColors.statusDanger
          }`}
          mb={5}
        >
          <Heading size="xs" mb={2}>
            Inclusion Proof Verification Result
          </Heading>
          <Text fontSize="xs">
            <strong>Status:</strong> {STATUS_BADGE[selectedProof.status].label}
          </Text>
          <Text fontSize="xs" fontFamily="monospace" wordBreak="break-all" mt={1}>
            Stored SHA-256: {selectedProof.storedHash}
          </Text>
          <Text fontSize="xs" fontFamily="monospace" wordBreak="break-all">
            Recomputed:    {selectedProof.recomputedHash}
          </Text>
          {selectedProof.merkleRoot && (
            <Text fontSize="xs" fontFamily="monospace" wordBreak="break-all">
              Merkle Root:   {selectedProof.merkleRoot}
            </Text>
          )}
        </Box>
      )}

      <Heading size="xs" mb={3}>
        Record Version History (Non-PHI Integrity Metadata)
      </Heading>
      {versions.length === 0 ? (
        <Text fontSize="sm" color={omniColors.textMutedLight}>
          No record versions hashed yet.
        </Text>
      ) : (
        <VStack align="stretch" spacing={3}>
          {versions.map((v) => {
            const badge = STATUS_BADGE[v.integrityStatus]
            return (
              <Box
                key={v.id}
                p={3.5}
                bg="white"
                borderRadius="10px"
                border="1px solid #CBD5E1"
              >
                <Flex justify="space-between" align="center" flexWrap="wrap" gap={2}>
                  <HStack spacing={2} flexWrap="wrap">
                    <Text fontSize="xs" fontWeight="700">
                      {v.patientCode} • {v.recordId.slice(0, 8)}... • v{v.version}
                    </Text>
                    <Badge colorScheme={badge.color} fontSize="2xs">
                      {badge.label}
                    </Badge>
                    <Badge
                      colorScheme={v.anchoringStatus === 'anchored' ? 'teal' : 'gray'}
                      fontSize="2xs"
                    >
                      {v.anchoringStatus === 'anchored'
                        ? 'Blockchain confirmed'
                        : 'Not yet anchored'}
                    </Badge>
                  </HStack>
                  <Button
                    size="xs"
                    colorScheme="teal"
                    variant="outline"
                    onClick={() => handleVerifyOne(v.id)}
                  >
                    Verify Proof
                  </Button>
                </Flex>
                <Divider my={2} />
                <Text fontSize="xs" fontFamily="monospace" wordBreak="break-all">
                  SHA-256: {v.recordHash}
                </Text>
              </Box>
            )
          })}
        </VStack>
      )}
    </Box>
  )
}
