import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import multimodalHandler from '../src/pages/api/v1/ai/multimodal.ts'

function createMockRes() {
  const out = { statusCode: 200, body: null }
  return {
    out,
    status(code) {
      out.statusCode = code
      return this
    },
    json(payload) {
      out.body = payload
      return this
    },
    setHeader() {},
  }
}

test('GET /api/v1/ai/multimodal returns honest offline capabilities', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:1'
  const res = createMockRes()
  await multimodalHandler({ method: 'GET', query: {}, headers: {} }, res)
  process.env.LOCAL_AI_SERVICE_URL = prevUrl

  assert.equal(res.out.statusCode, 200)
  assert.equal(res.out.body.ok, true)
  assert.equal(res.out.body.vision_model_ready, false)
  assert.equal(res.out.body.raw_audio_persisted, false)
})

test('POST /api/v1/ai/multimodal rejects empty payload with 400', async () => {
  const res = createMockRes()
  await multimodalHandler({ method: 'POST', body: {}, headers: {} }, res)
  assert.equal(res.out.statusCode, 400)
  assert.equal(res.out.body.error.code, 'BAD_REQUEST')
})

test('VoiceOrbPanel integrates multimodal attachments and explicit Camera Snap', () => {
  const src = fs.readFileSync(path.resolve('src/components/Omni/VoiceOrbPanel.tsx'), 'utf8')
  assert.match(src, /Attach Image/)
  assert.match(src, /Attach Doc/)
  assert.match(src, /Camera Snap/)
  assert.match(src, /\/api\/v1\/ai\/multimodal/)
})
