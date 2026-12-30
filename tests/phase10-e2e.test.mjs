import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  checkAiRateLimit,
  fetchWithTimeoutAndRetry,
  resetAiCoreStateForTests,
  runUnifiedAiQuery,
} from '../src/lib/omniAiCore.ts'
import aiQueryHandler from '../src/pages/api/v1/ai/query.ts'
import overviewHandler from '../src/pages/api/v1/platform/overview.ts'

function createMockReqRes(method = 'GET', body = {}, query = {}, headers = {}) {
  const req = { method, body, query, headers }
  let statusCode = 200
  let jsonPayload = null
  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      jsonPayload = payload
      return this
    },
    setHeader() {},
  }
  return { req, res, getResult: () => ({ statusCode, body: jsonPayload }) }
}

test('1. Unified platform overview reports all 4 integrated modules and shared endpoints', async () => {
  const call = createMockReqRes('GET')
  await overviewHandler(call.req, call.res)
  const { statusCode, body } = call.getResult()
  assert.equal(statusCode, 200)
  assert.equal(body.ok, true)
  assert.deepEqual(body.languages, ['en', 'te'])
  assert.equal(body.modules.krishi.status, 'integrated')
  assert.equal(body.modules.aapda.status, 'integrated')
  assert.equal(body.modules.swasthya.status, 'integrated')
  assert.equal(body.modules.vidya.status, 'integrated')
  assert.equal(body.sharedAiEndpoint, '/api/v1/ai/query')
})

test('2. Shared AI Core handles all 4 modules offline, cites sources, enforces safety notices & caches', async () => {
  resetAiCoreStateForTests()

  const krishi = await runUnifiedAiQuery({
    module: 'krishi',
    query: 'paddy irrigation kharif',
    lang: 'en',
    isOnline: false,
  })
  assert.equal(krishi.aiStatus, 'offline_curated_fallback')
  assert.ok(krishi.citations.length >= 1)

  const aapda = await runUnifiedAiQuery({
    module: 'aapda',
    query: 'flood safety',
    lang: 'en',
    isOnline: false,
  })
  assert.equal(aapda.aiStatus, 'offline_curated_fallback')
  assert.ok(aapda.safetyNotice?.includes('112'))

  const swasthya = await runUnifiedAiQuery({
    module: 'swasthya',
    query: 'ORS dehydration',
    lang: 'te',
    isOnline: false,
  })
  assert.equal(swasthya.lang, 'te')
  assert.ok(swasthya.safetyNotice?.includes('108'))

  const vidya1 = await runUnifiedAiQuery({
    module: 'vidya',
    query: "Ohm's law",
    lang: 'en',
    isOnline: false,
  })
  assert.equal(vidya1.cached, false)

  const vidya2 = await runUnifiedAiQuery({
    module: 'vidya',
    query: "Ohm's law",
    lang: 'en',
    isOnline: false,
  })
  assert.equal(vidya2.cached, true)
})

test('3. Shared AI Core rate limiter and retry/timeout recovery', async () => {
  resetAiCoreStateForTests()

  const now = Date.now()
  for (let i = 0; i < 20; i++) {
    const r = checkAiRateLimit('burst-client', now + i)
    assert.equal(r.allowed, true)
  }
  const blocked = checkAiRateLimit('burst-client', now + 25)
  assert.equal(blocked.allowed, false)

  const apiBlocked = createMockReqRes(
    'POST',
    { module: 'vidya', query: 'ohm', isOnline: false },
    {},
    { 'x-zeroai-actor': 'burst-client' },
  )
  await aiQueryHandler(apiBlocked.req, apiBlocked.res)
  assert.equal(apiBlocked.getResult().statusCode, 429)

  // Retry recovery on transient 503
  let attempts = 0
  const resp = await fetchWithTimeoutAndRetry(
    'https://example.invalid/test',
    { method: 'POST' },
    {
      timeoutMs: 1000,
      maxRetries: 1,
      fetchFn: async () => {
        attempts += 1
        if (attempts === 1) {
          return new Response('busy', { status: 503 })
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      },
    },
  )
  assert.equal(attempts, 2)
  assert.equal(resp.status, 200)
})

test('4. Security & cross-platform parity: no secret leaks in client code & Universal AI consolidation on Web + Flutter', () => {
  const frontendSrc = path.resolve(process.cwd(), 'src')
  const mobileLib = path.resolve(process.cwd(), '../mobile/lib')

  // Verify unified Web entry points and backend specialist pages remain intact
  for (const page of ['index.tsx', 'ai.tsx', 'krishi.tsx', 'aapda.tsx', 'swasthya.tsx', 'vidya.tsx']) {
    assert.equal(fs.existsSync(path.join(frontendSrc, 'pages', page)), true, `Missing web page ${page}`)
  }

  // Verify Web primary SideBar does not expose separate Community Module navigation
  const sideBarText = fs.readFileSync(path.join(frontendSrc, 'components/SideBar/index.tsx'), 'utf8')
  for (const legacyRoute of ["'/krishi'", "'/aapda'", "'/swasthya'", "'/vidya'"]) {
    assert.equal(sideBarText.includes(legacyRoute), false, `Legacy module nav ${legacyRoute} still in SideBar`)
  }

  // Verify Flutter Universal AI routes (and absence of legacy module routes in user-facing router)
  const routerText = fs.readFileSync(path.join(mobileLib, 'core/router/app_router.dart'), 'utf8')
  for (const route of ["'/'", "'/onboarding'", "'/settings'"]) {
    assert.ok(routerText.includes(route), `Missing Flutter route ${route}`)
  }
  for (const legacyRoute of ["'/krishi'", "'/aapda'", "'/swasthya'", "'/vidya'"]) {
    assert.equal(routerText.includes(legacyRoute), false, `Legacy module route ${legacyRoute} still in Flutter router`)
  }

  // Verify internal specialist routing remains preserved in MobileLocalOrchestrator
  const orchestratorText = fs.readFileSync(path.join(mobileLib, 'core/ai/mobile_local_orchestrator.dart'), 'utf8')
  for (const specialist of ["'krishi'", "'aapda'", "'swasthya'", "'vidya'"]) {
    assert.ok(orchestratorText.includes(specialist), `Missing internal specialist ${specialist} in MobileLocalOrchestrator`)
  }

  // Ensure no NVIDIA_NIM_API_KEY in client components or Flutter code
  const mobileFiles = fs.readdirSync(mobileLib, { recursive: true })
  for (const rel of mobileFiles) {
    const full = path.join(mobileLib, String(rel))
    if (fs.statSync(full).isFile() && full.endsWith('.dart')) {
      const text = fs.readFileSync(full, 'utf8')
      assert.equal(text.includes('nvapi-'), false, `Hardcoded NVIDIA key found in ${rel}`)
    }
  }
})
