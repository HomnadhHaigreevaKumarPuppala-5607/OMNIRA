import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Divider,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Select,
  SimpleGrid,
  Text,
  useToast,
  VStack,
} from '@chakra-ui/react'
import { MdArrowBack, MdBadge, MdVerified } from 'react-icons/md'
import { omniColors } from '@/styles/omniTokens'

export function IdentityGovernancePanel({
  isOnline,
  onBack,
}: {
  isOnline: boolean
  onBack: () => void
}) {
  const toast = useToast()
  const [identities, setIdentities] = useState<any[]>([])
  const [verifications, setVerifications] = useState<any[]>([])
  const [credentials, setCredentials] = useState<any[]>([])
  const [consents, setConsents] = useState<any[]>([])
  const [auditLog, setAuditLog] = useState<any[]>([])
  const [chainValid, setChainValid] = useState<boolean | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [newKind, setNewKind] = useState('professional')
  const [newRole, setNewRole] = useState('doctor')
  const [newClinic, setNewClinic] = useState('PHC-GUNTUR-01')

  const [proDid, setProDid] = useState('')
  const [regNumber, setRegNumber] = useState('APMC-DEMO-2026-01')
  const [authority, setAuthority] = useState('Andhra Pradesh Medical Council')
  const [reviewerDid, setReviewerDid] = useState('')

  const [patientDid, setPatientDid] = useState('')
  const [providerDid, setProviderDid] = useState('')
  const [purpose, setPurpose] = useState('Antenatal Care Review')

  const refresh = useCallback(async () => {
    if (!isOnline) return
    try {
      const [idResp, audResp] = await Promise.all([
        fetch('/api/v1/identity'),
        fetch('/api/v1/identity/audit'),
      ])
      const idData = await idResp.json()
      const audData = await audResp.json()
      if (idResp.ok && idData.ok) {
        setIdentities(idData.identities || [])
        setVerifications(idData.verifications || [])
        setCredentials(idData.credentials || [])
        setConsents(idData.consents || [])
      }
      if (audResp.ok && audData.ok) {
        setAuditLog(audData.auditLog || [])
        setChainValid(Boolean(audData.chainIntegrity?.valid))
      }
    } catch {
      setErrorMsg('Identity service unavailable.')
    }
  }, [isOnline])

  useEffect(() => {
    refresh()
  }, [refresh])

  const handleRegisterIdentity = async () => {
    setErrorMsg(null)
    const resp = await fetch('/api/v1/identity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: newKind, role: newRole, clinicId: newClinic }),
    })
    const data = await resp.json()
    if (!resp.ok) {
      setErrorMsg(data.error?.message || 'Registration failed.')
      return
    }
    toast({ status: 'success', title: `Registered ${data.didDoc.id}` })
    await refresh()
  }

  const handleSubmitPro = async () => {
    setErrorMsg(null)
    const resp = await fetch('/api/v1/identity/verify-pro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        professionalDid: proDid,
        fullName: 'Dr. Demo Clinician',
        registrationNumber: regNumber,
        issuingAuthority: authority,
        jurisdiction: 'Andhra Pradesh',
        clinicId: newClinic,
        documentRef: 'doc-ref-demo-01',
      }),
    })
    const data = await resp.json()
    if (!resp.ok) {
      setErrorMsg(data.error?.message || 'Submission failed.')
      return
    }
    toast({ status: 'info', title: 'Submitted for manual admin verification (pending)' })
    await refresh()
  }

  const handleReview = async (verificationId: string, approve: boolean) => {
    setErrorMsg(null)
    const resp = await fetch('/api/v1/identity/verify-pro', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'review',
        verificationId,
        reviewerDid,
        approve,
        decisionNote: approve ? 'Verified against registry' : 'Rejected',
      }),
    })
    const data = await resp.json()
    if (!resp.ok) {
      setErrorMsg(data.error?.message || 'Review failed.')
      return
    }
    toast({ status: 'success', title: approve ? 'Approved & VC issued' : 'Rejected' })
    await refresh()
  }

  const handleGrantConsent = async () => {
    setErrorMsg(null)
    const resp = await fetch('/api/v1/identity/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientDid,
        patientCode: 'SP-DEMO-0001',
        providerDid,
        clinicId: newClinic,
        purpose,
        dataScope: 'full_care_record',
        durationMinutes: 60,
      }),
    })
    const data = await resp.json()
    if (!resp.ok) {
      setErrorMsg(data.error?.message || 'Consent grant failed.')
      return
    }
    toast({ status: 'success', title: 'Time-limited consent granted (60m)' })
    await refresh()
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
          <MdBadge size="24px" color={omniColors.accentBlue} />
          <Heading size="md">
            Identity, Credentials, RBAC, Consent & Audit
          </Heading>
        </HStack>
        <Button size="sm" leftIcon={<MdArrowBack />} onClick={onBack}>
          Back
        </Button>
      </Flex>

      {!isOnline && (
        <Alert status="warning" borderRadius="10px" mb={4}>
          <AlertIcon />
          Device is offline. Identity/consent changes require online authorization;
          cached permissions are never silently extended past expiry.
        </Alert>
      )}

      {errorMsg && (
        <Alert status="error" borderRadius="10px" mb={4}>
          <AlertIcon />
          {errorMsg}
        </Alert>
      )}

      {/* Register DID Identity */}
      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1" mb={4}>
        <Heading size="xs" mb={3}>
          1. DID Identity Registration ({identities.length})
        </Heading>
        <SimpleGrid columns={[1, 3]} spacing={3} mb={3}>
          <FormControl>
            <FormLabel fontSize="xs">Kind</FormLabel>
            <Select
              size="sm"
              value={newKind}
              onChange={(e) => setNewKind(e.target.value)}
            >
              <option value="professional">Professional</option>
              <option value="clinic">Clinic</option>
              <option value="patient">Patient</option>
            </Select>
          </FormControl>
          <FormControl>
            <FormLabel fontSize="xs">RBAC Role</FormLabel>
            <Select
              size="sm"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
            >
              <option value="doctor">Doctor</option>
              <option value="nurse">Nurse</option>
              <option value="clinic_admin">Clinic Admin</option>
              <option value="district_admin">District Admin</option>
              <option value="system_admin">System Admin</option>
              <option value="patient">Patient</option>
            </Select>
          </FormControl>
          <FormControl>
            <FormLabel fontSize="xs">Clinic ID</FormLabel>
            <Input
              size="sm"
              value={newClinic}
              onChange={(e) => setNewClinic(e.target.value)}
            />
          </FormControl>
        </SimpleGrid>
        <Button
          size="sm"
          bg={omniColors.accentTeal}
          color="white"
          isDisabled={!isOnline}
          onClick={handleRegisterIdentity}
        >
          Register DID + Ed25519 Key
        </Button>

        <VStack align="stretch" spacing={1.5} mt={3}>
          {identities.slice(0, 6).map((idDoc) => (
            <Text key={idDoc.id} fontSize="xs" fontFamily="monospace">
              {idDoc.id} • {idDoc.role} •{' '}
              <Badge colorScheme={idDoc.status === 'active' ? 'teal' : 'orange'}>
                {idDoc.status}
              </Badge>
            </Text>
          ))}
        </VStack>
      </Box>

      {/* Professional Verification & VCs */}
      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1" mb={4}>
        <Heading size="xs" mb={3}>
          2. Professional Verification & Verifiable Credentials ({credentials.length})
        </Heading>
        <SimpleGrid columns={[1, 3]} spacing={3} mb={3}>
          <Input
            size="sm"
            placeholder="Professional DID"
            value={proDid}
            onChange={(e) => setProDid(e.target.value)}
          />
          <Input
            size="sm"
            placeholder="Registration Number"
            value={regNumber}
            onChange={(e) => setRegNumber(e.target.value)}
          />
          <Input
            size="sm"
            placeholder="Reviewer Admin DID"
            value={reviewerDid}
            onChange={(e) => setReviewerDid(e.target.value)}
          />
        </SimpleGrid>
        <Button size="xs" colorScheme="blue" onClick={handleSubmitPro}>
          Submit for Manual Review
        </Button>

        <VStack align="stretch" spacing={2} mt={3}>
          {verifications.map((v) => (
            <Flex key={v.id} justify="space-between" align="center" fontSize="xs">
              <Text>
                {v.professionalDid} ({v.registrationNumber}) — {v.status}
              </Text>
              {v.status === 'pending' && (
                <HStack>
                  <Button size="xs" colorScheme="teal" onClick={() => handleReview(v.id, true)}>
                    Approve & Issue VC
                  </Button>
                  <Button size="xs" colorScheme="red" onClick={() => handleReview(v.id, false)}>
                    Reject
                  </Button>
                </HStack>
              )}
            </Flex>
          ))}
        </VStack>
      </Box>

      {/* Patient Consent */}
      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1" mb={4}>
        <Heading size="xs" mb={3}>
          3. Patient Consent Management ({consents.length})
        </Heading>
        <SimpleGrid columns={[1, 3]} spacing={3} mb={3}>
          <Input
            size="sm"
            placeholder="Patient DID"
            value={patientDid}
            onChange={(e) => setPatientDid(e.target.value)}
          />
          <Input
            size="sm"
            placeholder="Provider DID"
            value={providerDid}
            onChange={(e) => setProviderDid(e.target.value)}
          />
          <Input
            size="sm"
            placeholder="Purpose"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
          />
        </SimpleGrid>
        <Button size="xs" bg={omniColors.accentTeal} color="white" onClick={handleGrantConsent}>
          Grant Time-Limited Consent (60m)
        </Button>
      </Box>

      {/* Tamper-Evident Audit Log */}
      <Box p={4} bg="white" borderRadius="12px" border="1px solid #CBD5E1">
        <Flex justify="space-between" align="center" mb={2}>
          <HStack>
            <MdVerified color={omniColors.accentTeal} />
            <Heading size="xs">
              Tamper-Evident Audit Trail ({auditLog.length})
            </Heading>
          </HStack>
          <Badge colorScheme={chainValid ? 'teal' : 'gray'}>
            {chainValid ? 'Hash Chain Verified' : 'Not loaded'}
          </Badge>
        </Flex>
        <Divider my={2} />
        <VStack align="stretch" spacing={1.5} maxH="180px" overflowY="auto">
          {auditLog.slice(0, 10).map((ev) => (
            <Text key={ev.eventId} fontSize="xs" fontFamily="monospace">
              #{ev.seq} [{ev.eventType}] {ev.outcome} • {ev.actorDid}
            </Text>
          ))}
        </VStack>
      </Box>
    </Box>
  )
}
