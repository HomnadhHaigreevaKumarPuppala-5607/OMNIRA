import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.cwd())

test('no NEXT_PUBLIC_PRIVATE_KEY remains in frontend/src', () => {
  const srcRoot = path.join(root, 'src')
  for (const rel of fs.readdirSync(srcRoot, { recursive: true })) {
    const full = path.join(srcRoot, String(rel))
    if (fs.statSync(full).isFile() && /\.(ts|tsx)$/.test(full)) {
      const content = fs.readFileSync(full, 'utf8')
      assert.equal(content.includes('NEXT_PUBLIC_PRIVATE_KEY'), false, `Found NEXT_PUBLIC_PRIVATE_KEY in ${rel}`)
    }
  }
})

test('required Phase 1 foundation files exist', () => {
  const required = [
    'src/styles/omniTokens.ts',
    'src/i18n/strings.ts',
    'src/components/Omni/OmniWidgets.tsx',
    'src/lib/env.ts',
    'src/lib/logger.ts',
    'src/lib/db.ts',
    'src/lib/apiHandler.ts',
    'src/pages/api/v1/health.ts',
    'src/pages/krishi.tsx',
    'src/pages/aapda.tsx',
    'src/pages/swasthya.tsx',
    'src/pages/vidya.tsx',
  ]
  for (const rel of required) {
    assert.equal(fs.existsSync(path.join(root, rel)), true, `Missing ${rel}`)
  }
})
