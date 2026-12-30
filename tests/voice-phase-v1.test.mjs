import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeRmsLevel,
  voiceLangToLocale,
  VoiceSessionController,
} from '../src/lib/voiceSessionEngine.ts'
import voiceHandler from '../src/pages/api/v1/ai/voice.ts'

function createMockReqRes(method, body = {}) {
  let statusCode = 200
  let jsonBody = null
  const req = { method, body, headers: {}, query: {} }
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
    end() {
      return this
    },
  }
  return { req, res, getResult: () => ({ statusCode, body: jsonBody }) }
}

test('Phase V1 VoiceSessionController states, interruption, cancellation, and duplicate prevention', () => {
  const ctrl = new VoiceSessionController()
  ctrl.conversationId = 'conv-v1'
  assert.equal(ctrl.state, 'IDLE')
  assert.equal(ctrl.transition('REQUESTING_PERMISSION'), 'REQUESTING_PERMISSION')
  assert.equal(ctrl.transition('LISTENING'), 'LISTENING')

  assert.equal(ctrl.shouldAcceptTranscript('Hello ZeroAI', 1000), true)
  assert.equal(ctrl.shouldAcceptTranscript('Hello ZeroAI', 1500), false) // duplicate prevented
  assert.equal(ctrl.shouldAcceptTranscript('Hello ZeroAI', 4000), true)

  const ac = new AbortController()
  ctrl.setAbortController(ac)
  assert.equal(ctrl.interrupt(), 'INTERRUPTED')
  assert.equal(ac.signal.aborted, true)

  assert.equal(ctrl.end(), 'DISCONNECTED')
  assert.equal(voiceLangToLocale('te'), 'te-IN')
  assert.equal(voiceLangToLocale('hi'), 'hi-IN')
  assert.equal(computeRmsLevel(new Uint8Array([128, 128, 128])), 0)
})

test('Phase V1 /api/v1/ai/voice capabilities and session lifecycle fallback', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:19876'
  try {
    const capCall = createMockReqRes('GET')
    await voiceHandler(capCall.req, capCall.res)
    assert.equal(capCall.getResult().statusCode, 200)
    assert.equal(capCall.getResult().body.raw_audio_persisted, false)
    assert.deepEqual(capCall.getResult().body.supported_languages, ['en', 'te', 'hi'])

    const startCall = createMockReqRes('POST', { action: 'start', conversationId: 'conv-web-1', lang: 'te' })
    await voiceHandler(startCall.req, startCall.res)
    assert.equal(startCall.getResult().statusCode, 200)
    assert.equal(startCall.getResult().body.session.conversation_id, 'conv-web-1')
  } finally {
    if (prevUrl === undefined) delete process.env.LOCAL_AI_SERVICE_URL
    else process.env.LOCAL_AI_SERVICE_URL = prevUrl
  }
})
