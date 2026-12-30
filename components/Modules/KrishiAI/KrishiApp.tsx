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
import { MdAgriculture, MdCloudDownload, MdSync } from 'react-icons/md'
import type { OmniLang } from '@/i18n/strings'
import { omniColors } from '@/styles/omniTokens'
import { OnlineStatusBadge } from '@/components/Omni/OmniWidgets'
import {
  assessSoilHealth,
  recommendCropsFromDataset,
  searchPestsOffline,
  type CropRecommendationResult,
  type SoilAssessmentResult,
} from '@/lib/krishiDomain'
import type { KrishiKnowledgePack } from '@/lib/krishiDatasetPipeline'
import type { MarketPriceResponse, WeatherSnapshot } from '@/lib/krishiWeatherMarket'
import type { KrishiRagResponse } from '@/lib/nemotronRag'
import {
  addFarmActivityOffline,
  createFarmOffline,
  getFarmActivitiesOffline,
  getFarmerProfilesOffline,
  getFarmsOffline,
  getKrishiSyncQueueOffline,
  getLatestKnowledgePackOffline,
  saveFarmerProfileOffline,
  saveKnowledgePackOffline,
  searchOfflineKnowledgeDocs,
  syncKrishiQueueOffline,
  type FarmActivityRecord,
  type FarmActivityType,
  type FarmerProfileRecord,
  type FarmRecord,
} from '@/offline/krishiDb'

