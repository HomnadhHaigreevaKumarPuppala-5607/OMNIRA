import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canTransitionVoiceState,
  mergePartialTranscript,
  OrderedAudioQueue,
  VoiceSessionController,
} from '../src/lib/voiceSessionEngine.ts'
import voiceStreamHandler from '../src/pages/api/v1/ai/voice-stream.ts'

function createMockStreamReqRes(method, body = {}) {
  let statusCode = 200
  const chunks = []
  const req = { method, body, headers: {}, query: {} }
  const res = {
    setHeader() {},
    status(code) {
      statusCode = code
      return this
    },
    write(chunk) {
      chunks.push(String(chunk))
    },
    json(data) {
      chunks.push(JSON.stringify(data))
      return this
    },
    end() {
      return this
    },
  }
  return { req, res, getResult: () => ({ statusCode, output: chunks.join('') }) }
}

test('Phase V3 14-state FSM transitions, OrderedAudioQueue, and partial dedup', () => {
  assert.equal(canTransitionVoiceState('IDLE', 'LISTENING'), true)
  assert.equal(canTransitionVoiceState('PARTIAL_TRANSCRIPTION', 'SPEAKING'), false)

  const ctrl = new VoiceSessionController()
  assert.throws(() => ctrl.transition('SPEAKING'))
  assert.equal(ctrl.transition('LISTENING'), 'LISTENING')
  assert.equal(ctrl.transition('PARTIAL_TRANSCRIPTION'), 'PARTIAL_TRANSCRIPTION')

  assert.equal(mergePartialTranscript('what is', 'what is flood'), 'what is flood')
  assert.equal(mergePartialTranscript('what is flood', 'flood'), 'what is flood')

  const q = new OrderedAudioQueue()
  q.enqueue({ seq: 2, text: 'Second.', audioBase64: 'b2', mimeType: 'audio/wav' })
  q.enqueue({ seq: 0, text: 'Zero.', audioBase64: 'b0', mimeType: 'audio/wav' })
  q.enqueue({ seq: 1, text: 'First.', audioBase64: 'b1', mimeType: 'audio/wav' })
  assert.equal(q.dequeue()?.seq, 0)
  assert.equal(q.dequeue()?.seq, 1)
  q.clear()
  assert.equal(q.length, 0)
})

test('Phase V3 /api/v1/ai/voice-stream SSE fallback stream', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:19876'
  try {
    const call = createMockStreamReqRes('POST', { transcript: 'What should I do during a flood?', lang: 'en' })
    await voiceStreamHandler(call.req, call.res)
    const { statusCode, output } = call.getResult()
    assert.equal(statusCode, 200)
    assert.ok(output.includes('"type":"token"'))
    assert.ok(output.includes('"type":"done"'))
    assert.ok(output.includes('"routedModule":"aapda"'))
  } finally {
    if (prevUrl === undefined) delete process.env.LOCAL_AI_SERVICE_URL
    else process.env.LOCAL_AI_SERVICE_URL = prevUrl
  }
})
