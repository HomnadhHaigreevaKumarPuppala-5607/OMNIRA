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
  Select,
  SimpleGrid,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdAdd,
  MdArrowBack,
  MdBadge,
  MdCloudSync,
  MdEdit,
  MdHealthAndSafety,
  MdHistory,
  MdLocationOn,
  MdLock,
  MdPersonAdd,
  MdPhone,
  MdQrCode2,
  MdQrCodeScanner,
  MdSearch,
  MdSyncProblem,
  MdVerifiedUser,
} from 'react-icons/md'
import {
  ScanRecordPanel,
  ShareRecordPanel,
  TransferHistoryPanel,
} from '@/components/Modules/SwasthyaPocket/QrTransferPanels'
import { IntegrityDashboardPanel } from '@/components/Modules/SwasthyaPocket/IntegrityDashboardPanel'
import { SyncBackupPanel } from '@/components/Modules/SwasthyaPocket/SyncBackupPanel'
import { IdentityGovernancePanel } from '@/components/Modules/SwasthyaPocket/IdentityGovernancePanel'
import type { OmniLang } from '@/i18n/strings'
import { swasthyaEhrStrings } from '@/i18n/swasthyaStrings'
import { omniColors, omniShadows, omniTransitions } from '@/styles/omniTokens'
import { OnlineStatusBadge } from '@/components/Omni/OmniWidgets'
import {
  isAuthorizedClinician,
  type AccessScope,
  type AllergiesStatus,
  type ClinicianRole,
  type ClinicianSession,
  type PatientRecord,
  type PatientSex,
} from '@/lib/swasthyaValidation'
import {
  createVisitOffline,
  getPendingSyncCountOffline,
  getVisitsForPatientOffline,
  registerPatientOffline,
  searchPatientsOffline,
  seedDemoPatientsIfEmpty,
  updatePatientDemographicsOffline,
  type StoredVisitRecord,
} from '@/offline/swasthyaDb'

type ViewMode =
  | 'dashboard'
  | 'register'
  | 'profile'
  | 'new-visit'
  | 'share-qr'
  | 'scan-qr'
  | 'transfer-history'
  | 'integrity-dashboard'
  | 'sync-backup'
  | 'identity-governance'

