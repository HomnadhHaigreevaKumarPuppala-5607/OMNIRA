import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import wsHandler from '../src/pages/api/v1/ai/workspace.ts'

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

test('GET /api/v1/ai/workspace returns offline fallback when FastAPI unreachable', async () => {
  const prevUrl = process.env.LOCAL_AI_SERVICE_URL
  process.env.LOCAL_AI_SERVICE_URL = 'http://127.0.0.1:1'
  const res = createMockRes()
  await wsHandler({ method: 'GET', query: { type: 'tree' }, headers: {} }, res)
  process.env.LOCAL_AI_SERVICE_URL = prevUrl

  assert.equal(res.out.statusCode, 200)
  assert.equal(res.out.body.ok, true)
  assert.deepEqual(res.out.body.items, [])
})

test('POST /api/v1/ai/workspace rejects unsupported actions with 400', async () => {
  const res = createMockRes()
  await wsHandler({ method: 'POST', body: { action: 'arbitrary_shell' }, headers: {} }, res)
  assert.equal(res.out.statusCode, 400)
  assert.equal(res.out.body.error.code, 'BAD_REQUEST')
})

test('SidebarFeatureModal and CodeWorkspacePanel integrate U2 workspace controls', () => {
  const modal = fs.readFileSync(path.resolve('src/components/Omni/SidebarFeatureModal.tsx'), 'utf8')
  assert.match(modal, /CodeWorkspacePanel/)
  assert.match(modal, /Code Workspace/)

  const panel = fs.readFileSync(path.resolve('src/components/Omni/CodeWorkspacePanel.tsx'), 'utf8')
  assert.match(panel, /Propose Diff/)
  assert.match(panel, /Approve Patch/)
  assert.match(panel, /Apply Approved Patch/)
  assert.match(panel, /Rollback/)
})
