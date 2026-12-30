import test from 'node:test'
import assert from 'node:assert/strict'

import {
  containsSensitivePhi,
  getAiCircuitState,
  getAiRouterStatus,
  recordCloudFailure,
  recordCloudSuccess,
  resetAiCoreStateForTests,
  runUnifiedAiQuery,
} from '../src/lib/omniAiCore.ts'
import statusHandler from '../src/pages/api/v1/ai/status.ts'
import kbHandler from '../src/pages/api/v1/ai/kb.ts'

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

test('1. Intelligent AI Router circuit breaker opens on failures, recovers after cooldown, and resets on success', () => {
  resetAiCoreStateForTests()
  assert.equal(getAiCircuitState(1000), 'closed')

  recordCloudFailure('HTTP 503', 1000)
  assert.equal(getAiCircuitState(1100), 'closed')

  recordCloudFailure('timeout', 1200)
  assert.equal(getAiCircuitState(1300), 'open')

  // After 30s cooldown -> half_open
  assert.equal(getAiCircuitState(32_000), 'half_open')

  recordCloudSuccess()
  assert.equal(getAiCircuitState(32_100), 'closed')
})

test('2. Sensitive PHI filter blocks unconsented Swasthya patient queries from cloud routing', async () => {
  resetAiCoreStateForTests()
  assert.equal(containsSensitivePhi('Explain prescription for patient id PAT-102'), true)
  assert.equal(containsSensitivePhi('What is ORS used for?'), false)

  const resp = await runUnifiedAiQuery({
    module: 'swasthya',
    query: 'Explain diagnosis of patient id PAT-102',
    lang: 'en',
    isOnline: true,
    allowCloudWithConsent: false,
  })
  assert.equal(resp.provider, 'curated_rag')
  assert.ok(resp.routingReason.includes('kept local'))
})

test('3. Offline mode (isOnline=false) serves all 4 modules via local curated RAG without cloud calls', async () => {
  resetAiCoreStateForTests()
  for (const mod of ['krishi', 'aapda', 'swasthya', 'vidya']) {
    const r = await runUnifiedAiQuery({
      module: mod,
      query: 'help safety guide',
      lang: 'en',
      isOnline: false,
    })
    assert.equal(r.ok, true)
    assert.equal(r.provider, 'curated_rag')
    assert.equal(r.aiStatus, 'offline_curated_fallback')
  }
})

test('4. AI Router status endpoint & KB RBAC enforcement', async () => {
  resetAiCoreStateForTests()
  const statusObj = await getAiRouterStatus()
  assert.equal(statusObj.circuitState, 'closed')

  const stCall = createMockReqRes('GET')
  await statusHandler(stCall.req, stCall.res)
  assert.equal(stCall.getResult().statusCode, 200)
  assert.equal(stCall.getResult().body.ok, true)

  const kbUnauth = createMockReqRes(
    'POST',
    { doc_id: 'x', module: 'krishi', title: 't', text: 'abcde', source: 's' },
    {},
    { 'x-zeroai-role': 'student' },
  )
  await kbHandler(kbUnauth.req, kbUnauth.res)
  assert.equal(kbUnauth.getResult().statusCode, 403)
})

test('5. Forced local_only agentMode fails fast (<2s) when local FastAPI is unreachable and never calls cloud', async () => {
  resetAiCoreStateForTests()
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  const prevTimeout = process.env.LOCAL_AI_CONNECT_TIMEOUT_MS
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:19876'
  process.env.LOCAL_AI_CONNECT_TIMEOUT_MS = '400'
  const start = Date.now()
  try {
    const r = await runUnifiedAiQuery({
      module: 'krishi',
      query: 'paddy irrigation',
      lang: 'en',
      isOnline: true,
      agentMode: 'local_only',
    })
    const elapsed = Date.now() - start
    assert.equal(r.ok, true)
    assert.notEqual(r.provider, 'nvidia_nemotron')
    assert.ok(elapsed < 2000, `Expected fast fail <2000ms, took ${elapsed}ms`)
  } finally {
    if (prevUrl === undefined) delete process.env.LOCAL_AI_SERVICE_URL
    else process.env.LOCAL_AI_SERVICE_URL = prevUrl
    if (prevTimeout === undefined) delete process.env.LOCAL_AI_CONNECT_TIMEOUT_MS
    else process.env.LOCAL_AI_CONNECT_TIMEOUT_MS = prevTimeout
  }
})
