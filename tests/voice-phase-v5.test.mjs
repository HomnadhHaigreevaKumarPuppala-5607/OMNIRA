import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { VoiceSessionController } from '../src/lib/voiceSessionEngine.ts'

test('VoiceSessionEngine supports Phase V5 session contract and telemetry types', () => {
  const ctrl = new VoiceSessionController()
  assert.equal(ctrl.state, 'IDLE')
  ctrl.transition('REQUESTING_PERMISSION')
  ctrl.transition('LISTENING')
  ctrl.transition('THINKING')
  ctrl.transition('SPEAKING')
  ctrl.interrupt()
  assert.equal(ctrl.state, 'INTERRUPTED')

  const engineSrc = fs.readFileSync(path.resolve('src/lib/voiceSessionEngine.ts'), 'utf8')
  assert.match(engineSrc, /export type VoiceOperationMode/)
  assert.match(engineSrc, /export interface VoiceTelemetry/)
  assert.match(engineSrc, /export interface VoiceSessionContract/)
})

test('VoiceOrbPanel integrates offline/hybrid transition, unsent input preservation, and telemetry', () => {
  const orbSrc = fs.readFileSync(path.resolve('src/components/Omni/VoiceOrbPanel.tsx'), 'utf8')
  assert.match(orbSrc, /window\.addEventListener\('online'/)
  assert.match(orbSrc, /window\.addEventListener\('offline'/)
  assert.match(orbSrc, /lastTurnLatencyMs/)
  assert.match(orbSrc, /transcript preserved for retry/)
})
