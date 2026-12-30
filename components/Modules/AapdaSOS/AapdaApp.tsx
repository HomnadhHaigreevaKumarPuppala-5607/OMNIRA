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
  Link,
  Select,
  SimpleGrid,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdCall,
  MdCloudDownload,
  MdEmergency,
  MdMyLocation,
  MdSms,
  MdSync,
} from 'react-icons/md'
import type { OmniLang } from '@/i18n/strings'
import { omniColors } from '@/styles/omniTokens'
import { OnlineStatusBadge } from '@/components/Omni/OmniWidgets'
import {
  buildSmsShareBody,
  type CommunityIncidentReport,
  type EmergencyContactRecord,
  type SosCategory,
  type SosEventRecord,
  type SosLocationSnapshot,
} from '@/lib/aapdaDomain'
import type { DisasterAlertResponse } from '@/lib/aapdaAlertsAndStore'
import type { AapdaRagResult } from '@/lib/aapdaRag'
import {
  deleteEmergencyContactOffline,
  getAapdaDb,
  getEmergencyContactsOffline,
  getFamilyPlanOffline,
  getSosEventsOffline,
  saveAapdaPackOffline,
  saveEmergencyContactOffline,
  saveFamilyPlanOffline,
  searchAapdaGuidesOffline,
  syncAapdaQueueOffline,
  triggerSosEventOffline,
  updateSosStateOffline,
  type AapdaKnowledgePack,
  type FamilySafetyPlan,
} from '@/offline/aapdaDb'