export default function KrishiApp({
  lang,
  isOnline,
}: {
  lang: OmniLang
  isOnline: boolean
}) {
  const toast = useToast()
  const isTe = lang === 'te'

  const [pack, setPack] = useState<KrishiKnowledgePack | null>(null)
  const [profiles, setProfiles] = useState<FarmerProfileRecord[]>([])
  const [farms, setFarms] = useState<FarmRecord[]>([])
  const [activities, setActivities] = useState<FarmActivityRecord[]>([])
  const [pendingSync, setPendingSync] = useState(0)

  // Farmer profile form
  const [farmerName, setFarmerName] = useState('')
  const [stateName, setStateName] = useState('Andhra Pradesh')
  const [district, setDistrict] = useState('Guntur')
  const [mandal, setMandal] = useState('Tenali')
  const [village, setVillage] = useState('')
  const [landArea, setLandArea] = useState('2.5')
  const [soilType, setSoilType] = useState('black_cotton')
  const [irrigation, setIrrigation] = useState(true)
  const [waterSource, setWaterSource] = useState('Canal')
  const [season, setSeason] = useState<'kharif' | 'rabi' | 'zaid'>('kharif')

  // Crop & Soil
  const [waterAvail, setWaterAvail] = useState<'low' | 'medium' | 'high'>('medium')
  const [recommendations, setRecommendations] = useState<CropRecommendationResult[]>([])
  const [soilPh, setSoilPh] = useState('')
  const [soilOc, setSoilOc] = useState('')
  const [soilResult, setSoilResult] = useState<SoilAssessmentResult | null>(null)

  // Pests & Offline docs
  const [pestQuery, setPestQuery] = useState('')
  const [pestResults, setPestResults] = useState<any[]>([])

  // Weather & Market
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null)
  const [market, setMarket] = useState<MarketPriceResponse | null>(null)

  // Farm Diary
  const [farmName, setFarmName] = useState('Home Plot')
  const [actCrop, setActCrop] = useState('Paddy')
  const [actType, setActType] = useState<FarmActivityType>('sowing')
  const [actDetails, setActDetails] = useState('')

  // RAG Assistant
  const [ragQuestion, setRagQuestion] = useState('')
  const [ragAnswer, setRagAnswer] = useState<KrishiRagResponse | null>(null)

  const refreshLocal = useCallback(async () => {
    const [p, profs, fms, acts, q] = await Promise.all([
      getLatestKnowledgePackOffline(),
      getFarmerProfilesOffline(),
      getFarmsOffline(),
      getFarmActivitiesOffline(),
      getKrishiSyncQueueOffline(),
    ])
    setPack(p)
    setProfiles(profs)
    setFarms(fms)
    setActivities(acts)
    setPendingSync(q.filter((i) => i.syncStatus !== 'synced').length)
    if (p) {
      setPestResults(searchPestsOffline({ query: '', pests: p.pests }))
    }
  }, [])

  useEffect(() => {
    refreshLocal()
  }, [refreshLocal])

  const handleDownloadPack = async () => {
    if (!isOnline) {
      toast({ status: 'warning', title: 'Offline: using locally cached pack.' })
      return
    }
    const resp = await fetch('/api/v1/krishi/pack')
    const data = await resp.json()
    if (resp.ok && data.pack) {
      await saveKnowledgePackOffline(data.pack)
      await refreshLocal()
      toast({
        status: 'success',
        title: `Downloaded ${data.pack.packId} (v${data.pack.version})`,
      })
    }
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await saveFarmerProfileOffline({
        farmerName,
        preferredLang: lang,
        state: stateName,
        district,
        mandal,
        village,
        landArea: Number(landArea) || 1,
        landUnit: 'acres',
        soilType,
        irrigationAvailable: irrigation,
        waterSource,
        previousCrops: ['Paddy'],
        preferredCrops: ['Paddy', 'Cotton'],
        farmingSeason: season,
      })
      await refreshLocal()
      toast({ status: 'success', title: 'Farmer profile saved locally' })
    } catch (err: unknown) {
      toast({
        status: 'error',
        title: err instanceof Error ? err.message : 'Save failed',
      })
    }
  }

  const handleRecommend = () => {
    if (!pack) {
      toast({ status: 'warning', title: 'Download the offline knowledge pack first.' })
      return
    }
    const recs = recommendCropsFromDataset(
      {
        region: stateName,
        season,
        soilType,
        waterAvailability: waterAvail,
        landArea: Number(landArea) || 1,
      },
      pack.crops,
    )
    setRecommendations(recs)
  }

  const handleSoilAssess = () => {
    const res = assessSoilHealth({
      ph: soilPh ? Number(soilPh) : null,
      organicCarbonPct: soilOc ? Number(soilOc) : null,
      texture: soilType,
    })
    setSoilResult(res)
  }

  const handleFetchWeather = async () => {
    if (!isOnline) {
      toast({ status: 'warning', title: 'Offline: live weather unavailable.' })
      return
    }
    const resp = await fetch(
      `/api/v1/krishi/weather?lat=16.3067&lon=80.4365&label=${encodeURIComponent(
        `${district}, ${stateName}`,
      )}`,
    )
    const data = await resp.json()
    if (data.weather) setWeather(data.weather)
  }

  const handleFetchMarket = async () => {
    if (!isOnline) {
      toast({ status: 'warning', title: 'Offline: live mandi feed unavailable.' })
      return
    }
    const resp = await fetch('/api/v1/krishi/market')
    const data = await resp.json()
    if (data.market) setMarket(data.market)
  }

  const handleAskRag = async () => {
    if (!ragQuestion.trim()) return
    if (!isOnline) {
      const docs = await searchOfflineKnowledgeDocs(ragQuestion, lang)
      setRagAnswer({
        aiStatus: 'offline_curated_fallback',
        lang,
        answer:
          docs.length > 0
            ? docs.map((d) => `• ${d.title}: ${d.content}`).join('\n')
            : 'Offline: no matching entry found in downloaded pack.',
        citations: docs.map((d) => ({
          docId: d.id,
          title: d.title,
          source: d.source,
          lastReviewedDate: d.lastReviewedDate,
          lang: d.lang,
        })),
        confidence: docs.length > 0 ? 'medium' : 'low',
        escalateToExpert: /pesticide|chemical|spray|మందు/i.test(ragQuestion),
        disclaimer: 'Offline curated knowledge only (online Nemotron AI not called).',
      })
      return
    }
    const resp = await fetch('/api/v1/krishi/rag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: ragQuestion,
        lang,
        season,
        region: stateName,
      }),
    })
    const data = await resp.json()
    if (resp.ok && data.ok) setRagAnswer(data)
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
        border={`1px solid ${omniColors.bgNavyBorder}`}
      >
        <HStack spacing={3}>
          <Flex
            w="44px"
            h="44px"
            borderRadius="12px"
            bg={`${omniColors.accentTeal}22`}
            color={omniColors.accentTealBright}
            align="center"
            justify="center"
          >
            <MdAgriculture size="24px" />
          </Flex>
          <Box>
            <Heading size="md" color={omniColors.textOnDark}>
              {isTe ? 'కృషిAI — వ్యవసాయ సహాయకుడు' : 'KrishiAI — Agriculture Intelligence'}
            </Heading>
            <Text fontSize="xs" color={omniColors.textMutedDark}>
              {pack
                ? `Offline Pack: ${pack.packId} v${pack.version} (${pack.knowledgeDocs.length} docs)`
                : 'No offline pack downloaded yet'}
            </Text>
          </Box>
        </HStack>

        <HStack spacing={2.5} flexWrap="wrap">
          <OnlineStatusBadge isOnline={isOnline} lang={lang} />
          <Badge colorScheme="orange">Pending Sync: {pendingSync}</Badge>
          <Button
            size="xs"
            leftIcon={<MdCloudDownload />}
            bg={omniColors.accentTeal}
            color="white"
            onClick={handleDownloadPack}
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
                toast({ status: 'warning', title: 'Offline: sync queued locally.' })
                return
              }
              const res = await syncKrishiQueueOffline({
                farmerAuthId: profiles[0]?.id || 'demo-farmer-01',
              })
              await refreshLocal()
              toast({ status: 'success', title: `Synced ${res.synced} item(s)` })
            }}
          >
            Sync
          </Button>
        </HStack>
      </Flex>

      <Tabs variant="soft-rounded" colorScheme="teal">
        <TabList flexWrap="wrap" gap={2} mb={4}>
          <Tab color="white">Profile</Tab>
          <Tab color="white">Crops & Soil</Tab>
          <Tab color="white">Pests & IPM</Tab>
          <Tab color="white">Weather & Market</Tab>
          <Tab color="white">Farm Diary</Tab>
          <Tab color="white">AI & Schemes</Tab>
        </TabList>

        <TabPanels>
          {/* 1. FARMER PROFILE */}
          <TabPanel p={0}>
            <Box
              as="form"
              onSubmit={handleSaveProfile}
              bg={omniColors.surfaceLight}
              color={omniColors.textOnLight}
              p={6}
              borderRadius="16px"
            >
              <Heading size="sm" mb={4}>
                Farmer Profile ({profiles.length} saved locally)
              </Heading>
              <SimpleGrid columns={[1, 2, 3]} spacing={3}>
                <FormControl isRequired>
                  <FormLabel fontSize="xs">Farmer Name</FormLabel>
                  <Input bg="white" value={farmerName} onChange={(e) => setFarmerName(e.target.value)} />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="xs">State</FormLabel>
                  <Input bg="white" value={stateName} onChange={(e) => setStateName(e.target.value)} />
                </FormControl>
                <FormControl isRequired>
                  <FormLabel fontSize="xs">District</FormLabel>
                  <Input bg="white" value={district} onChange={(e) => setDistrict(e.target.value)} />
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Mandal</FormLabel>
                  <Input bg="white" value={mandal} onChange={(e) => setMandal(e.target.value)} />
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Village</FormLabel>
                  <Input bg="white" value={village} onChange={(e) => setVillage(e.target.value)} />
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Land Area (Acres)</FormLabel>
                  <Input bg="white" type="number" step="0.1" value={landArea} onChange={(e) => setLandArea(e.target.value)} />
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Soil Type</FormLabel>
                  <Select bg="white" value={soilType} onChange={(e) => setSoilType(e.target.value)}>
                    <option value="black_cotton">Black Cotton</option>
                    <option value="clay_loam">Clay Loam</option>
                    <option value="red_soil">Red Soil</option>
                    <option value="sandy_loam">Sandy Loam</option>
                    <option value="alluvial">Alluvial</option>
                  </Select>
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Water Source</FormLabel>
                  <Input bg="white" value={waterSource} onChange={(e) => setWaterSource(e.target.value)} />
                </FormControl>
                <FormControl>
                  <FormLabel fontSize="xs">Season</FormLabel>
                  <Select bg="white" value={season} onChange={(e) => setSeason(e.target.value as any)}>
                    <option value="kharif">Kharif</option>
                    <option value="rabi">Rabi</option>
                    <option value="zaid">Zaid</option>
                  </Select>
                </FormControl>
              </SimpleGrid>
              <Checkbox mt={3} isChecked={irrigation} onChange={(e) => setIrrigation(e.target.checked)}>
                Irrigation Available
              </Checkbox>
              <Box mt={4}>
                <Button type="submit" bg={omniColors.accentTeal} color="white">
                  Save Farmer Profile Offline
                </Button>
              </Box>
            </Box>
          </TabPanel>

          {/* 2. CROPS & SOIL */}
          <TabPanel p={0}>
            <SimpleGrid columns={[1, 2]} spacing={4}>
              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Crop Recommendation</Heading>
                <Select bg="white" mb={3} value={waterAvail} onChange={(e) => setWaterAvail(e.target.value as any)}>
                  <option value="low">Low Water</option>
                  <option value="medium">Medium Water</option>
                  <option value="high">High Water</option>
                </Select>
                <Button size="sm" bg={omniColors.accentTeal} color="white" onClick={handleRecommend}>
                  Recommend Crops
                </Button>
                <VStack align="stretch" spacing={2} mt={3}>
                  {recommendations.map((r) => (
                    <Box key={r.cropId} p={3} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
                      <Text fontWeight="700" fontSize="sm">{isTe ? r.nameTe : r.nameEn} ({r.confidence})</Text>
                      <Text fontSize="xs">{r.soilCompatibility} • {r.expectedDurationDays} days</Text>
                      <Text fontSize="xs" mt={1}>{isTe ? r.precautionsTe : r.precautionsEn}</Text>
                      <Text fontSize="2xs" color={omniColors.textMutedLight} mt={1}>
                        Source: {r.source} • {r.disclaimer}
                      </Text>
                    </Box>
                  ))}
                </VStack>
              </Box>

              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Soil Health Intelligence</Heading>
                <SimpleGrid columns={2} spacing={2} mb={3}>
                  <Input bg="white" placeholder="Soil pH (e.g. 6.8)" value={soilPh} onChange={(e) => setSoilPh(e.target.value)} />
                  <Input bg="white" placeholder="Organic Carbon %" value={soilOc} onChange={(e) => setSoilOc(e.target.value)} />
                </SimpleGrid>
                <Button size="sm" colorScheme="blue" onClick={handleSoilAssess}>
                  Interpret Soil Health
                </Button>
                {soilResult && (
                  <Box mt={3} p={3} bg="white" borderRadius="10px" fontSize="xs">
                    {soilResult.warnings.map((w, i) => (
                      <Alert key={i} status="warning" mb={2} borderRadius="8px"><AlertIcon />{w}</Alert>
                    ))}
                    {soilResult.interpretations.map((t, i) => (
                      <Text key={i}>• {t}</Text>
                    ))}
                    <Text mt={2} fontWeight="600">{soilResult.soilTestingRecommendation}</Text>
                  </Box>
                )}
              </Box>
            </SimpleGrid>
          </TabPanel>

          {/* 3. PESTS & IPM */}
          <TabPanel p={0}>
            <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
              <Heading size="sm" mb={3}>Offline Pest & Disease IPM Search</Heading>
              <Input
                bg="white"
                mb={3}
                placeholder="Search symptoms (e.g. yellowing, hopperburn, bollworm)..."
                value={pestQuery}
                onChange={(e) => {
                  setPestQuery(e.target.value)
                  if (pack) {
                    setPestResults(searchPestsOffline({ query: e.target.value, pests: pack.pests }))
                  }
                }}
              />
              <VStack align="stretch" spacing={2}>
                {pestResults.map((p) => (
                  <Box key={p.id} p={3} bg="white" borderRadius="10px" border="1px solid #CBD5E1">
                    <Text fontWeight="700" fontSize="sm">{isTe ? p.nameTe : p.nameEn} ({p.cropNameEn})</Text>
                    <Text fontSize="xs" mt={1}><strong>Symptoms:</strong> {isTe ? p.symptomsTe : p.symptomsEn}</Text>
                    <Text fontSize="xs" mt={1}><strong>IPM:</strong> {isTe ? p.ipmGuidanceTe : p.ipmGuidanceEn}</Text>
                  </Box>
                ))}
              </VStack>
            </Box>
          </TabPanel>

          {/* 4. WEATHER & MARKET */}
          <TabPanel p={0}>
            <SimpleGrid columns={[1, 2]} spacing={4}>
              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Weather Intelligence</Heading>
                <Button size="sm" colorScheme="blue" onClick={handleFetchWeather}>Fetch Weather (Open-Meteo)</Button>
                {weather && (
                  <Box mt={3} p={3} bg="white" borderRadius="10px" fontSize="xs">
                    <Badge>{weather.status}</Badge>
                    <Text mt={1}>Temp: {weather.temperatureC ?? '—'} °C • Humidity: {weather.humidityPct ?? '—'}%</Text>
                    <Text>Provider: {weather.provider} • {weather.fetchedAt}</Text>
                    {weather.staleWarning && <Text color="orange.600">{weather.staleWarning}</Text>}
                  </Box>
                )}
              </Box>
              <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
                <Heading size="sm" mb={3}>Mandi Market Prices</Heading>
                <Button size="sm" colorScheme="teal" onClick={handleFetchMarket}>Fetch Market Prices</Button>
                {market && (
                  <Box mt={3} fontSize="xs">
                    {market.staleWarning && <Alert status="warning" mb={2}><AlertIcon />{market.staleWarning}</Alert>}
                    {market.records.map((m, i) => (
                      <Box key={i} p={2} bg="white" borderRadius="8px" mb={1.5}>
                        <strong>{m.commodity}</strong> ({m.mandiName}) — Modal: ₹{m.modalPriceInr} {m.unit}
                      </Box>
                    ))}
                  </Box>
                )}
              </Box>
            </SimpleGrid>
          </TabPanel>

          {/* 5. FARM DIARY */}
          <TabPanel p={0}>
            <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
              <Heading size="sm" mb={3}>Offline Farm Diary ({farms.length} farms, {activities.length} activities)</Heading>
              <HStack mb={3} flexWrap="wrap">
                <Input bg="white" maxW="200px" value={farmName} onChange={(e) => setFarmName(e.target.value)} />
                <Button
                  size="sm"
                  onClick={async () => {
                    await createFarmOffline({
                      farmerId: profiles[0]?.id || 'demo-farmer-01',
                      farmName,
                      locationLabel: `${district}, ${stateName}`,
                      area: Number(landArea) || 1,
                      unit: 'acres',
                      soilType,
                    })
                    await refreshLocal()
                  }}
                >
                  Add Farm
                </Button>
              </HStack>
              <SimpleGrid columns={[1, 3]} spacing={2} mb={3}>
                <Input bg="white" value={actCrop} onChange={(e) => setActCrop(e.target.value)} placeholder="Crop" />
                <Select bg="white" value={actType} onChange={(e) => setActType(e.target.value as any)}>
                  <option value="sowing">Sowing</option>
                  <option value="irrigation">Irrigation</option>
                  <option value="fertilizer">Fertilizer</option>
                  <option value="pest_observation">Pest Observation</option>
                  <option value="expense">Expense</option>
                  <option value="harvest">Harvest</option>
                </Select>
                <Input bg="white" value={actDetails} onChange={(e) => setActDetails(e.target.value)} placeholder="Details..." />
              </SimpleGrid>
              <Button
                size="sm"
                bg={omniColors.accentTeal}
                color="white"
                onClick={async () => {
                  await addFarmActivityOffline({
                    farmId: farms[0]?.id || 'default-farm',
                    farmerId: profiles[0]?.id || 'demo-farmer-01',
                    cropName: actCrop,
                    activityType: actType,
                    activityDate: new Date().toISOString().slice(0, 10),
                    details: actDetails,
                  })
                  setActDetails('')
                  await refreshLocal()
                }}
              >
                Save Activity Offline
              </Button>
              <Divider my={3} />
              <VStack align="stretch" spacing={2}>
                {activities.slice(0, 8).map((a) => (
                  <Text key={a.id} fontSize="xs">
                    {a.activityDate} • <strong>{a.cropName}</strong> [{a.activityType}] — {a.details} ({a.syncStatus})
                  </Text>
                ))}
              </VStack>
            </Box>
          </TabPanel>

          {/* 6. AI ASSISTANT & SCHEMES */}
          <TabPanel p={0}>
            <Box bg={omniColors.surfaceLight} color={omniColors.textOnLight} p={5} borderRadius="16px">
              <Heading size="sm" mb={3}>KrishiAI Assistant (Nemotron RAG / Offline Curated)</Heading>
              <Textarea
                bg="white"
                mb={2}
                placeholder={isTe ? 'మీ వ్యవసాయ ప్రశ్న అడగండి...' : 'Ask about soil pH, drip irrigation, or pests...'}
                value={ragQuestion}
                onChange={(e) => setRagQuestion(e.target.value)}
              />
              <Button size="sm" bg={omniColors.accentBlue} color="white" onClick={handleAskRag}>
                Ask KrishiAI
              </Button>
              {ragAnswer && (
                <Box mt={3} p={3} bg="white" borderRadius="10px" fontSize="xs">
                  <Badge colorScheme="purple" mb={1}>{ragAnswer.aiStatus}</Badge>
                  <Text whiteSpace="pre-wrap">{ragAnswer.answer}</Text>
                  <Text mt={2} fontWeight="700">Sources:</Text>
                  {ragAnswer.citations.map((c) => (
                    <Text key={c.docId}>• {c.title} ({c.source}, {c.lastReviewedDate})</Text>
                  ))}
                  <Text mt={1} color={omniColors.textMutedLight}>{ragAnswer.disclaimer}</Text>
                </Box>
              )}
              <Divider my={4} />
              <Heading size="xs" mb={2}>Government Schemes & KVK Resources</Heading>
              {(pack?.schemesAndResources || []).map((s: any) => (
                <Text key={s.id} fontSize="xs" mb={1}>
                  • <strong>{isTe ? s.nameTe : s.nameEn}</strong> ({s.region}) — {s.officialSource}
                </Text>
              ))}
            </Box>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </Box>
  )
}
