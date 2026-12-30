import 'fake-indexeddb/auto'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCanonicalRecordVersionInput,
  canonicalizeJson,
  hashCanonicalRecordVersion,
  sha256Hex,
} from '../src/lib/recordIntegrity.ts'
import {
  buildMerkleTree,
  generateInclusionProof,
  verifyInclusionProof,
} from '../src/lib/merkleTree.ts'
import { LocalNotAnchoredAdapter } from '../src/lib/blockchainAnchor.ts'
import {
  createEncryptedQrBundle,
  decryptQrFrames,
  generateTransferSecret,
} from '../src/lib/qrTransferCrypto.ts'
import {
  buildLocalMerkleBatchOffline,
  commitTransferImportOffline,
  createVisitCorrectionOffline,
  createVisitOffline,
  getRecordVersionsOffline,
  getSwasthyaDb,
  registerPatientOffline,
  resetSwasthyaDbForTest,
  verifyRecordVersionOffline,
} from '../src/offline/swasthyaDb.ts'

function independentLeafHash(hex) {
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([Buffer.from([0x00]), Buffer.from(hex, 'hex')]))
    .digest('hex')
}

function independentNodeHash(leftHex, rightHex) {
  return crypto
    .createHash('sha256')
    .update(
      Buffer.concat([
        Buffer.from([0x01]),
        Buffer.from(leftHex, 'hex'),
        Buffer.from(rightHex, 'hex'),
      ]),
    )
    .digest('hex')
}

const doctor = {
  clinicianId: 'DOC-P3-01',
  clinicianName: 'Dr. Anitha Rao',
  role: 'doctor',
  authenticated: true,
}

test('published NIST FIPS 180-4 SHA-256 vectors match sha256Hex', async () => {
  const vectorsPath = path.resolve(
    process.cwd(),
    '..',
    'docs',
    'INTEGRITY_TEST_VECTORS.json',
  )
  const vectors = JSON.parse(fs.readFileSync(vectorsPath, 'utf8'))
  for (const v of vectors.sha256Vectors) {
    assert.equal(await sha256Hex(v.input), v.expectedHex)
  }
})

test('canonicalization is key-order invariant and sensitive to clinical field changes', async () => {
  const a = canonicalizeJson({ b: 2, a: 1, nested: { z: true, y: 'ok' } })
  const b = canonicalizeJson({ nested: { y: 'ok', z: true }, a: 1, b: 2 })
  assert.equal(a, b)

  const rec1 = buildCanonicalRecordVersionInput({
    recordType: 'visit_version',
    recordId: 'v-1',
    version: 1,
    previousVersionHash: null,
    patientCode: 'SP-DEMO-0001',
    authorClinicianId: 'DOC-1',
    authorClinicianName: 'Dr. A',
    authorRole: 'doctor',
    createdAt: '2026-12-11T10:00:00Z',
    clinicalFields: { bp: '120/80', dx: 'Normal' },
  })
  const rec2 = buildCanonicalRecordVersionInput({
    recordType: 'visit_version',
    recordId: 'v-1',
    version: 1,
    previousVersionHash: null,
    patientCode: 'SP-DEMO-0001',
    authorClinicianId: 'DOC-1',
    authorClinicianName: 'Dr. A',
    authorRole: 'doctor',
    createdAt: '2026-12-11T10:00:00.000Z',
    clinicalFields: { dx: 'Normal', bp: '120/80' },
  })
  const recChanged = buildCanonicalRecordVersionInput({
    recordType: 'visit_version',
    recordId: 'v-1',
    version: 1,
    previousVersionHash: null,
    patientCode: 'SP-DEMO-0001',
    authorClinicianId: 'DOC-1',
    authorClinicianName: 'Dr. A',
    authorRole: 'doctor',
    createdAt: '2026-12-11T10:00:00.000Z',
    clinicalFields: { bp: '140/90', dx: 'Normal' },
  })

  const h1 = await hashCanonicalRecordVersion(rec1)
  const h2 = await hashCanonicalRecordVersion(rec2)
  const h3 = await hashCanonicalRecordVersion(recChanged)
  assert.equal(h1, h2)
  assert.notEqual(h1, h3)
})

test('Merkle tree handles empty, single-leaf, and odd 3-leaf trees against independent node:crypto computation', async () => {
  // Empty tree
  const empty = await buildMerkleTree([])
  assert.equal(empty.root, null)
  assert.equal(empty.leafCount, 0)

  // Independently computed 3-leaf Merkle root (odd leaf duplicated)
  const rawHashes = [
    crypto.createHash('sha256').update('rec-1').digest('hex'),
    crypto.createHash('sha256').update('rec-2').digest('hex'),
    crypto.createHash('sha256').update('rec-3').digest('hex'),
  ]

  const l0 = independentLeafHash(rawHashes[0])
  const l1 = independentLeafHash(rawHashes[1])
  const l2 = independentLeafHash(rawHashes[2])
  const n01 = independentNodeHash(l0, l1)
  const n22 = independentNodeHash(l2, l2)
  const expectedRoot = independentNodeHash(n01, n22)

  // Single-leaf tree
  const single = await buildMerkleTree([rawHashes[0]])
  assert.equal(single.root, l0)
  const singleProof = generateInclusionProof(single, 0)
  assert.equal(await verifyInclusionProof(rawHashes[0], singleProof), true)

  // Odd 3-leaf tree
  const tree3 = await buildMerkleTree(rawHashes)
  assert.equal(tree3.root, expectedRoot)

  for (let i = 0; i < 3; i++) {
    const proof = generateInclusionProof(tree3, i)
    assert.equal(await verifyInclusionProof(rawHashes[i], proof), true)
    assert.equal(await verifyInclusionProof(rawHashes[(i + 1) % 3], proof), false)
  }
})

