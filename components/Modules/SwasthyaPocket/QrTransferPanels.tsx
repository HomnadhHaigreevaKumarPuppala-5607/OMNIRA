import React, { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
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
  Image,
  Input,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdArrowBack,
  MdCameraAlt,
  MdCheckCircle,
  MdHistory,
  MdQrCode2,
  MdSecurity,
} from 'react-icons/md'
import { omniColors } from '@/styles/omniTokens'
import type { ClinicianSession, PatientRecord } from '@/lib/swasthyaValidation'
import {
  createEncryptedQrBundle,
  decryptQrFrames,
  generateTransferSecret,
  parseQrFrame,
  type EncryptedQrBundle,
  type TransferPackagePayload,
} from '@/lib/qrTransferCrypto'
import {
  commitTransferImportOffline,
  getTransferAuditLogsOffline,
  previewTransferImportOffline,
  recordSentTransferAuditOffline,
  type StoredVisitRecord,
  type TransferAuditLog,
  type TransferImportPreview,
} from '@/offline/swasthyaDb'

export function ShareRecordPanel({
  patient,
  visits,
  session,
  onBack,
}: {
  patient: PatientRecord
  visits: StoredVisitRecord[]
  session: ClinicianSession
  onBack: () => void
}) {
  const toast = useToast()
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    visits.slice(0, 3).map((v) => v.id),
  )
  const [includeHistory, setIncludeHistory] = useState(true)
  const [includeEmergency, setIncludeEmergency] = useState(
    patient.emergencyContactConsent,
  )
  const [sourceClinic, setSourceClinic] = useState('SwasthyaPocket PHC')
  const [consentChecked, setConsentChecked] = useState(false)
  const [consentNote, setConsentNote] = useState('')
  const [secret, setSecret] = useState(() => generateTransferSecret())
  const [bundle, setBundle] = useState<EncryptedQrBundle | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [activePart, setActivePart] = useState(0)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    async function renderQr() {
      if (!bundle || !bundle.frames[activePart]) {
        setQrDataUrl('')
        return
      }
      const url = await QRCode.toDataURL(bundle.frames[activePart], {
        width: 300,
        margin: 2,
        errorCorrectionLevel: 'L',
      })
      if (active) setQrDataUrl(url)
    }
    renderQr()
    return () => {
      active = false
    }
  }, [bundle, activePart])

  const toggleVisit = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleGenerate = async () => {
    setErrorMsg(null)
    setBusy(true)
    try {
      const chosenVisits = visits.filter((v) => selectedIds.includes(v.id))
      const created = await createEncryptedQrBundle({
        patient,
        selectedVisits: chosenVisits,
        senderClinician: {
          clinicianId: session.clinicianId,
          clinicianName: session.clinicianName,
          role: session.role,
        },
        sourceDeviceClinic: sourceClinic,
        consentRecorded: consentChecked,
        consentNote:
          consentNote || 'Explicit patient consent confirmed for offline QR transfer',
        secret,
        ttlMinutes: 15,
        includeMedicalHistory: includeHistory,
        includeEmergencyContact: includeEmergency,
      })
      await recordSentTransferAuditOffline({
        transferId: created.transferId,
        senderClinicianId: session.clinicianId,
        patientCode: patient.patientCode,
        selectedVisitIds: chosenVisits.map((v) => v.id),
        transferCreatedAt: new Date().toISOString(),
        consentStatus: true,
      })
      setBundle(created)
      setActivePart(0)
      toast({
        status: 'success',
        title: `Encrypted QR generated (${created.partCount} part${created.partCount > 1 ? 's' : ''})`,
        position: 'top',
      })
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate QR.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box
      bg={omniColors.surfaceLight}
      color={omniColors.textOnLight}
      p={6}
      borderRadius="16px"
    >
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={2}>
        <HStack>
          <MdQrCode2 size="24px" color={omniColors.accentTeal} />
          <Heading size="md">Share Record via Offline Encrypted QR</Heading>
        </HStack>
        <Button size="sm" leftIcon={<MdArrowBack />} onClick={onBack}>
          Back to Profile
        </Button>
      </Flex>

      <Text fontSize="xs" color={omniColors.textMutedLight} mb={4}>
        Patient: <strong>{patient.fullName}</strong> ({patient.patientCode}).
        AES-256-GCM encrypted with PBKDF2-SHA256. The one-time secret is never
        embedded inside the QR code.
      </Text>

      {errorMsg && (
        <Alert status="error" borderRadius="10px" mb={4}>
          <AlertIcon />
          {errorMsg}
        </Alert>
      )}

      {!bundle ? (
        <VStack align="stretch" spacing={4}>
          <FormControl>
            <FormLabel fontSize="sm">Source Clinic / Device Label</FormLabel>
            <Input
              bg="white"
              value={sourceClinic}
              onChange={(e) => setSourceClinic(e.target.value)}
            />
          </FormControl>

          <Box p={4} bg={omniColors.surfaceLightMuted} borderRadius="12px">
            <Text fontWeight="700" fontSize="sm" mb={2}>
              1. Select Information to Share (Data Minimization)
            </Text>
            <VStack align="start" spacing={2}>
              <Checkbox
                isChecked={includeHistory}
                onChange={(e) => setIncludeHistory(e.target.checked)}
                colorScheme="teal"
              >
                <Text fontSize="sm">Include Medical History</Text>
              </Checkbox>
              <Checkbox
                isChecked={includeEmergency}
                onChange={(e) => setIncludeEmergency(e.target.checked)}
                colorScheme="teal"
              >
                <Text fontSize="sm">Include Emergency Contact (if consented)</Text>
              </Checkbox>
            </VStack>

            <Divider my={3} />
            <Text fontWeight="700" fontSize="xs" mb={2}>
              Select Visit Records ({selectedIds.length}/{visits.length})
            </Text>
            <VStack align="stretch" spacing={2}>
              {visits.map((v) => (
                <Checkbox
                  key={v.id}
                  isChecked={selectedIds.includes(v.id)}
                  onChange={() => toggleVisit(v.id)}
                  colorScheme="teal"
                >
                  <Text fontSize="xs">
                    {v.visitDateTime.replace('T', ' ')} — {v.clinicianDiagnosis}
                  </Text>
                </Checkbox>
              ))}
            </VStack>
          </Box>

          <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1">
            <Text fontWeight="700" fontSize="sm" mb={2}>
              2. Patient Consent Confirmation
            </Text>
            <Checkbox
              isChecked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              colorScheme="teal"
            >
              <Text fontSize="sm">
                Patient explicitly consents to transferring selected records to
                the receiving clinician.
              </Text>
            </Checkbox>
            <Input
              mt={3}
              size="sm"
              placeholder="Optional consent note..."
              value={consentNote}
              onChange={(e) => setConsentNote(e.target.value)}
            />
          </Box>

          <Button
            bg={omniColors.accentTeal}
            color="white"
            _hover={{ bg: omniColors.accentTealBright }}
            isLoading={busy}
            onClick={handleGenerate}
          >
            Generate Encrypted QR Package
          </Button>
        </VStack>
      ) : (
        <VStack spacing={4} align="center">
          <Alert status="warning" borderRadius="12px">
            <AlertIcon />
            <Box>
              <Text fontSize="xs" fontWeight="700">
                Share this One-Time Transfer Secret verbally or separately (NOT
                inside QR):
              </Text>
              <Text fontSize="xl" fontWeight="800" letterSpacing="2px">
                {secret}
              </Text>
            </Box>
          </Alert>

          <HStack spacing={2} flexWrap="wrap" justify="center">
            <Badge colorScheme="teal">
              Part {activePart + 1} of {bundle.partCount}
            </Badge>
            <Badge colorScheme="blue">{bundle.totalBytes} bytes</Badge>
            <Badge colorScheme="purple">Expires in 15m</Badge>
          </HStack>

          {qrDataUrl && (
            <Box p={3} bg="white" borderRadius="12px" border="1px solid #CBD5E1">
              <Image src={qrDataUrl} alt="Encrypted Patient QR" w="280px" h="280px" />
            </Box>
          )}

          {bundle.partCount > 1 && (
            <HStack>
              <Button
                size="sm"
                isDisabled={activePart === 0}
                onClick={() => setActivePart((p) => p - 1)}
              >
                Previous Part
              </Button>
              <Button
                size="sm"
                isDisabled={activePart === bundle.partCount - 1}
                onClick={() => setActivePart((p) => p + 1)}
              >
                Next Part
              </Button>
            </HStack>
          )}

          <FormControl maxW="520px">
            <FormLabel fontSize="xs">
              Raw QR Frame (Part {activePart + 1}/{bundle.partCount}) — for
              manual fallback testing
            </FormLabel>
            <Textarea
              size="xs"
              readOnly
              bg="white"
              value={bundle.frames[activePart]}
            />
          </FormControl>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setBundle(null)
              setSecret(generateTransferSecret())
            }}
          >
            Create Another Transfer
          </Button>
        </VStack>
      )}
    </Box>
  )
}

