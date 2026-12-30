import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import studioHandler from '../src/pages/api/v1/ai/image-studio.ts'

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

test('GET /api/v1/ai/image-studio?type=capabilities returns honest offline fallback', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:1'
  const res = createMockRes()
  await studioHandler({ method: 'GET', query: { type: 'capabilities' }, headers: {} }, res)
  process.env.LOCAL_AI_SERVICE_URL = prevUrl

  assert.equal(res.out.statusCode, 200)
  assert.equal(res.out.body.generation_ready, false)
  assert.equal(res.out.body.supported_styles.length, 8)
})

test('POST /api/v1/ai/image-studio validates empty prompt and missing source image', async () => {
  const res1 = createMockRes()
  await studioHandler({ method: 'POST', body: { action: 'generate', prompt: '  ' }, headers: {} }, res1)
  assert.equal(res1.out.statusCode, 400)

  const res2 = createMockRes()
  await studioHandler({ method: 'POST', body: { action: 'edit', editMode: 'enhance' }, headers: {} }, res2)
  assert.equal(res2.out.statusCode, 400)
})

test('SidebarFeatureModal and ImageStudioPanel integrate separate Image Studio UI', () => {
  const modal = fs.readFileSync(path.resolve('src/components/Omni/SidebarFeatureModal.tsx'), 'utf8')
  assert.match(modal, /ImageStudioPanel/)
  assert.match(modal, /Image Studio/)

  const panel = fs.readFileSync(path.resolve('src/components/Omni/ImageStudioPanel.tsx'), 'utf8')
  assert.match(panel, /Generate Image/)
  assert.match(panel, /Apply Edit/)
  assert.match(panel, /Save \/ Export PNG/)
})