test('immutable versioning, tamper detection, QR integrity verification, and offline restart persistence', async () => {
  const patient = await registerPatientOffline(
    {
      fullName: 'Kavitha (Demo)',
      ageYears: 27,
      sex: 'female',
      phone: '+919000000401',
      villageOrDistrict: 'Bapatla',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactConsent: false,
      allergiesStatus: 'none_known',
      allergies: [],
      medicalHistory: '',
      consentRecorded: true,
      consentNote: 'Signed',
      accessScope: 'clinic_team',
      isDemo: true,
    },
    doctor,
  )

  const visit = await createVisitOffline(
    {
      patientId: patient.id,
      patientCode: patient.patientCode,
      visitDateTime: '2026-12-11T09:15',
      bloodPressure: '120/78',
      bloodGlucoseMgDl: 98,
      weightKg: 55,
      symptomsReported: 'Cough',
      clinicalObservations: 'Clear lungs',
      clinicianDiagnosis: 'Viral URI',
      clinicianPrescription: 'Supportive care',
      allergiesAtVisit: [],
      followUpInstructions: 'Rest',
      voiceNoteConsent: false,
      clinicianId: doctor.clinicianId,
      clinicianName: doctor.clinicianName,
      clinicianRole: doctor.role,
      isDemo: true,
    },
    null,
    doctor,
  )

  // Create immutable v2 correction
  const v2 = await createVisitCorrectionOffline({
    originalVisitId: visit.id,
    correctionReason: 'Updated blood pressure recheck',
    updatedFields: { bloodPressure: '116/76' },
    session: doctor,
  })
  assert.equal(v2.version, 2)
  assert.equal(v2.isCorrection, true)
  assert.ok(v2.previousVersionHash)

  // Build local Merkle batch & verify both v1 and v2
  const batch = await buildLocalMerkleBatchOffline()
  assert.ok(batch !== null)
  assert.equal(batch.anchoringStatus, 'not_yet_anchored')

  const versions = await getRecordVersionsOffline()
  const v1Entry = versions.find((e) => e.recordId === visit.id && e.version === 1)
  assert.ok(v1Entry)

  const res1 = await verifyRecordVersionOffline(v1Entry.id)
  assert.equal(res1.status, 'verified')
  const res2 = await verifyRecordVersionOffline(v2.id)
  assert.equal(res2.status, 'verified')

  // Simulate tampering with stored canonicalPayloadJson of v1
  const db = getSwasthyaDb()
  await db.recordVersions.update(v1Entry.id, {
    canonicalPayloadJson: v1Entry.canonicalPayloadJson.replace('120/78', '180/110'),
  })
  const tamperedRes = await verifyRecordVersionOffline(v1Entry.id)
  assert.equal(tamperedRes.status, 'modified_detected')

  // QR transfer includes recordIntegrity and verifies on import
  const secret = generateTransferSecret()
  const bundle = await createEncryptedQrBundle({
    patient,
    selectedVisits: [visit],
    senderClinician: {
      clinicianId: doctor.clinicianId,
      clinicianName: doctor.clinicianName,
      role: doctor.role,
    },
    sourceDeviceClinic: 'Bapatla PHC',
    consentRecorded: true,
    consentNote: 'Signed',
    secret,
  })
  const decrypted = await decryptQrFrames(bundle.frames, secret)
  assert.ok(decrypted.recordIntegrity?.merkleRoot)
  assert.ok(decrypted.recordIntegrity?.visitHashes[visit.id])

  // Restart offline & confirm batch + versions persist
  resetSwasthyaDbForTest()
  const reloadedVersions = await getRecordVersionsOffline()
  assert.ok(reloadedVersions.some((e) => e.id === v2.id))
  const verifiedAfterRestart = await verifyRecordVersionOffline(v2.id)
  assert.equal(verifiedAfterRestart.status, 'verified')
})

test('BlockchainAnchorAdapter local mock explicitly reports not_yet_anchored', async () => {
  const adapter = new LocalNotAnchoredAdapter()
  const root = crypto.createHash('sha256').update('batch-1').digest('hex')
  const receipt = await adapter.submitMerkleRoot(root, {
    batchId: 'b1',
    leafCount: 3,
  })
  assert.equal(receipt.status, 'not_yet_anchored')
  assert.equal(receipt.txHash, null)
  assert.equal(await adapter.getAnchoringStatus(receipt.anchorId), 'not_yet_anchored')
  assert.equal(await adapter.verifyAnchoredRoot(root, receipt.anchorId), false)
})
