import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import {
  applyPersonalityPreset,
  DEFAULT_VOICE_PREFERENCES,
  loadVoicePreferences,
  normalizeVoicePreferences,
  resetVoicePreferences,
  saveVoicePreferences,
  VOICE_PREFS_STORAGE_KEY,
  VOICE_PROFILES,
} from '../src/lib/voicePreferences.ts'

test('VOICE_PROFILES exposes NOVA, ASTRA, ECHO, CUSTOM presets', () => {
  assert.deepEqual(Object.keys(VOICE_PROFILES), ['NOVA', 'ASTRA', 'ECHO', 'CUSTOM'])
  assert.equal(VOICE_PROFILES.NOVA.defaultSpeed, 1.0)
  assert.ok(VOICE_PROFILES.ASTRA.defaultSpeed > VOICE_PROFILES.NOVA.defaultSpeed)
  assert.ok(VOICE_PROFILES.ECHO.defaultSpeed < VOICE_PROFILES.NOVA.defaultSpeed)
})

test('normalizeVoicePreferences clamps speed and pitch and sanitizes invalid values', () => {
  const norm = normalizeVoicePreferences({
    personality: 'INVALID',
    preferredLang: 'fr',
    speed: 9.9,
    pitch: 0.1,
    autoPlay: false,
  })
  assert.equal(norm.personality, 'NOVA')
  assert.equal(norm.preferredLang, 'en')
  assert.equal(norm.speed, 2.0)
  assert.equal(norm.pitch, 0.75)
  assert.equal(norm.autoPlay, false)
})

test('applyPersonalityPreset updates speed and pitch for presets and preserves custom', () => {
  const astra = applyPersonalityPreset(DEFAULT_VOICE_PREFERENCES, 'ASTRA')
  assert.equal(astra.personality, 'ASTRA')
  assert.equal(astra.speed, 1.12)
  assert.equal(astra.pitch, 1.06)

  const custom = applyPersonalityPreset({ ...astra, speed: 1.4 }, 'CUSTOM')
  assert.equal(custom.personality, 'CUSTOM')
  assert.equal(custom.speed, 1.4)
})

test('saveVoicePreferences, loadVoicePreferences, and resetVoicePreferences persist via localStorage', () => {
  const store = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  }

  const saved = saveVoicePreferences({
    personality: 'ECHO',
    preferredLang: 'te',
    speed: 0.92,
    autoPlay: false,
  })
  assert.equal(saved.personality, 'ECHO')
  assert.ok(store.has(VOICE_PREFS_STORAGE_KEY))

  const loaded = loadVoicePreferences()
  assert.equal(loaded.personality, 'ECHO')
  assert.equal(loaded.preferredLang, 'te')
  assert.equal(loaded.autoPlay, false)

  const reset = resetVoicePreferences()
  assert.equal(reset.personality, 'NOVA')
  assert.equal(reset.preferredLang, 'en')
  assert.equal(reset.speed, 1.0)
  assert.equal(reset.autoPlay, true)

  delete globalThis.window
})

test('speech.ts and VoiceOrbPanel.tsx integrate V4 personality, preview, and reset controls', () => {
  const speechApi = fs.readFileSync(path.resolve('src/pages/api/v1/ai/speech.ts'), 'utf8')
  assert.match(speechApi, /\/speech\/profiles/)
  assert.match(speechApi, /\/speech\/preferences/)
  assert.match(speechApi, /X-TTS-Personality/)

  const orbPanel = fs.readFileSync(path.resolve('src/components/Omni/VoiceOrbPanel.tsx'), 'utf8')
  assert.match(orbPanel, /Voice Personality/)
  assert.match(orbPanel, /Preview/)
  assert.match(orbPanel, /Auto-Play/)
  assert.match(orbPanel, /Reset/)
})
