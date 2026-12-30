import test from 'node:test'
import assert from 'node:assert/strict'
import speechHandler from '../src/pages/api/v1/ai/speech.ts'

function createMockReqRes(method, body = {}, query = {}) {
  let statusCode = 200
  let jsonBody = null
  const req = { method, body, headers: {}, query }
  const res = {
    setHeader() {},
    status(code) {
      statusCode = code
      return this
    },
    json(data) {
      jsonBody = data
      return this
    },
    send(data) {
      jsonBody = data
      return this
    },
    end() {
      return this
    },
  }
  return { req, res, getResult: () => ({ statusCode, body: jsonBody }) }
}

test('Phase V2 /api/v1/ai/speech status fallback and validation', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:19876'
  try {
    const st = createMockReqRes('GET', {}, { type: 'status' })
    await speechHandler(st.req, st.res)
    assert.equal(st.getResult().statusCode, 200)
    assert.equal(st.getResult().body.raw_audio_persisted, false)

    const bad = createMockReqRes('POST', { text: '' })
    await speechHandler(bad.req, bad.res)
    assert.equal(bad.getResult().statusCode, 400)

    const unavail = createMockReqRes('POST', { text: 'Hello ZeroAI', lang: 'en' })
    await speechHandler(unavail.req, unavail.res)
    assert.equal(unavail.getResult().statusCode, 503)
  } finally {
    if (prevUrl === undefined) delete process.env.LOCAL_AI_SERVICE_URL
    else process.env.LOCAL_AI_SERVICE_URL = prevUrl
  }
})
