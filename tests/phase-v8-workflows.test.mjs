import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import wfHandler from '../src/pages/api/v1/ai/workflows.ts'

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

test('GET /api/v1/ai/workflows returns offline fallback when FastAPI unreachable', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:1'
  const res = createMockRes()
  await wfHandler({ method: 'GET', query: {}, headers: {} }, res)
  process.env.LOCAL_AI_SERVICE_URL = prevUrl

  assert.equal(res.out.statusCode, 200)
  assert.equal(res.out.body.ok, true)
  assert.deepEqual(res.out.body.workflows, [])
})

test('POST /api/v1/ai/workflows validates empty userRequest and invalid actions', async () => {
  const res1 = createMockRes()
  await wfHandler({ method: 'POST', body: { action: 'plan', userRequest: '  ' }, headers: {} }, res1)
  assert.equal(res1.out.statusCode, 400)

  const res2 = createMockRes()
  await wfHandler({ method: 'POST', body: { action: 'execute' }, headers: {} }, res2)
  assert.equal(res2.out.statusCode, 400)
})

test('SidebarFeatureModal and WorkflowMonitorPanel integrate Phase V8 workflow controls', () => {
  const modal = fs.readFileSync(path.resolve('src/components/Omni/SidebarFeatureModal.tsx'), 'utf8')
  assert.match(modal, /WorkflowMonitorPanel/)
  assert.match(modal, /Workflows/)

  const panel = fs.readFileSync(path.resolve('src/components/Omni/WorkflowMonitorPanel.tsx'), 'utf8')
  assert.match(panel, /Plan Workflow/)
  assert.match(panel, /Approve All/)
  assert.match(panel, /Pause/)
  assert.match(panel, /Resume/)
  assert.match(panel, /Cancel/)
})