export function ScanRecordPanel({
  session,
  onBack,
  onImported,
}: {
  session: ClinicianSession
  onBack: () => void
  onImported: (patientId: string) => void
}) {
  const toast = useToast()
  const scannerRef = useRef<any>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [frames, setFrames] = useState<string[]>([])
  const [manualInput, setManualInput] = useState('')
  const [secretInput, setSecretInput] = useState('')
  const [expectedParts, setExpectedParts] = useState<number | null>(null)
  const [payload, setPayload] = useState<TransferPackagePayload | null>(null)
  const [preview, setPreview] = useState<TransferImportPreview | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const addFrameText = (raw: string) => {
    setErrorMsg(null)
    try {
      const parsed = parseQrFrame(raw)
      setExpectedParts(parsed.totalParts)
      setFrames((prev) => {
        if (prev.includes(raw.trim())) return prev
        return [...prev, raw.trim()]
      })
      toast({
        status: 'info',
        title: `Captured QR part ${parsed.partIndex}/${parsed.totalParts}`,
        duration: 2000,
      })
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid QR frame.')
    }
  }

  const startCamera = async () => {
    setErrorMsg(null)
    try {
      const { Html5Qrcode } = await import('html5-qrcode')
      const scanner = new Html5Qrcode('omni-qr-reader')
      scannerRef.current = scanner
      setCameraActive(true)
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: 240 },
        (decodedText: string) => {
          addFrameText(decodedText)
        },
        () => {},
      )
    } catch (err: unknown) {
      setCameraActive(false)
      setErrorMsg(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Use manual QR frame paste below.`
          : 'Camera permission denied or unavailable. Use manual fallback below.',
      )
    }
  }

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop()
      } catch {
        // ignore stop errors
      }
      scannerRef.current = null
    }
    setCameraActive(false)
  }

  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {})
      }
    }
  }, [])

  const handleDecrypt = async () => {
    setErrorMsg(null)
    try {
      const dec = await decryptQrFrames(frames, secretInput)
      const prev = await previewTransferImportOffline(dec, session)
      if (prev.isReplay) {
        throw new Error(
          'Replay blocked: this transfer ID has already been imported or rejected.',
        )
      }
      setPayload(dec)
      setPreview(prev)
      await stopCamera()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.')
    }
  }

  const handleDecision = async (approve: boolean) => {
    if (!payload) return
    setErrorMsg(null)
    try {
      const res = await commitTransferImportOffline(payload, approve, session)
      if (res.outcome === 'rejected_by_clinician') {
        toast({ status: 'info', title: 'Transfer rejected and audited.' })
        onBack()
        return
      }
      toast({
        status: 'success',
        title: `Imported ${res.importedVisitCount} visit(s) (skipped ${res.skippedDuplicateCount} duplicate)`,
      })
      if (res.patientId) {
        onImported(res.patientId)
      } else {
        onBack()
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed.')
    }
  }

  return (
    <Box
      bg={omniColors.surfaceLight}
      color={omniColors.textOnLight}
      p={6}
      borderRadius="16px"
    >
      <Flex justify="space-between" align="center" mb={4} flexWrap="wrap" gap={2}>
        <HStack>
          <MdSecurity size="24px" color={omniColors.accentBlue} />
          <Heading size="md">Scan & Verify Patient QR</Heading>
        </HStack>
        <Button size="sm" leftIcon={<MdArrowBack />} onClick={onBack}>
          Back
        </Button>
      </Flex>

      {errorMsg && (
        <Alert status="error" borderRadius="10px" mb={4}>
          <AlertIcon />
          {errorMsg}
        </Alert>
      )}

      {!payload ? (
        <VStack align="stretch" spacing={4}>
          <HStack>
            {!cameraActive ? (
              <Button
                size="sm"
                leftIcon={<MdCameraAlt />}
                bg={omniColors.accentBlue}
                color="white"
                onClick={startCamera}
              >
                Start Camera Scan
              </Button>
            ) : (
              <Button size="sm" colorScheme="red" onClick={stopCamera}>
                Stop Camera
              </Button>
            )}
            <Badge colorScheme="teal">
              Collected parts: {frames.length}
              {expectedParts ? ` / ${expectedParts}` : ''}
            </Badge>
          </HStack>

          <Box id="omni-qr-reader" maxW="340px" />

          <FormControl>
            <FormLabel fontSize="xs">
              Manual Fallback: Paste QR Frame Text
            </FormLabel>
            <HStack>
              <Input
                size="sm"
                bg="white"
                placeholder="ZAOMNI2|..."
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
              />
              <Button
                size="sm"
                onClick={() => {
                  if (manualInput.trim()) {
                    addFrameText(manualInput)
                    setManualInput('')
                  }
                }}
              >
                Add Part
              </Button>
            </HStack>
          </FormControl>

          <FormControl isRequired>
            <FormLabel fontSize="sm">
              Enter One-Time Transfer Secret (from sending clinician)
            </FormLabel>
            <Input
              bg="white"
              placeholder="XXXX-XXXX-XXXX"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
            />
          </FormControl>

          <Button
            bg={omniColors.accentTeal}
            color="white"
            isDisabled={frames.length === 0 || !secretInput.trim()}
            onClick={handleDecrypt}
          >
            Decrypt & Verify Package
          </Button>
        </VStack>
      ) : (
        <VStack align="stretch" spacing={4}>
          <Alert status="success" borderRadius="10px">
            <AlertIcon as={MdCheckCircle} />
            <Box fontSize="xs">
              <strong>Verified Package</strong> • Transfer ID:{' '}
              {payload.transferId.slice(0, 8)}... • Source:{' '}
              {payload.sourceDeviceClinic} • Sent by:{' '}
              {payload.senderClinician.clinicianName} ({payload.senderClinician.role})
            </Box>
          </Alert>

          <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1">
            <Heading size="sm" mb={2}>
              Patient Record Preview
            </Heading>
            <Text fontSize="sm">
              <strong>{payload.patient.fullName}</strong> ({payload.patient.patientCode}) •{' '}
              {payload.patient.ageYears}y • {payload.patient.sex}
            </Text>
            <Text fontSize="xs" color={omniColors.textMutedLight} mt={1}>
              Allergies: {payload.patient.allergies.join(', ') || payload.patient.allergiesStatus}
            </Text>
            {payload.patient.medicalHistory && (
              <Text fontSize="xs" mt={1}>
                History: {payload.patient.medicalHistory}
              </Text>
            )}
          </Box>

          {preview?.matchedExistingPatient && (
            <Alert status="warning" borderRadius="10px">
              <AlertIcon />
              <Box fontSize="xs">
                <Text fontWeight="700">
                  Existing Local Patient Matched (Will NOT overwrite local
                  demographics):
                </Text>
                {preview.demographicDifferences.map((d, idx) => (
                  <Text key={idx}>• {d}</Text>
                ))}
                <Text>
                  • New visits to import: {preview.newVisits.length} | Duplicate
                  visits skipped: {preview.duplicateVisitIds.length}
                </Text>
              </Box>
            </Alert>
          )}

          <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1">
            <Heading size="xs" mb={2}>
              Selected Visits ({payload.visits.length}) — Original Clinician Authorship Preserved
            </Heading>
            <VStack align="stretch" spacing={2}>
              {payload.visits.map((v) => (
                <Box key={v.id} p={2.5} bg={omniColors.surfaceLightMuted} borderRadius="8px">
                  <Text fontSize="xs" fontWeight="700">
                    {v.visitDateTime.replace('T', ' ')} — {v.clinicianDiagnosis}
                  </Text>
                  <Text fontSize="xs">
                    Obs: {v.clinicalObservations} | Author: {v.clinicianName} ({v.clinicianRole})
                  </Text>
                </Box>
              ))}
            </VStack>
          </Box>

          <HStack spacing={3}>
            <Button
              bg={omniColors.accentTeal}
              color="white"
              onClick={() => handleDecision(true)}
            >
              Approve & Import Locally
            </Button>
            <Button
              colorScheme="red"
              variant="outline"
              onClick={() => handleDecision(false)}
            >
              Reject Transfer
            </Button>
          </HStack>
        </VStack>
      )}
    </Box>
  )
}

export function TransferHistoryPanel({ onBack }: { onBack: () => void }) {
  const [logs, setLogs] = useState<TransferAuditLog[]>([])

  useEffect(() => {
    getTransferAuditLogsOffline().then(setLogs)
  }, [])

  return (
    <Box
      bg={omniColors.surfaceLight}
      color={omniColors.textOnLight}
      p={6}
      borderRadius="16px"
    >
      <Flex justify="space-between" align="center" mb={4}>
        <HStack>
          <MdHistory size="22px" color={omniColors.accentTeal} />
          <Heading size="md">Offline Transfer Audit History</Heading>
        </HStack>
        <Button size="sm" leftIcon={<MdArrowBack />} onClick={onBack}>
          Back
        </Button>
      </Flex>

      {logs.length === 0 ? (
        <Text fontSize="sm" color={omniColors.textMutedLight}>
          No QR transfers recorded yet.
        </Text>
      ) : (
        <VStack align="stretch" spacing={3}>
          {logs.map((log) => (
            <Box
              key={log.id}
              p={3.5}
              bg="white"
              borderRadius="10px"
              border="1px solid #CBD5E1"
            >
              <Flex justify="space-between" flexWrap="wrap" gap={2}>
                <Text fontSize="xs" fontWeight="700">
                  {log.direction.toUpperCase()} • {log.patientRef} •{' '}
                  {log.selectedVisitIds.length} visit(s)
                </Text>
                <Badge
                  colorScheme={
                    log.outcome === 'imported' || log.outcome === 'exported'
                      ? 'teal'
                      : 'red'
                  }
                >
                  {log.outcome}
                </Badge>
              </Flex>
              <Text fontSize="xs" color={omniColors.textMutedLight} mt={1}>
                Transfer ID: {log.transferId.slice(0, 12)}... • Sender:{' '}
                {log.senderClinicianId}
                {log.receiverClinicianId
                  ? ` • Receiver: ${log.receiverClinicianId}`
                  : ''}{' '}
                • {log.transferCreatedAt}
              </Text>
            </Box>
          ))}
        </VStack>
      )}
    </Box>
  )
}