export default function AapdaApp({
  lang,
  isOnline,
}: {
  lang: OmniLang
  isOnline: boolean
}) {
  const toast = useToast()
  const isTe = lang === 'te'

  const [pack, setPack] = useState<AapdaKnowledgePack | null>(null)
  const [contacts, setContacts] = useState<EmergencyContactRecord[]>([])
  const [sosEvents, setSosEvents] = useState<SosEventRecord[]>([])
  const [familyPlan, setFamilyPlan] = useState<FamilySafetyPlan | null>(null)

  // SOS Trigger state
  const [sosCategory, setSosCategory] = useState<SosCategory>('flood')
  const [sosNotes, setSosNotes] = useState('')
  const [manualLandmark, setManualLandmark] = useState('')
  const [locationConsent, setLocationConsent] = useState(true)
  const [gpsLocation, setGpsLocation] = useState<SosLocationSnapshot>({
    mode: 'manual_landmark',
    latitude: null,
    longitude: null,
    accuracyMeters: null,
    capturedAt: null,
    manualLandmark: '',
    consentForSharing: true,
  })

  // Contact form
  const [cName, setCName] = useState('')
  const [cPhone, setCPhone] = useState('')
  const [cRel, setCRel] = useState('Family')
  const [cPerm, setCPerm] = useState(false)

  // Family plan form
  const [meetingPoint, setMeetingPoint] = useState('')
  const [evacDest, setEvacDest] = useState('')

  // Alerts, Guides, Reports, RAG
  const [alerts, setAlerts] = useState<DisasterAlertResponse | null>(null)
  const [guideQuery, setGuideQuery] = useState('')
  const [guides, setGuides] = useState<any[]>([])
  const [reports, setReports] = useState<CommunityIncidentReport[]>([])
  const [repArea, setRepArea] = useState('')
  const [repDesc, setRepDesc] = useState('')
  const [ragQuery, setRagQuery] = useState('')
  const [ragResult, setRagResult] = useState<AapdaRagResult | null>(null)

  const refreshLocal = useCallback(async () => {
    const [cts, evs, fp, db] = await Promise.all([
      getEmergencyContactsOffline(),
      getSosEventsOffline(),
      getFamilyPlanOffline(),
      Promise.resolve(getAapdaDb()),
    ])
    setContacts(cts)
    setSosEvents(evs)
    setFamilyPlan(fp)
    if (fp) {
      setMeetingPoint(fp.meetingPoint)
      setEvacDest(fp.evacuationDestination)
    }
    const packs = await db.disasterPacks.toArray()
    const currentPack = packs[0] ?? null
    setPack(currentPack)
    if (currentPack) {
      setGuides(await searchAapdaGuidesOffline('', lang))
    }
  }, [lang])

  useEffect(() => {
    refreshLocal()
  }, [refreshLocal])

  const captureLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast({
        status: 'warning',
        title: 'GPS unavailable; use manual landmark below.',
      })
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLocation({
          mode: 'gps_current',
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          capturedAt: new Date().toISOString(),
          manualLandmark,
          consentForSharing: locationConsent,
        })
        toast({ status: 'success', title: 'Current GPS coordinates captured' })
      },
      () => {
        toast({
          status: 'warning',
          title: 'Location permission denied or unavailable; enter manual landmark.',
        })
      },
      { enableHighAccuracy: true, timeout: 6000 },
    )
  }

  const handleTriggerSos = async () => {
    const locSnapshot: SosLocationSnapshot = {
      ...gpsLocation,
      manualLandmark,
      consentForSharing: locationConsent,
    }
    const ev = await triggerSosEventOffline({
      userId: 'omni-user-local',
      category: sosCategory,
      notes: sosNotes,
      location: locSnapshot,
    })
    setSosNotes('')
    await refreshLocal()
    toast({
      status: 'error',
      title: `SOS Created Locally (${ev.state}) — Use Call/SMS buttons below`,
      duration: 5000,
    })
  }

  return (
    <Box maxW="1040px" mx="auto">
      <Flex
        justify="space-between"
        align={['flex-start', 'center']}
        direction={['column', 'row']}
        gap={4}
        mb={5}
        p={5}
        bg={omniColors.bgNavyElevated}
        borderRadius="16px"
        border={`1px solid ${omniColors.statusDanger}`}
      >
        <HStack spacing={3}>
          <Flex
            w="44px"
            h="44px"
            borderRadius="12px"
            bg={`${omniColors.statusDanger}22`}
            color={omniColors.statusDanger}
            align="center"
            justify="center"
          >
            <MdEmergency size="24px" />
          </Flex>
          <Box>
            <Heading size="md" color={omniColors.textOnDark}>
              {isTe ? 'ఆపదSOS — విపత్తు & అత్యవసర సహాయం' : 'AapdaSOS — Disaster & Emergency Response'}
            </Heading>
            <Text fontSize="xs" color={omniColors.textMutedDark}>
              Instant local SOS (never waits for AI, blockchain, or cloud sync)
            </Text>
          </Box>
        </HStack>

        <HStack spacing={2.5} flexWrap="wrap">
          <OnlineStatusBadge isOnline={isOnline} lang={lang} />
          <Button
            size="xs"
            leftIcon={<MdCloudDownload />}
            bg={omniColors.accentTeal}
            color="white"
            onClick={async () => {
              if (!isOnline) {
                toast({ status: 'warning', title: 'Offline: using cached pack.' })
                return
              }
              const r = await fetch('/api/v1/aapda/pack')
              const d = await r.json()
              if (r.ok && d.pack) {
                await saveAapdaPackOffline(d.pack)
                await refreshLocal()
                toast({ status: 'success', title: 'Offline disaster pack saved' })
              }
            }}
          >
            {pack ? 'Update Offline Pack' : 'Download Offline Pack'}
          </Button>
          <Button
            size="xs"
            leftIcon={<MdSync />}
            variant="outline"
            color={omniColors.textOnDark}
            onClick={async () => {
              if (!isOnline) {
                toast({ status: 'warning', title: 'Offline: SOS events queued safely.' })
                return
              }
              const res = await syncAapdaQueueOffline({ userId: 'omni-user-local' })
              await refreshLocal()
              toast({ status: 'success', title: `Synced ${res.synced} SOS event(s)` })
            }}
          >
            Sync SOS Queue
          </Button>
        </HStack>
      </Flex>

      <Tabs variant="soft-rounded" colorScheme="red">
        <TabList flexWrap="wrap" gap={2} mb={4}>
          <Tab color="white">SOS & Helplines</Tab>
          <Tab color="white">Contacts & Family Plan</Tab>
          <Tab color="white">Alerts & Shelters</Tab>
          <Tab color="white">Offline Guides & AI</Tab>
          <Tab color="white">Community Reports</Tab>
        </TabList>

        <TabPanels>
          {/* 1. SOS */}
          <TabPanel p={0}>
            <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={6} borderRadius="16px">
              <Heading size="sm" mb={3}>Trigger Local Emergency SOS</Heading>
              <SimpleGrid columns={[1, 2]} spacing={3} mb={3}>
                <FormControl>
                  <FormLabel fontSize="xs">Emergency Category</FormLabel>
                  <Select bg="white" value={sosCategory} onChange={(e) => setSosCategory(e.target.value as SosCategory)}>
                    <option value="medical">Medical Emergency</option>
                    <option value="flood">Flood</option>
                    <option value="cyclone">Cyclone</option>
                    <option value="fire">Fire</option>
                    <option value="road_accident">Road Accident</option>
                    <option value="earthquake">Earthquake</option>
                    <option value="landslide">Landslide</option>
                    <option value="other">Other</option>
                  </Select>
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Manual Landmark / Address (Fallback)</FormLabel>
                  <Input bg="white" value={manualLandmark} onChange={(e) => setManualLandmark(e.target.value)} placeholder="Near school, village..." />
                </FormControl>
              </SimpleGrid>
              <Textarea bg="white" mb={3} value={sosNotes} onChange={(e) => setSosNotes(e.target.value)} placeholder="Brief emergency details..." />
              <HStack mb={4} flexWrap="wrap">
                <Button size="sm" leftIcon={<MdMyLocation />} onClick={captureLocation}>Capture GPS</Button>
                <Checkbox isChecked={locationConsent} onChange={(e) => setLocationConsent(e.target.checked)}>
                  <Text fontSize="xs">Consent to share location with emergency contacts</Text>
                </Checkbox>
              </HStack>

              <HStack spacing={3} flexWrap="wrap" mb={5}>
                <Button size="lg" bg={omniColors.statusDanger} color="white" _hover={{ bg: '#B91C1C' }} onClick={handleTriggerSos}>
                  CREATE LOCAL SOS EVENT
                </Button>
                <Button as={Link} href="tel:112" size="lg" leftIcon={<MdCall />} colorScheme="teal">
                  Call 112 (Emergency)
                </Button>
                <Button as={Link} href="tel:108" size="lg" leftIcon={<MdCall />} variant="outline">
                  Call 108 (Ambulance)
                </Button>
              </HStack>

              <Divider my={4} />
              <Heading size="xs" mb={3}>SOS Event History ({sosEvents.length})</Heading>
              <VStack align="stretch" spacing={3}>
                {sosEvents.map((ev) => {
                  const smsBody = buildSmsShareBody({
                    category: ev.category,
                    location: ev.location,
                    senderLabel: 'ZeroAI Omni User',
                  })
                  return (
                    <Box key={ev.id} p={3.5} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
                      <Flex justify="space-between" flexWrap="wrap" gap={2}>
                        <Text fontSize="xs" fontWeight="700">
                          {ev.category.toUpperCase()} • {ev.createdAt}
                        </Text>
                        <HStack>
                          <Badge colorScheme="red">{ev.state}</Badge>
                          <Badge colorScheme="orange">Sync: {ev.syncStatus}</Badge>
                        </HStack>
                      </Flex>
                      <Text fontSize="xs" mt={1}>
                        Location: {ev.location.mode} ({ev.location.manualLandmark || `${ev.location.latitude ?? '—'}, ${ev.location.longitude ?? '—'}`})
                      </Text>
                      <HStack mt={2} flexWrap="wrap" spacing={2}>
                        {contacts.filter((c) => c.active).map((c) => (
                          <Button
                            key={c.id}
                            as={Link}
                            href={`sms:${c.phone}?body=${encodeURIComponent(smsBody)}`}
                            size="xs"
                            leftIcon={<MdSms />}
                            colorScheme="blue"
                            onClick={() => updateSosStateOffline(ev.id, 'notification_attempted').then(refreshLocal)}
                          >
                            SMS {c.name}
                          </Button>
                        ))}
                        {ev.state !== 'resolved' && (
                          <Button size="xs" variant="outline" onClick={() => updateSosStateOffline(ev.id, 'resolved').then(refreshLocal)}>
                            Mark Resolved
                          </Button>
                        )}
                      </HStack>
                    </Box>
                  )
                })}
              </VStack>
            </Box>
          </TabPanel>

          {/* 2. CONTACTS & FAMILY PLAN */}
          <TabPanel p={0}>
            <SimpleGrid columns={[1, 2]} spacing={4}>
              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Emergency Contacts ({contacts.length})</Heading>
                <VStack spacing={2} align="stretch" mb={3}>
                  <Input bg="white" placeholder="Contact Name" value={cName} onChange={(e) => setCName(e.target.value)} />
                  <Input bg="white" placeholder="Phone (+91...)" value={cPhone} onChange={(e) => setCPhone(e.target.value)} />
                  <Input bg="white" placeholder="Relationship" value={cRel} onChange={(e) => setCRel(e.target.value)} />
                  <Checkbox isChecked={cPerm} onChange={(e) => setCPerm(e.target.checked)}>
                    <Text fontSize="xs">Explicit permission granted to notify this contact</Text>
                  </Checkbox>
                  <Button
                    size="sm"
                    bg={omniColors.accentTeal}
                    color="white"
                    onClick={async () => {
                      try {
                        await saveEmergencyContactOffline({
                          name: cName,
                          phone: cPhone,
                          relationship: cRel,
                          preferredMethod: 'both',
                          priority: contacts.length + 1,
                          active: true,
                          userPermissionGranted: cPerm,
                        })
                        setCName(''); setCPhone(''); setCPerm(false)
                        await refreshLocal()
                      } catch (err: unknown) {
                        toast({ status: 'error', title: err instanceof Error ? err.message : 'Invalid contact' })
                      }
                    }}
                  >
                    Save Contact
                  </Button>
                </VStack>
                {contacts.map((c) => (
                  <Flex key={c.id} justify="space-between" p={2} bg="white" borderRadius="8px" mb={1.5} fontSize="xs">
                    <Text>{c.name} ({c.phone})</Text>
                    <Button size="xs" colorScheme="red" variant="ghost" onClick={() => deleteEmergencyContactOffline(c.id).then(refreshLocal)}>Delete</Button>
                  </Flex>
                ))}
              </Box>

              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Family Evacuation & Safety Plan</Heading>
                <VStack spacing={2} align="stretch">
                  <Input bg="white" placeholder="Family Meeting Point" value={meetingPoint} onChange={(e) => setMeetingPoint(e.target.value)} />
                  <Input bg="white" placeholder="Preferred Evacuation Shelter / Destination" value={evacDest} onChange={(e) => setEvacDest(e.target.value)} />
                  <Button
                    size="sm"
                    colorScheme="blue"
                    onClick={async () => {
                      await saveFamilyPlanOffline({
                        meetingPoint,
                        evacuationDestination: evacDest,
                        householdMembers: [],
                        suppliesChecklist: [
                          { label: 'Drinking water (3 days)', checked: true },
                          { label: 'Torch & spare batteries', checked: true },
                        ],
                        documentsChecklist: [
                          { label: 'Waterproof ID & medical cards', checked: true },
                        ],
                        savedDirectionsNote: 'Follow verified local authority evacuation routes.',
                      })
                      await refreshLocal()
                      toast({ status: 'success', title: 'Family safety plan saved offline' })
                    }}
                  >
                    Save Safety Plan Offline
                  </Button>
                  {familyPlan && (
                    <Text fontSize="xs" mt={2}>Saved: {familyPlan.meetingPoint} → {familyPlan.evacuationDestination} ({familyPlan.updatedAt})</Text>
                  )}
                </VStack>
              </Box>
            </SimpleGrid>
          </TabPanel>

          {/* 3. ALERTS & SHELTERS */}
          <TabPanel p={0}>
            <SimpleGrid columns={[1, 2]} spacing={4}>
              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Official Disaster Alerts</Heading>
                <Button
                  size="sm"
                  colorScheme="blue"
                  onClick={async () => {
                    const r = await fetch('/api/v1/aapda/alerts')
                    const d = await r.json()
                    setAlerts(d)
                  }}
                >
                  Check Official Alert Feed
                </Button>
                {alerts && (
                  <Box mt={3} fontSize="xs">
                    <Badge>{alerts.status}</Badge>
                    {alerts.staleWarning && <Alert status="warning" mt={2}><AlertIcon />{alerts.staleWarning}</Alert>}
                  </Box>
                )}
              </Box>
              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Verified Emergency Directory</Heading>
                {(pack?.verifiedResources || []).map((r: any) => (
                  <Box key={r.id} p={2.5} bg="white" borderRadius="8px" mb={2} fontSize="xs">
                    <strong>{r.name}</strong> — Tel: {r.phone} <Badge colorScheme="teal">{r.verificationStatus}</Badge>
                    <Text color={omniColors.textMutedLight}>Source: {r.source} (Verified {r.lastVerifiedDate})</Text>
                  </Box>
                ))}
              </Box>
            </SimpleGrid>
          </TabPanel>

          {/* 4. OFFLINE GUIDES & AI */}
          <TabPanel p={0}>
            <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
              <Heading size="sm" mb={2}>Offline Safety Guides ({guides.length})</Heading>
              <Input
                bg="white"
                mb={3}
                placeholder="Search offline safety guides (flood, cyclone, fire, earthquake)..."
                value={guideQuery}
                onChange={async (e) => {
                  setGuideQuery(e.target.value)
                  setGuides(await searchAapdaGuidesOffline(e.target.value, lang))
                }}
              />
              {guides.map((g) => (
                <Box key={g.id} p={3} bg="white" borderRadius="8px" mb={2} fontSize="xs">
                  <strong>{g.title}</strong> ({g.source})
                  <Text mt={1}>{g.instructions}</Text>
                </Box>
              ))}
              <Divider my={4} />
              <Heading size="xs" mb={2}>AapdaSOS Preparedness AI Assistant</Heading>
              <HStack>
                <Input bg="white" value={ragQuery} onChange={(e) => setRagQuery(e.target.value)} placeholder="Ask preparedness question..." />
                <Button
                  size="sm"
                  colorScheme="blue"
                  onClick={async () => {
                    if (!isOnline) {
                      const local = await searchAapdaGuidesOffline(ragQuery, lang)
                      setRagResult({
                        aiStatus: 'offline_curated_fallback',
                        lang,
                        answer: local.map((x) => `• ${x.title}: ${x.instructions}`).join('\n') || 'Call 112 in emergency.',
                        citations: local.map((x) => ({ guideId: x.id, title: x.title, source: x.source, lastReviewedDate: x.lastReviewedDate, lang: x.lang })),
                        immediateSafetyLine: 'Call 112 in immediate danger.',
                      })
                      return
                    }
                    const r = await fetch('/api/v1/aapda/rag', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ query: ragQuery, lang }),
                    })
                    const d = await r.json()
                    if (d.ok) setRagResult(d)
                  }}
                >
                  Ask
                </Button>
              </HStack>
              {ragResult && (
                <Box mt={3} p={3} bg="white" borderRadius="8px" fontSize="xs">
                  <Badge colorScheme="purple">{ragResult.aiStatus}</Badge>
                  <Text mt={1} fontWeight="700" color="red.600">{ragResult.immediateSafetyLine}</Text>
                  <Text mt={1} whiteSpace="pre-wrap">{ragResult.answer}</Text>
                </Box>
              )}
            </Box>
          </TabPanel>

          {/* 5. COMMUNITY REPORTS */}
          <TabPanel p={0}>
            <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
              <Heading size="sm" mb={3}>Community Incident Reports (Moderated)</Heading>
              <SimpleGrid columns={[1, 2]} spacing={2} mb={2}>
                <Input bg="white" placeholder="Approximate Area / Landmark" value={repArea} onChange={(e) => setRepArea(e.target.value)} />
                <Input bg="white" placeholder="Incident Description (e.g. Flooded road)" value={repDesc} onChange={(e) => setRepDesc(e.target.value)} />
              </SimpleGrid>
              <HStack mb={4}>
                <Button
                  size="sm"
                  bg={omniColors.accentTeal}
                  color="white"
                  onClick={async () => {
                    const r = await fetch('/api/v1/aapda/reports', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ category: 'flooded_road', approximateArea: repArea, description: repDesc }),
                    })
                    const d = await r.json()
                    if (r.ok && d.ok) {
                      setRepArea(''); setRepDesc('')
                      const listR = await fetch('/api/v1/aapda/reports')
                      const listD = await listR.json()
                      setReports(listD.reports || [])
                    } else {
                      toast({ status: 'error', title: d.error?.message || 'Report failed' })
                    }
                  }}
                >
                  Submit Report
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const listR = await fetch('/api/v1/aapda/reports')
                    const listD = await listR.json()
                    setReports(listD.reports || [])
                  }}
                >
                  Refresh Reports
                </Button>
              </HStack>
              {reports.map((rep) => (
                <Box key={rep.id} p={2.5} bg="white" borderRadius="8px" mb={2} fontSize="xs">
                  <strong>{rep.category}</strong> • {rep.approximateArea} — <Badge>{rep.status}</Badge>
                  <Text>{rep.description}</Text>
                </Box>
              ))}
            </Box>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </Box>
  )
}
