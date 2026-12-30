import test from 'node:test'
import assert from 'node:assert/strict'
import streamHandler from '../src/pages/api/v1/ai/stream.ts'

function createStreamMockRes() {
  const chunks = []
  let statusCode = 200
  let ended = false
  const headers = {}
  const res = {
    setHeader(k, v) {
      headers[k.toLowerCase()] = v
    },
    writeHead(code, hdrs = {}) {
      statusCode = code
      for (const [k, v] of Object.entries(hdrs)) {
        headers[k.toLowerCase()] = v
      }
      return res
    },
    status(code) {
      statusCode = code
      return res
    },
    json(payload) {
      chunks.push(JSON.stringify(payload))
      ended = true
      return res
    },
    write(chunk) {
      chunks.push(String(chunk))
      return true
    },
    end() {
      ended = true
      return res
    },
  }
  return {
    res,
    getResult: () => ({ statusCode, headers, body: chunks.join(''), ended }),
  }
}

test('POST /api/v1/ai/stream rejects non-POST and empty query, and emits SSE events in offline fallback', async () => {
  const getMock = createStreamMockRes()
  await streamHandler({ method: 'GET', headers: {}, body: {} }, getMock.res)
  assert.equal(getMock.getResult().statusCode, 405)

  const badMock = createStreamMockRes()
  await streamHandler({ method: 'POST', headers: {}, body: { query: '  ' } }, badMock.res)
  assert.equal(badMock.getResult().statusCode, 400)

  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:1'
  try {
    const okMock = createStreamMockRes()
    await streamHandler(
      {
        method: 'POST',
        headers: {},
        body: { module: 'auto', query: 'How to save water in paddy?', isOnline: false, lang: 'en' },
      },
      okMock.res,
    )
    const out = okMock.getResult()
    assert.equal(out.statusCode, 200)
    assert.equal(out.ended, true)
    assert.ok(out.headers['content-type'].includes('text/event-stream'))
    assert.ok(out.body.includes('"token":'))
    assert.ok(out.body.includes('"done":true'))
  } finally {
    if (prevUrl === undefined) delete process.env.LOCAL_AI_SERVICE_URL
    else process.env.LOCAL_AI_SERVICE_URL = prevUrl
  }
})