export default function SwasthyaEhrApp({
  lang,
  isOnline,
}: {
  lang: OmniLang
  isOnline: boolean
}) {
  const t = swasthyaEhrStrings[lang]
  const toast = useToast()

  // Clinician session gate (in-memory only; no PHI or credentials in localStorage)
  const [session, setSession] = useState<ClinicianSession | null>(null)
  const [authId, setAuthId] = useState('MO-DEMO-01')
  const [authName, setAuthName] = useState('Dr. Anitha Rao')
  const [authRole, setAuthRole] = useState<ClinicianRole>('doctor')

  const [view, setView] = useState<ViewMode>('dashboard')
  const [searchQuery, setSearchQuery] = useState('')
  const [patients, setPatients] = useState<PatientRecord[]>([])
  const [selectedPatient, setSelectedPatient] = useState<PatientRecord | null>(
    null,
  )
  const [visits, setVisits] = useState<StoredVisitRecord[]>([])
  const [pendingCount, setPendingCount] = useState(0)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [editingDemographics, setEditingDemographics] = useState(false)

  // Registration state
  const [regName, setRegName] = useState('')
  const [regAge, setRegAge] = useState('30')
  const [regSex, setRegSex] = useState<PatientSex>('female')
  const [regPhone, setRegPhone] = useState('')
  const [regVillage, setRegVillage] = useState('')
  const [regEmergencyName, setRegEmergencyName] = useState('')
  const [regEmergencyPhone, setRegEmergencyPhone] = useState('')
  const [regEmergencyConsent, setRegEmergencyConsent] = useState(false)
  const [regAllergyStatus, setRegAllergyStatus] =
    useState<AllergiesStatus>('unknown')
  const [regAllergies, setRegAllergies] = useState('')
  const [regHistory, setRegHistory] = useState('')
  const [regConsent, setRegConsent] = useState(false)
  const [regConsentNote, setRegConsentNote] = useState('')
  const [regAccessScope, setRegAccessScope] = useState<AccessScope>('clinic_team')

  // Edit demographics state
  const [editPhone, setEditPhone] = useState('')
  const [editVillage, setEditVillage] = useState('')
  const [editAllergyStatus, setEditAllergyStatus] =
    useState<AllergiesStatus>('unknown')
  const [editAllergies, setEditAllergies] = useState('')
  const [editHistory, setEditHistory] = useState('')
  const [editAccessScope, setEditAccessScope] =
    useState<AccessScope>('clinic_team')

  // New visit state
  const [visitDateTime, setVisitDateTime] = useState(() =>
    new Date().toISOString().slice(0, 16),
  )
  const [bp, setBp] = useState('120/80')
  const [glucose, setGlucose] = useState('')
  const [weight, setWeight] = useState('')
  const [symptomsReported, setSymptomsReported] = useState('')
  const [clinicalObservations, setClinicalObservations] = useState('')
  const [diagnosis, setDiagnosis] = useState('')
  const [prescription, setPrescription] = useState('')
  const [visitAllergies, setVisitAllergies] = useState('')
  const [followUp, setFollowUp] = useState('')
  const [voiceConsent, setVoiceConsent] = useState(false)
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null)

  const refreshPatients = useCallback(async (q: string) => {
    const list = await searchPatientsOffline(q)
    setPatients(list)
    const pending = await getPendingSyncCountOffline()
    setPendingCount(pending)
  }, [])

  useEffect(() => {
    if (!session?.authenticated) return
    let mounted = true
    async function init() {
      await seedDemoPatientsIfEmpty()
      if (mounted) {
        await refreshPatients('')
      }
    }
    init()
    return () => {
      mounted = false
    }
  }, [session, refreshPatients])

  useEffect(() => {
    if (session?.authenticated) {
      refreshPatients(searchQuery)
    }
  }, [searchQuery, session, refreshPatients])

  const handleClinicianSignIn = (e: React.FormEvent) => {
    e.preventDefault()
    if (!authId.trim() || authName.trim().length < 2) {
      setErrorMsg('Clinician ID and name are required.')
      return
    }
    setErrorMsg(null)
    setSession({
      clinicianId: authId.trim(),
      clinicianName: authName.trim(),
      role: authRole,
      authenticated: true,
    })
  }

  const openProfile = async (patient: PatientRecord) => {
    setSelectedPatient(patient)
    setEditPhone(patient.phone)
    setEditVillage(patient.villageOrDistrict)
    setEditAllergyStatus(patient.allergiesStatus)
    setEditAllergies(patient.allergies.join(', '))
    setEditHistory(patient.medicalHistory)
    setEditAccessScope(patient.accessScope)
    setEditingDemographics(false)
    setErrorMsg(null)
    const patientVisits = await getVisitsForPatientOffline(patient.id)
    setVisits(patientVisits)
    setView('profile')
  }

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    try {
      const created = await registerPatientOffline(
        {
          fullName: regName,
          ageYears: Number(regAge),
          sex: regSex,
          phone: regPhone,
          villageOrDistrict: regVillage,
          emergencyContactName: regEmergencyName,
          emergencyContactPhone: regEmergencyPhone,
          emergencyContactConsent: regEmergencyConsent,
          allergiesStatus: regAllergyStatus,
          allergies: regAllergies
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          medicalHistory: regHistory,
          consentRecorded: regConsent,
          consentNote:
            regConsentNote || 'Verbal/written consent recorded in clinic',
          accessScope: regAccessScope,
          isDemo: false,
        },
        session,
      )
      toast({
        status: 'success',
        title: `Registered ${created.patientCode} (Saved locally)`,
        position: 'top',
      })
      setRegName('')
      setRegPhone('')
      setRegVillage('')
      setRegEmergencyName('')
      setRegEmergencyPhone('')
      setRegEmergencyConsent(false)
      setRegAllergies('')
      setRegHistory('')
      setRegConsent(false)
      setRegConsentNote('')
      await refreshPatients(searchQuery)
      await openProfile(created)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.')
    }
  }

  const handleSaveDemographics = async () => {
    if (!selectedPatient) return
    setErrorMsg(null)
    try {
      const updated = await updatePatientDemographicsOffline(
        selectedPatient.id,
        {
          phone: editPhone,
          villageOrDistrict: editVillage,
          allergiesStatus: editAllergyStatus,
          allergies: editAllergies
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          medicalHistory: editHistory,
          accessScope: editAccessScope,
        },
        session,
      )
      setSelectedPatient(updated)
      setEditingDemographics(false)
      await refreshPatients(searchQuery)
      toast({
        status: 'success',
        title: `Updated profile (v${updated.version}, saved locally)`,
        position: 'top',
      })
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Update failed.')
    }
  }

  const openNewVisit = () => {
    if (!selectedPatient) return
    setVisitDateTime(new Date().toISOString().slice(0, 16))
    setVisitAllergies(selectedPatient.allergies.join(', '))
    setVoiceConsent(false)
    setVoiceBlob(null)
    setErrorMsg(null)
    setView('new-visit')
  }

  const handleCreateVisit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedPatient || !session) return
    setErrorMsg(null)
    try {
      await createVisitOffline(
        {
          patientId: selectedPatient.id,
          patientCode: selectedPatient.patientCode,
          visitDateTime,
          bloodPressure: bp.trim(),
          bloodGlucoseMgDl: glucose ? Number(glucose) : null,
          weightKg: weight ? Number(weight) : null,
          symptomsReported,
          clinicalObservations,
          clinicianDiagnosis: diagnosis,
          clinicianPrescription: prescription,
          allergiesAtVisit: visitAllergies
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          followUpInstructions: followUp,
          voiceNoteConsent: voiceConsent,
          hasVoiceNote: Boolean(voiceBlob),
          clinicianId: session.clinicianId,
          clinicianName: session.clinicianName,
          clinicianRole: session.role,
          isDemo: selectedPatient.isDemo,
        },
        voiceBlob,
        session,
      )
      toast({
        status: 'success',
        title: 'Saved locally (append-only, pending sync)',
        position: 'top',
      })
      setSymptomsReported('')
      setClinicalObservations('')
      setDiagnosis('')
      setPrescription('')
      setFollowUp('')
      setVoiceConsent(false)
      setVoiceBlob(null)
      await refreshPatients(searchQuery)
      await openProfile(selectedPatient)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save visit.')
    }
  }

  const canWrite = isAuthorizedClinician(session)

  const renderAllergyLabel = (p: PatientRecord) => {
    if (p.allergiesStatus === 'unknown') return 'Not recorded / Unknown'
    if (p.allergiesStatus === 'none_known') return 'None known (confirmed)'
    return p.allergies.join(', ')
  }

  if (!session?.authenticated) {
    return (
      <Box
        maxW="520px"
        mx="auto"
        mt={6}
        p={6}
        bg={omniColors.surfaceLight}
        color={omniColors.textOnLight}
        borderRadius="16px"
      >
        <HStack spacing={3} mb={4}>
          <MdLock size="24px" color={omniColors.accentTeal} />
          <Heading size="md">Clinician Authorization Required</Heading>
        </HStack>
        <Text fontSize="sm" color={omniColors.textMutedLight} mb={4}>
          Patient records are restricted to authorized clinical staff. Sign in
          locally to unlock offline Care Records (Phase 1 local session).
        </Text>
        {errorMsg && (
          <Alert status="error" borderRadius="10px" mb={4}>
            <AlertIcon />
            {errorMsg}
          </Alert>
        )}
        <Box as="form" onSubmit={handleClinicianSignIn}>
          <VStack spacing={3} align="stretch">
            <FormControl isRequired>
              <FormLabel fontSize="sm">Clinician ID</FormLabel>
              <Input
                bg="white"
                value={authId}
                onChange={(e) => setAuthId(e.target.value)}
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.clinicianName}</FormLabel>
              <Input
                bg="white"
                value={authName}
                onChange={(e) => setAuthName(e.target.value)}
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.clinicianRole}</FormLabel>
              <Select
                bg="white"
                value={authRole}
                onChange={(e) => setAuthRole(e.target.value as ClinicianRole)}
              >
                <option value="doctor">Doctor / Medical Officer</option>
                <option value="asha_worker">ASHA / Community Health Worker</option>
                <option value="nurse">Staff Nurse</option>
                <option value="viewer">Read-Only Viewer (Cannot Create Visits)</option>
              </Select>
            </FormControl>
            <Button
              mt={2}
              type="submit"
              bg={omniColors.accentTeal}
              color="white"
              _hover={{ bg: omniColors.accentTealBright }}
            >
              Unlock Care Records
            </Button>
          </VStack>
        </Box>
      </Box>
    )
  }

  return (
    <Box maxW="1040px" mx="auto">
      {/* Header Bar */}
      <Flex
        justify="space-between"
        align={['flex-start', 'center']}
        direction={['column', 'row']}
        gap={4}
        mb={5}
        p={5}
        bg={omniColors.bgNavyElevated}
        borderRadius="16px"
        border={`1px solid ${omniColors.bgNavyBorder}`}
      >
        <HStack spacing={3}>
          <Flex
            w="44px"
            h="44px"
            borderRadius="12px"
            bg={`${omniColors.statusEmerald}22`}
            color={omniColors.statusEmerald}
            align="center"
            justify="center"
          >
            <MdHealthAndSafety size="24px" />
          </Flex>
          <Box>
            <Heading size="md" color={omniColors.textOnDark}>
              {t.pageTitle}
            </Heading>
            <Text fontSize="xs" color={omniColors.textMutedDark} mt={0.5}>
              {session.clinicianName} ({session.role}) • {t.localIndexedDbNote}
            </Text>
          </Box>
        </HStack>

        <HStack spacing={2.5} flexWrap="wrap">
          <OnlineStatusBadge isOnline={isOnline} lang={lang} />
          <Badge colorScheme="teal" px={2.5} py={1} borderRadius="full">
            Saved locally
          </Badge>
          <HStack
            px={3}
            py={1}
            borderRadius="full"
            bg="rgba(217, 119, 6, 0.14)"
            border={`1px solid ${omniColors.statusWarning}`}
          >
            <MdSyncProblem color={omniColors.statusWarning} size="14px" />
            <Text fontSize="xs" fontWeight="600" color={omniColors.statusWarning}>
              {t.pendingSync}: {pendingCount} (Sync not configured)
            </Text>
          </HStack>
          <Button
            size="xs"
            variant="outline"
            color={omniColors.textMutedDark}
            onClick={() => setSession(null)}
          >
            Lock
          </Button>
        </HStack>
      </Flex>

      <Alert
        status="info"
        bg={omniColors.bgNavyElevated}
        color={omniColors.textMutedDark}
        border={`1px solid ${omniColors.bgNavyBorder}`}
        borderRadius="12px"
        mb={5}
        fontSize="xs"
      >
        <AlertIcon color={omniColors.accentTealBright} />
        {t.safetyNotice}
      </Alert>

      {errorMsg && (
        <Alert status="error" borderRadius="12px" mb={5}>
          <AlertIcon />
          {errorMsg}
        </Alert>
      )}

      {/* DASHBOARD VIEW */}
      {view === 'dashboard' && (
        <VStack align="stretch" spacing={4} w="100%" maxW="100%">
          {/* Row 1: Visually Separate Search + Prominent Register Patient CTA */}
          <Flex
            gap={3}
            direction={{ base: 'column', md: 'row' }}
            align={{ base: 'stretch', md: 'center' }}
            w="100%"
          >
            <Flex
              flex="1"
              minW={{ base: '100%', md: '260px' }}
              h="46px"
              align="center"
              bg={omniColors.surfaceLight}
              borderRadius="12px"
              border="1px solid #CBD5E1"
              px={3.5}
              transition={omniTransitions.fast}
              _focusWithin={{ borderColor: omniColors.accentCyan, boxShadow: '0 0 0 2px rgba(6, 182, 212, 0.25)' }}
            >
              <MdSearch color={omniColors.textMutedLight} size="20px" style={{ flexShrink: 0 }} />
              <Input
                border="none"
                h="100%"
                fontSize="sm"
                _focusVisible={{ boxShadow: 'none' }}
                color={omniColors.textOnLight}
                _placeholder={{ color: omniColors.textMutedLight }}
                placeholder={t.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </Flex>

            <Button
              leftIcon={<MdPersonAdd size={18} />}
              bg={omniColors.accentTeal}
              color="white"
              _hover={{ bg: omniColors.accentTealBright, transform: 'translateY(-1px)' }}
              transition={omniTransitions.fast}
              h="46px"
              px={5}
              minW="fit-content"
              flexShrink={0}
              whiteSpace="nowrap"
              borderRadius="12px"
              fontSize="sm"
              fontWeight="700"
              boxShadow={omniShadows.subtle}
              isDisabled={!canWrite}
              onClick={() => {
                setErrorMsg(null)
                setView('register')
              }}
            >
              {t.registerPatient}
            </Button>
          </Flex>

          {/* Row 2: Responsive Wrapping Clinical Workflow Toolbar (Zero Overlap/Clipping) */}
          <Flex
            wrap="wrap"
            gap={2.5}
            p={3}
            bg={omniColors.bgNavyElevated}
            borderRadius="14px"
            border={`1px solid ${omniColors.bgNavyBorder}`}
            align="center"
            w="100%"
          >
            <Button
              leftIcon={<MdQrCodeScanner size={17} />}
              bg={omniColors.accentBlue}
              color="white"
              _hover={{ opacity: 0.92 }}
              transition={omniTransitions.fast}
              h="40px"
              px={4}
              minW="fit-content"
              flexShrink={0}
              whiteSpace="nowrap"
              borderRadius="10px"
              fontSize="sm"
              fontWeight="600"
              isDisabled={!canWrite}
              onClick={() => {
                setErrorMsg(null)
                setView('scan-qr')
              }}
            >
              Scan Patient QR
            </Button>
            <Button
              leftIcon={<MdHistory size={17} />}
              variant="outline"
              color={omniColors.textOnDark}
              borderColor={omniColors.bgNavyBorder}
              bg={omniColors.bgNavy}
              _hover={{ borderColor: omniColors.accentCyan, bg: omniColors.bgNavyHover }}
              transition={omniTransitions.fast}
              h="40px"
              px={4}
              minW="fit-content"
              flexShrink={0}
              whiteSpace="nowrap"
              borderRadius="10px"
              fontSize="sm"
              fontWeight="600"
              onClick={() => setView('transfer-history')}
            >
              Transfer History
            </Button>
            <Button
              leftIcon={<MdBadge size={17} />}
              variant="outline"
              color={omniColors.textOnDark}
              borderColor={omniColors.bgNavyBorder}
              bg={omniColors.bgNavy}
              _hover={{ borderColor: omniColors.accentCyan, bg: omniColors.bgNavyHover }}
              transition={omniTransitions.fast}
              h="40px"
              px={4}
              minW="fit-content"
              flexShrink={0}
              whiteSpace="nowrap"
              borderRadius="10px"
              fontSize="sm"
              fontWeight="600"
              onClick={() => setView('identity-governance')}
            >
              Identity & Consent
            </Button>
            <Button
              leftIcon={<MdCloudSync size={17} />}
              variant="outline"
              color={omniColors.textOnDark}
              borderColor={omniColors.bgNavyBorder}
              bg={omniColors.bgNavy}
              _hover={{ borderColor: omniColors.accentCyan, bg: omniColors.bgNavyHover }}
              transition={omniTransitions.fast}
              h="40px"
              px={4}
              minW="fit-content"
              flexShrink={0}
              whiteSpace="nowrap"
              borderRadius="10px"
              fontSize="sm"
              fontWeight="600"
              onClick={() => setView('sync-backup')}
            >
              Sync & Backup
            </Button>
            <Button
              leftIcon={<MdVerifiedUser size={17} />}
              variant="outline"
              color={omniColors.accentTealBright}
              borderColor={omniColors.accentTeal}
              bg={omniColors.bgNavy}
              _hover={{ bg: 'rgba(13, 148, 136, 0.14)' }}
              transition={omniTransitions.fast}
              h="40px"
              px={4}
              minW="fit-content"
              flexShrink={0}
              whiteSpace="nowrap"
              borderRadius="10px"
              fontSize="sm"
              fontWeight="600"
              onClick={() => setView('integrity-dashboard')}
            >
              Integrity & Merkle
            </Button>
          </Flex>

          {patients.length === 0 ? (
            <Box
              p={8}
              bg={omniColors.surfaceLight}
              color={omniColors.textMutedLight}
              borderRadius="16px"
              textAlign="center"
            >
              {t.noPatients}
            </Box>
          ) : (
            <SimpleGrid columns={{ base: 1, lg: 2 }} spacing={4} w="100%">
              {patients.map((p) => (
                <Box
                  key={p.id}
                  as="button"
                  type="button"
                  textAlign="left"
                  w="100%"
                  p={5}
                  bg={omniColors.surfaceLight}
                  color={omniColors.textOnLight}
                  borderRadius="16px"
                  border="1px solid #E2E8F0"
                  boxShadow={omniShadows.subtle}
                  transition={omniTransitions.fast}
                  _hover={{ borderColor: omniColors.accentTeal, transform: 'translateY(-2px)', boxShadow: omniShadows.cardHover }}
                  onClick={() => openProfile(p)}
                >
                  <Flex
                    direction={{ base: 'column', sm: 'row' }}
                    justify="space-between"
                    align={{ base: 'flex-start', sm: 'flex-start' }}
                    gap={2}
                    mb={3}
                  >
                    <Box minW={0}>
                      <Text fontWeight="700" fontSize="md" color={omniColors.textOnLight} lineHeight="1.3">
                        {p.fullName}
                      </Text>
                      <HStack spacing={2} mt={1} flexWrap="wrap">
                        <Badge bg="#E2E8F0" color={omniColors.textOnLight} fontSize="2xs" px={2} py={0.5} borderRadius="md">
                          {p.patientCode}
                        </Badge>
                        <Text fontSize="xs" fontWeight="500" color={omniColors.textMutedLight}>
                          {p.ageYears}y • {p.sex}
                        </Text>
                      </HStack>
                    </Box>

                    <HStack spacing={1.5} flexWrap="wrap" flexShrink={0}>
                      {p.isDemo && (
                        <Badge colorScheme="purple" fontSize="2xs" px={2} py={0.5} borderRadius="full">
                          {t.demoBadge}
                        </Badge>
                      )}
                      <Badge
                        colorScheme={p.syncStatus === 'synced' ? 'green' : 'orange'}
                        fontSize="2xs"
                        px={2}
                        py={0.5}
                        borderRadius="full"
                      >
                        {p.syncStatus}
                      </Badge>
                    </HStack>
                  </Flex>

                  <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={2} mb={3}>
                    <HStack spacing={1.5} color={omniColors.textMutedLight}>
                      <MdLocationOn size={15} style={{ flexShrink: 0 }} />
                      <Text fontSize="xs" noOfLines={1}>
                        {p.villageOrDistrict}
                      </Text>
                    </HStack>
                    <HStack spacing={1.5} color={omniColors.textMutedLight}>
                      <MdPhone size={15} style={{ flexShrink: 0 }} />
                      <Text fontSize="xs" noOfLines={1}>
                        {p.phone}
                      </Text>
                    </HStack>
                  </SimpleGrid>

                  <Box
                    px={3}
                    py={2}
                    bg={omniColors.surfaceLightMuted}
                    borderRadius="10px"
                    border="1px solid #E2E8F0"
                  >
                    <Text fontSize="xs" fontWeight="600" color={omniColors.textOnLight}>
                      Allergies:{' '}
                      <Text as="span" fontWeight="500" color={omniColors.textMutedLight}>
                        {renderAllergyLabel(p)}
                      </Text>
                    </Text>
                  </Box>
                </Box>
              ))}
            </SimpleGrid>
          )}
        </VStack>
      )}

      {/* REGISTRATION VIEW */}
      {view === 'register' && (
        <Box
          as="form"
          onSubmit={handleRegisterSubmit}
          bg={omniColors.surfaceLight}
          color={omniColors.textOnLight}
          p={6}
          borderRadius="16px"
        >
          <HStack justify="space-between" mb={4}>
            <Heading size="md">{t.registerPatient}</Heading>
            <Button
              size="sm"
              leftIcon={<MdArrowBack />}
              onClick={() => setView('dashboard')}
            >
              {t.cancel}
            </Button>
          </HStack>
          <SimpleGrid columns={[1, 2]} spacing={4}>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.fullName}</FormLabel>
              <Input
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                bg="white"
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.ageYears}</FormLabel>
              <Input
                type="number"
                min={0}
                max={120}
                value={regAge}
                onChange={(e) => setRegAge(e.target.value)}
                bg="white"
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.sex}</FormLabel>
              <Select
                value={regSex}
                onChange={(e) => setRegSex(e.target.value as PatientSex)}
                bg="white"
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </Select>
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.phone}</FormLabel>
              <Input
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                bg="white"
              />
            </FormControl>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.villageOrDistrict}</FormLabel>
              <Input
                value={regVillage}
                onChange={(e) => setRegVillage(e.target.value)}
                bg="white"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">{t.accessScope}</FormLabel>
              <Select
                value={regAccessScope}
                onChange={(e) =>
                  setRegAccessScope(e.target.value as AccessScope)
                }
                bg="white"
              >
                <option value="clinic_team">Clinic Team</option>
                <option value="clinician_only">Clinician Only</option>
              </Select>
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">Emergency Contact Name</FormLabel>
              <Input
                value={regEmergencyName}
                onChange={(e) => setRegEmergencyName(e.target.value)}
                bg="white"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">Emergency Contact Phone</FormLabel>
              <Input
                value={regEmergencyPhone}
                onChange={(e) => setRegEmergencyPhone(e.target.value)}
                bg="white"
              />
            </FormControl>
          </SimpleGrid>

          <Checkbox
            mt={3}
            isChecked={regEmergencyConsent}
            onChange={(e) => setRegEmergencyConsent(e.target.checked)}
            colorScheme="teal"
          >
            <Text fontSize="xs">
              Patient consented to storing emergency contact details
            </Text>
          </Checkbox>

          <SimpleGrid columns={[1, 2]} spacing={4} mt={4}>
            <FormControl>
              <FormLabel fontSize="sm">Allergies Status</FormLabel>
              <Select
                bg="white"
                value={regAllergyStatus}
                onChange={(e) =>
                  setRegAllergyStatus(e.target.value as AllergiesStatus)
                }
              >
                <option value="unknown">Not recorded / Unknown</option>
                <option value="none_known">None known (confirmed)</option>
                <option value="has_allergies">Has known allergies</option>
              </Select>
            </FormControl>
            {regAllergyStatus === 'has_allergies' && (
              <FormControl isRequired>
                <FormLabel fontSize="sm">{t.allergiesComma}</FormLabel>
                <Input
                  value={regAllergies}
                  onChange={(e) => setRegAllergies(e.target.value)}
                  bg="white"
                />
              </FormControl>
            )}
          </SimpleGrid>

          <FormControl mt={4}>
            <FormLabel fontSize="sm">{t.medicalHistory}</FormLabel>
            <Textarea
              value={regHistory}
              onChange={(e) => setRegHistory(e.target.value)}
              bg="white"
            />
          </FormControl>
          <FormControl mt={4} isRequired>
            <Checkbox
              isChecked={regConsent}
              onChange={(e) => setRegConsent(e.target.checked)}
              colorScheme="teal"
            >
              <Text fontSize="sm">{t.consentCheckbox}</Text>
            </Checkbox>
          </FormControl>
          <FormControl mt={3}>
            <FormLabel fontSize="sm">{t.consentNote}</FormLabel>
            <Input
              value={regConsentNote}
              onChange={(e) => setRegConsentNote(e.target.value)}
              bg="white"
            />
          </FormControl>
          <Button
            mt={6}
            type="submit"
            bg={omniColors.accentTeal}
            color="white"
            _hover={{ bg: omniColors.accentTealBright }}
          >
            {t.registerPatient}
          </Button>
        </Box>
      )}

      {/* PROFILE + VISIT HISTORY VIEW */}
      {view === 'profile' && selectedPatient && (
        <VStack align="stretch" spacing={5}>
          <Box
            bg={omniColors.surfaceLight}
            color={omniColors.textOnLight}
            p={6}
            borderRadius="16px"
          >
            <Flex justify="space-between" align="center" flexWrap="wrap" gap={3}>
              <HStack>
                <Button
                  size="sm"
                  leftIcon={<MdArrowBack />}
                  onClick={() => setView('dashboard')}
                >
                  Back
                </Button>
                <Heading size="md">{selectedPatient.fullName}</Heading>
                {selectedPatient.isDemo && (
                  <Badge colorScheme="purple">{t.demoBadge}</Badge>
                )}
              </HStack>
              <HStack>
                <Button
                  size="sm"
                  leftIcon={<MdEdit />}
                  variant="outline"
                  isDisabled={!canWrite}
                  onClick={() => setEditingDemographics(!editingDemographics)}
                >
                  {t.editDemographics}
                </Button>
                <Button
                  size="sm"
                  leftIcon={<MdQrCode2 />}
                  colorScheme="blue"
                  variant="outline"
                  isDisabled={!canWrite}
                  onClick={() => setView('share-qr')}
                >
                  Share QR
                </Button>
                <Button
                  size="sm"
                  leftIcon={<MdAdd />}
                  bg={omniColors.accentTeal}
                  color="white"
                  _hover={{ bg: omniColors.accentTealBright }}
                  isDisabled={!canWrite}
                  onClick={openNewVisit}
                >
                  {t.newVisit}
                </Button>
              </HStack>
            </Flex>

            <Text fontSize="xs" color={omniColors.textMutedLight} mt={2}>
              ID: {selectedPatient.patientCode} • Version {selectedPatient.version} •
              Consent: {selectedPatient.consentRecorded ? 'Recorded' : 'Missing'} (
              {selectedPatient.accessScope})
            </Text>

            {!editingDemographics ? (
              <VStack align="stretch" spacing={2} mt={4} fontSize="sm">
                <Text>
                  <strong>{t.phone}:</strong> {selectedPatient.phone}
                </Text>
                <Text>
                  <strong>{t.villageOrDistrict}:</strong>{' '}
                  {selectedPatient.villageOrDistrict}
                </Text>
                <Text>
                  <strong>Emergency Contact:</strong>{' '}
                  {selectedPatient.emergencyContactName
                    ? `${selectedPatient.emergencyContactName} (${selectedPatient.emergencyContactPhone})`
                    : 'Not recorded'}
                </Text>
                <Text>
                  <strong>Allergies:</strong> {renderAllergyLabel(selectedPatient)}
                </Text>
                <Text>
                  <strong>{t.medicalHistory}:</strong>{' '}
                  {selectedPatient.medicalHistory || 'Not recorded'}
                </Text>
              </VStack>
            ) : (
              <VStack align="stretch" spacing={3} mt={4}>
                <SimpleGrid columns={[1, 2]} spacing={3}>
                  <FormControl>
                    <FormLabel fontSize="xs">{t.phone}</FormLabel>
                    <Input
                      bg="white"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="xs">{t.villageOrDistrict}</FormLabel>
                    <Input
                      bg="white"
                      value={editVillage}
                      onChange={(e) => setEditVillage(e.target.value)}
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="xs">Allergies Status</FormLabel>
                    <Select
                      bg="white"
                      value={editAllergyStatus}
                      onChange={(e) =>
                        setEditAllergyStatus(e.target.value as AllergiesStatus)
                      }
                    >
                      <option value="unknown">Not recorded / Unknown</option>
                      <option value="none_known">None known (confirmed)</option>
                      <option value="has_allergies">Has known allergies</option>
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormLabel fontSize="xs">{t.accessScope}</FormLabel>
                    <Select
                      bg="white"
                      value={editAccessScope}
                      onChange={(e) =>
                        setEditAccessScope(e.target.value as AccessScope)
                      }
                    >
                      <option value="clinic_team">Clinic Team</option>
                      <option value="clinician_only">Clinician Only</option>
                    </Select>
                  </FormControl>
                </SimpleGrid>
                {editAllergyStatus === 'has_allergies' && (
                  <FormControl>
                    <FormLabel fontSize="xs">{t.allergiesComma}</FormLabel>
                    <Input
                      bg="white"
                      value={editAllergies}
                      onChange={(e) => setEditAllergies(e.target.value)}
                    />
                  </FormControl>
                )}
                <FormControl>
                  <FormLabel fontSize="xs">{t.medicalHistory}</FormLabel>
                  <Textarea
                    bg="white"
                    value={editHistory}
                    onChange={(e) => setEditHistory(e.target.value)}
                  />
                </FormControl>
                <HStack>
                  <Button
                    size="sm"
                    bg={omniColors.accentTeal}
                    color="white"
                    onClick={handleSaveDemographics}
                  >
                    {t.saveChanges}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setEditingDemographics(false)}
                  >
                    {t.cancel}
                  </Button>
                </HStack>
              </VStack>
            )}
          </Box>

          <Box
            bg={omniColors.surfaceLight}
            color={omniColors.textOnLight}
            p={6}
            borderRadius="16px"
          >
            <Heading size="sm" mb={4}>
              {t.visitHistory} ({visits.length})
            </Heading>
            {visits.length === 0 ? (
              <Text fontSize="sm" color={omniColors.textMutedLight}>
                {t.noVisits}
              </Text>
            ) : (
              <VStack align="stretch" spacing={4}>
                {visits.map((v) => (
                  <Box
                    key={v.id}
                    p={4}
                    bg="white"
                    borderRadius="12px"
                    border="1px solid #E2E8F0"
                  >
                    <Flex justify="space-between" flexWrap="wrap" gap={2} mb={2}>
                      <Text fontWeight="700" fontSize="sm">
                        {v.visitDateTime.replace('T', ' ')}
                      </Text>
                      <HStack spacing={1.5}>
                        <Badge colorScheme="teal" fontSize="2xs">
                          {t.clinicianAuthoredBadge}
                        </Badge>
                        <Badge colorScheme="orange" fontSize="2xs">
                          {v.syncStatus}
                        </Badge>
                      </HStack>
                    </Flex>
                    <Text fontSize="xs" color={omniColors.textMutedLight} mb={2}>
                      BP: {v.bloodPressure || 'Not measured'} • Glucose:{' '}
                      {v.bloodGlucoseMgDl !== null
                        ? `${v.bloodGlucoseMgDl} mg/dL`
                        : 'Not measured'}{' '}
                      • Weight:{' '}
                      {v.weightKg !== null ? `${v.weightKg} kg` : 'Not measured'}
                    </Text>
                    <Divider my={2} />
                    <Text fontSize="sm">
                      <strong>Symptoms Reported:</strong> {v.symptomsReported}
                    </Text>
                    <Text fontSize="sm" mt={1}>
                      <strong>Clinical Observations:</strong>{' '}
                      {v.clinicalObservations}
                    </Text>
                    <Text fontSize="sm" mt={1}>
                      <strong>Diagnosis:</strong> {v.clinicianDiagnosis}
                    </Text>
                    <Text fontSize="sm" mt={1}>
                      <strong>Prescription:</strong>{' '}
                      {v.clinicianPrescription || 'None'}
                    </Text>
                    <Text fontSize="xs" color={omniColors.textMutedLight} mt={2}>
                      Clinician: {v.clinicianName} ({v.clinicianRole}) • ID:{' '}
                      {v.clinicianId}
                    </Text>
                  </Box>
                ))}
              </VStack>
            )}
          </Box>
        </VStack>
      )}

      {/* SHARE QR VIEW */}
      {view === 'share-qr' && selectedPatient && session && (
        <ShareRecordPanel
          patient={selectedPatient}
          visits={visits}
          session={session}
          onBack={() => setView('profile')}
        />
      )}

      {/* SCAN QR VIEW */}
      {view === 'scan-qr' && session && (
        <ScanRecordPanel
          session={session}
          onBack={() => setView('dashboard')}
          onImported={async (patientId) => {
            await refreshPatients(searchQuery)
            const list = await searchPatientsOffline('')
            const found = list.find((p) => p.id === patientId)
            if (found) {
              await openProfile(found)
            } else {
              setView('dashboard')
            }
          }}
        />
      )}

      {/* TRANSFER HISTORY VIEW */}
      {view === 'transfer-history' && (
        <TransferHistoryPanel onBack={() => setView('dashboard')} />
      )}

      {/* INTEGRITY & MERKLE VERIFICATION DASHBOARD */}
      {view === 'integrity-dashboard' && session && (
        <IntegrityDashboardPanel
          session={session}
          isOnline={isOnline}
          onBack={() => setView('dashboard')}
        />
      )}

      {/* SYNC, CONFLICTS & ENCRYPTED BACKUP */}
      {view === 'sync-backup' && session && (
        <SyncBackupPanel
          session={session}
          isOnline={isOnline}
          onBack={() => setView('dashboard')}
          onDataChanged={async () => {
            await refreshPatients(searchQuery)
          }}
        />
      )}

      {/* IDENTITY, VC, RBAC, CONSENT & AUDIT */}
      {view === 'identity-governance' && (
        <IdentityGovernancePanel
          isOnline={isOnline}
          onBack={() => setView('dashboard')}
        />
      )}

      {/* NEW VISIT FORM */}
      {view === 'new-visit' && selectedPatient && (
        <Box
          as="form"
          onSubmit={handleCreateVisit}
          bg={omniColors.surfaceLight}
          color={omniColors.textOnLight}
          p={6}
          borderRadius="16px"
        >
          <HStack justify="space-between" mb={4}>
            <Box>
              <Heading size="md">{t.newVisit}</Heading>
              <Text fontSize="xs" color={omniColors.textMutedLight}>
                {selectedPatient.fullName} ({selectedPatient.patientCode})
              </Text>
            </Box>
            <Button
              size="sm"
              leftIcon={<MdArrowBack />}
              onClick={() => setView('profile')}
            >
              {t.cancel}
            </Button>
          </HStack>

          <SimpleGrid columns={[1, 2]} spacing={4}>
            <FormControl isRequired>
              <FormLabel fontSize="sm">{t.visitDateTime}</FormLabel>
              <Input
                type="datetime-local"
                bg="white"
                value={visitDateTime}
                onChange={(e) => setVisitDateTime(e.target.value)}
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">{t.bloodPressure}</FormLabel>
              <Input
                bg="white"
                value={bp}
                onChange={(e) => setBp(e.target.value)}
                placeholder="120/80"
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">{t.bloodGlucose}</FormLabel>
              <Input
                type="number"
                bg="white"
                value={glucose}
                onChange={(e) => setGlucose(e.target.value)}
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm">{t.weightKg}</FormLabel>
              <Input
                type="number"
                step="0.1"
                bg="white"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
              />
            </FormControl>
          </SimpleGrid>

          <FormControl mt={4} isRequired>
            <FormLabel fontSize="sm">Symptoms Reported by Patient</FormLabel>
            <Textarea
              bg="white"
              value={symptomsReported}
              onChange={(e) => setSymptomsReported(e.target.value)}
            />
          </FormControl>
          <FormControl mt={4} isRequired>
            <FormLabel fontSize="sm">Clinical Observations</FormLabel>
            <Textarea
              bg="white"
              value={clinicalObservations}
              onChange={(e) => setClinicalObservations(e.target.value)}
            />
          </FormControl>
          <FormControl mt={4} isRequired>
            <FormLabel fontSize="sm">{t.diagnosis}</FormLabel>
            <Textarea
              bg="white"
              value={diagnosis}
              onChange={(e) => setDiagnosis(e.target.value)}
            />
          </FormControl>
          <FormControl mt={4}>
            <FormLabel fontSize="sm">{t.prescription}</FormLabel>
            <Textarea
              bg="white"
              value={prescription}
              onChange={(e) => setPrescription(e.target.value)}
            />
          </FormControl>
          <FormControl mt={4}>
            <FormLabel fontSize="sm">{t.allergiesComma}</FormLabel>
            <Input
              bg="white"
              value={visitAllergies}
              onChange={(e) => setVisitAllergies(e.target.value)}
            />
          </FormControl>
          <FormControl mt={4}>
            <FormLabel fontSize="sm">{t.followUp}</FormLabel>
            <Textarea
              bg="white"
              value={followUp}
              onChange={(e) => setFollowUp(e.target.value)}
            />
          </FormControl>

          <Box mt={4} p={4} bg={omniColors.surfaceLightMuted} borderRadius="12px">
            <Checkbox
              isChecked={voiceConsent}
              onChange={(e) => setVoiceConsent(e.target.checked)}
              colorScheme="teal"
            >
              <Text fontSize="sm">{t.voiceConsent}</Text>
            </Checkbox>
            <FormControl mt={3}>
              <FormLabel fontSize="xs">{t.voiceAttach}</FormLabel>
              <Input
                type="file"
                accept="audio/*"
                bg="white"
                p={1}
                onChange={(e) => setVoiceBlob(e.target.files?.[0] ?? null)}
              />
            </FormControl>
          </Box>

          <Button
            mt={6}
            type="submit"
            bg={omniColors.accentTeal}
            color="white"
            _hover={{ bg: omniColors.accentTealBright }}
          >
            {t.saveVisitOffline}
          </Button>
        </Box>
      )}
    </Box>
  )
}
