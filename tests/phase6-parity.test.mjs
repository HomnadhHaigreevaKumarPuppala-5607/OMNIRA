import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import streamHandler from '../src/pages/api/v1/ai/stream.ts'
import queryHandler from '../src/pages/api/v1/ai/query.ts'

function createMockRes() {
  const chunks = []
  let statusCode = 200
  let jsonBody = null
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
      jsonBody = payload
      return res
    },
    write(chunk) {
      chunks.push(String(chunk))
      return true
    },
    end() {
      return res
    },
  }
  return {
    res,
    getResult: () => ({ statusCode, headers, jsonBody, streamBody: chunks.join('') }),
  }
}

test('Phase 6 API Contract Parity: stream.ts and query.ts share unified error and module validation', async () => {
  const qBad = createMockRes()
  await queryHandler({ method: 'POST', headers: {}, body: { module: 'invalid', query: 'hi' } }, qBad.res)
  assert.equal(qBad.getResult().statusCode, 400)
  assert.equal(qBad.getResult().jsonBody.ok, false)
  assert.equal(qBad.getResult().jsonBody.error.code, 'BAD_REQUEST')

  const sBad = createMockRes()
  await streamHandler({ method: 'POST', headers: {}, body: { module: 'invalid', query: 'hi' } }, sBad.res)
  assert.equal(sBad.getResult().statusCode, 400)
  assert.equal(sBad.getResult().jsonBody.ok, false)
  assert.equal(sBad.getResult().jsonBody.error.code, 'BAD_REQUEST')
})

test('Phase 6 Cross-Platform Parity: Flutter HybridAiClient, UniversalIntelligenceClient, and Web HybridAiAssistant align cleanly', () => {
  const frontendSrc = path.resolve(process.cwd(), 'src')
  const mobileLib = path.resolve(process.cwd(), '../mobile/lib')

  const hybridDart = fs.readFileSync(path.join(mobileLib, 'core/ai/hybrid_ai_client.dart'), 'utf8')
  assert.ok(hybridDart.includes('/api/v1/ai/query'))
  assert.ok(hybridDart.includes('/api/v1/ai/stream'))
  assert.ok(hybridDart.includes("'sessionId': defaultSessionId"))
  assert.equal(hybridDart.includes('AI_SERVICE_TOKEN'), false)

  const uniDart = fs.readFileSync(path.join(mobileLib, 'core/ai/universal_intelligence_client.dart'), 'utf8')
  assert.ok(uniDart.includes('androidLocalCodeWorkspaceSupported = false'))
  assert.ok(uniDart.includes('androidLocalDiffusionSupported = false'))

  const webAssistant = fs.readFileSync(path.join(frontendSrc, 'components/Omni/HybridAiAssistant.tsx'), 'utf8')
  const mobileChat = fs.readFileSync(path.join(mobileLib, 'features/chat/universal_chat_screen.dart'), 'utf8')
  assert.ok(webAssistant.includes('AI can make mistakes. Check important info.'))
  assert.ok(mobileChat.includes('AI can make mistakes. Check important info.'))
  assert.ok(webAssistant.includes('AbortController'))
  assert.ok(webAssistant.includes('Retry'))
})
