import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import voiceHandler from '../src/pages/api/v1/ai/voice.ts'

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

test('GET /api/v1/ai/voice?type=diagnostics returns safe privacy-preserving fallback', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:1'
  const res = createMockRes()
  await voiceHandler({ method: 'GET', query: { type: 'diagnostics' }, headers: {} }, res)
  process.env.LOCAL_AI_SERVICE_URL = prevUrl

  assert.equal(res.out.statusCode, 200)
  assert.equal(res.out.body.ok, true)
  assert.equal(res.out.body.raw_audio_persisted, false)
  assert.equal('transcript' in res.out.body, false)
})

test('VoiceOrbPanel initializes in IDLE without auto-recording and cleans up on unmount', () => {
  const src = fs.readFileSync(path.resolve('src/components/Omni/VoiceOrbPanel.tsx'), 'utf8')
  assert.match(src, /useState<VoiceState>\('IDLE'\)/)
  assert.match(src, /stopSpeaking\(\)\s*\n\s*stopAudioCapture\(\)/)
})
