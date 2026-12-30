import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildKrishiKnowledgePackFromDataset,
  validateKrishiDatasetPayload,
} from '../src/lib/krishiDatasetPipeline.ts'
import {
  assessSoilHealth,
  recommendCropsFromDataset,
  searchPestsOffline,
  validateCropRecommendationInput,
} from '../src/lib/krishiDomain.ts'
import {
  fetchMarketPrices,
  fetchWeatherSnapshot,
} from '../src/lib/krishiWeatherMarket.ts'
import { runKrishiRagQuery } from '../src/lib/nemotronRag.ts'
import {
  addFarmActivityOffline,
  createFarmOffline,
  getFarmActivitiesOffline,
  getFarmerProfilesOffline,
  getKrishiSyncQueueOffline,
  resetKrishiDbForTest,
  saveFarmerProfileOffline,
  saveKnowledgePackOffline,
  searchOfflineKnowledgeDocs,
  syncKrishiQueueOffline,
} from '../src/offline/krishiDb.ts'

test('dataset validation, provenance, and knowledge pack build', async () => {
  const invalid = validateKrishiDatasetPayload({ knowledgeDocs: [] })
  assert.equal(invalid.valid, false)

  const pack = await buildKrishiKnowledgePackFromDataset()
  assert.equal(pack.packId, 'krishi-en-te-v1')
  assert.ok(pack.crops.length >= 4)
  assert.ok(pack.knowledgeDocs.every((d) => d.validationStatus === 'reviewed'))
  assert.match(pack.sha256, /^[0-9a-f]{64}$/)
})

test('crop recommendation validation, soil missing-value warnings, and pest search', async () => {
  const errs = validateCropRecommendationInput({
    region: '',
    season: 'kharif',
    soilType: '',
    waterAvailability: 'medium',
    landArea: 0,
  })
  assert.ok(errs.length >= 3)

  const pack = await buildKrishiKnowledgePackFromDataset()
  const recs = recommendCropsFromDataset(
    {
      region: 'Andhra Pradesh',
      season: 'kharif',
      soilType: 'black_cotton',
      waterAvailability: 'medium',
      landArea: 2.5,
    },
    pack.crops,
  )
  assert.ok(recs.length >= 1)
  assert.ok(recs[0].source.length > 0)

  const soil = assessSoilHealth({ ph: 6.8 })
  assert.ok(soil.missingParameters.includes('Nitrogen (N)'))
  assert.ok(soil.warnings.length >= 1)

  const pests = searchPestsOffline({ query: 'hopperburn', pests: pack.pests })
  assert.equal(pests.length, 1)
  assert.equal(pests[0].id, 'pest-bph-paddy')
})

test('RAG retrieval returns English & Telugu citations and respects offline fallback', async () => {
  const pack = await buildKrishiKnowledgePackFromDataset()

  const enRes = await runKrishiRagQuery({
    query: 'How does soil pH affect crop nutrients?',
    lang: 'en',
    docs: pack.knowledgeDocs,
    isOnline: false,
  })
  assert.equal(enRes.aiStatus, 'offline_curated_fallback')
  assert.ok(enRes.citations.some((c) => c.lang === 'en'))

  const teRes = await runKrishiRagQuery({
    query: 'నేల pH మరియు భూసార పరీక్ష గురించి చెప్పండి',
    lang: 'te',
    docs: pack.knowledgeDocs,
    isOnline: false,
  })
  assert.equal(teRes.lang, 'te')
  assert.ok(teRes.citations.some((c) => c.lang === 'te'))

  const chemEsc = await runKrishiRagQuery({
    query: 'What pesticide dosage should I spray?',
    lang: 'en',
    docs: pack.knowledgeDocs,
    isOnline: false,
  })
  assert.equal(chemEsc.escalateToExpert, true)
})

test('weather API failure falls back to cached/unavailable and market labels sample data', async () => {
  const cached = {
    provider: 'Open-Meteo (Public Forecast API)',
    status: 'live',
    locationLabel: 'Guntur, AP',
    temperatureC: 30,
    humidityPct: 65,
    windKmh: 10,
    precipitationProbPct: 20,
    summary: 'Cached',
    fetchedAt: '2026-12-11T08:00:00.000Z',
    staleWarning: null,
  }
  const fallback = await fetchWeatherSnapshot({
    latitude: 16.3,
    longitude: 80.4,
    locationLabel: 'Guntur, AP',
    cached,
    fetcher: async () => {
      throw new Error('OFFLINE')
    },
  })
  assert.equal(fallback.status, 'cached_stale')
  assert.ok(fallback.staleWarning?.includes('2026-12-11'))

  const market = await fetchMarketPrices({})
  assert.equal(market.status, 'sample_reference')
  assert.ok(market.records.every((r) => r.isSample === true))
})

test('KrishiAI offline DB: farmer profile, farm diary, knowledge search, restart persistence, and sync retry', async () => {
  const pack = await buildKrishiKnowledgePackFromDataset()
  await saveKnowledgePackOffline(pack)

  const profile = await saveFarmerProfileOffline({
    farmerName: 'Venkata Rao (Demo)',
    preferredLang: 'te',
    state: 'Andhra Pradesh',
    district: 'Guntur',
    mandal: 'Tenali',
    village: 'Angalakuduru',
    landArea: 3.0,
    landUnit: 'acres',
    soilType: 'black_cotton',
    irrigationAvailable: true,
    waterSource: 'Canal',
    previousCrops: ['Paddy'],
    preferredCrops: ['Cotton'],
    farmingSeason: 'kharif',
  })

  const farm = await createFarmOffline({
    farmerId: profile.id,
    farmName: 'East Plot',
    locationLabel: 'Tenali',
    area: 3.0,
    unit: 'acres',
    soilType: 'black_cotton',
  })

  await addFarmActivityOffline({
    farmId: farm.id,
    farmerId: profile.id,
    cropName: 'Cotton',
    activityType: 'sowing',
    activityDate: '2026-12-11',
    details: 'Sowed Kharif cotton seed',
  })

  // Simulate app restart offline
  resetKrishiDbForTest()

  const profiles = await getFarmerProfilesOffline()
  assert.equal(profiles.length, 1)
  const acts = await getFarmActivitiesOffline(farm.id)
  assert.equal(acts.length, 1)
  const docs = await searchOfflineKnowledgeDocs('drip', 'en')
  assert.ok(docs.length >= 1)

  // Failed sync increments retryCount without losing records
  const fail = await syncKrishiQueueOffline({
    farmerAuthId: profile.id,
    transport: async () => {
      throw new Error('OFFLINE')
    },
  })
  assert.ok(fail.failed >= 3)
  const qAfterFail = await getKrishiSyncQueueOffline()
  assert.ok(qAfterFail.every((q) => q.retryCount >= 1))

  // Successful sync
  const ok = await syncKrishiQueueOffline({
    farmerAuthId: profile.id,
    transport: async (ops) => ({ acknowledgedIds: ops.map((o) => o.opId) }),
  })
  assert.ok(ok.synced >= 3)
  assert.equal(ok.failed, 0)
})
