import 'fake-indexeddb/auto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createEncryptedBackupEnvelope,
  decryptBackupEnvelope,
} from '../src/lib/backupCrypto.ts'
import { OptionalLighthouseIpfsAdapter } from '../src/lib/ipfsBackupAdapter.ts'
import {
  fetchCloudDelta,
  getCloudEncryptedBackupById,
  listCloudEncryptedBackups,
  processCloudSyncBatch,
  saveCloudEncryptedBackup,
} from '../src/lib/ehrCloudStore.ts'
import {
  buildLocalMerkleBatchOffline,
  computeBackoffMs,
  createVisitOffline,
  exportEncryptedBackupOffline,
  getRecordVersionsOffline,
  getSwasthyaDb,
  getSyncConflictsOffline,
  getSyncQueueOffline,
  registerPatientOffline,
  resetSwasthyaDbForTest,
  resolveSyncConflictOffline,
  restoreEncryptedBackupOffline,
  runSyncEngineOffline,
  updatePatientDemographicsOffline,
} from '../src/offline/swasthyaDb.ts'

const doctorA = {
  clinicianId: 'DOC-P5-01',
  clinicianName: 'Dr. Anitha Rao',
  role: 'doctor',
  authenticated: true,
}

test('offline queue persists across restart, retries with backoff on failure, and syncs idempotently', async () => {
  const tmpStore = path.join(
    os.tmpdir(),
    `zaomni-cloud-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  )

  try {
    const patient = await registerPatientOffline(
      {
        fullName: 'Srinivas (Demo)',
        ageYears: 40,
        sex: 'male',
        phone: '+919000000501',
        villageOrDistrict: 'Tenali',
        emergencyContactName: '',
        emergencyContactPhone: '',
        emergencyContactConsent: false,
        allergiesStatus: 'none_known',
        allergies: [],
        medicalHistory: 'Hypertension',
        consentRecorded: true,
        consentNote: 'Signed',
        accessScope: 'clinic_team',
        isDemo: true,
      },
      doctorA,
    )

    await createVisitOffline(
      {
        patientId: patient.id,
        patientCode: patient.patientCode,
        visitDateTime: '2026-12-11T14:00',
        bloodPressure: '138/88',
        bloodGlucoseMgDl: 112,
        weightKg: 74,
        symptomsReported: 'Headache',
        clinicalObservations: 'BP elevated',
        clinicianDiagnosis: 'Stage 1 HTN',
        clinicianPrescription: 'Lifestyle + follow-up',
        allergiesAtVisit: [],
        followUpInstructions: 'Recheck in 1 week',
        voiceNoteConsent: false,
        clinicianId: doctorA.clinicianId,
        clinicianName: doctorA.clinicianName,
        clinicianRole: doctorA.role,
        isDemo: true,
      },
      null,
      doctorA,
    )

    await buildLocalMerkleBatchOffline()

    // Simulate app restart before network returns
    resetSwasthyaDbForTest()
    const queuedBefore = await getSyncQueueOffline()
    assert.ok(queuedBefore.length >= 2)

    // Exponential backoff check
    const b0 = computeBackoffMs(0, 1000, 30000)
    const b2 = computeBackoffMs(2, 1000, 30000)
    assert.ok(b0 >= 1000 && b0 <= 1250)
    assert.ok(b2 >= 4000 && b2 <= 4500)

    // Simulate interrupted sync (network error)
    const failRes = await runSyncEngineOffline({
      session: doctorA,
      clinicId: 'PHC-TENALI-01',
      transport: async () => {
        throw new Error('NETWORK_TIMEOUT')
      },
    })
    assert.ok(failRes.failed >= 2)
    const afterFail = await getSyncQueueOffline()
    assert.ok(afterFail.some((q) => q.retryCount >= 1 && q.syncStatus === 'failed'))

    // Network restored -> sync to cloud store
    const okRes = await runSyncEngineOffline({
      session: doctorA,
      clinicId: 'PHC-TENALI-01',
      transport: async (operations) =>
        processCloudSyncBatch({
          clinicId: 'PHC-TENALI-01',
          clinicianId: doctorA.clinicianId,
          operations,
          storePath: tmpStore,
        }),
    })
    assert.ok(okRes.acknowledged >= 2)
    assert.equal(okRes.failed, 0)

    // Replay same operations -> idempotency returns duplicate_ignored
    const replay = processCloudSyncBatch({
      clinicId: 'PHC-TENALI-01',
      clinicianId: doctorA.clinicianId,
      operations: afterFail.map((q) => ({
        opId: q.opId,
        recordId: q.recordId,
        patientCode: q.patientCode,
        recordVersion: q.recordVersion,
        opType: q.opType,
        createdAt: q.createdAt,
        sourceDeviceId: q.sourceDeviceId,
        idempotencyKey: q.idempotencyKey,
        payload: JSON.parse(q.payloadJson),
      })),
      storePath: tmpStore,
    })
    assert.ok(replay.acks.every((a) => a.status === 'duplicate_ignored'))

    // Incremental delta download
    const delta = fetchCloudDelta({
      clinicId: 'PHC-TENALI-01',
      limit: 50,
      storePath: tmpStore,
    })
    assert.ok(delta.patients.length >= 1)
    assert.ok(delta.visits.length >= 1)

    // Cross-clinic / concurrent version conflict preservation
    await updatePatientDemographicsOffline(
      patient.id,
      { villageOrDistrict: 'Repalle' },
      doctorA,
    )
    const conflictRes = await runSyncEngineOffline({
      session: doctorA,
      clinicId: 'PHC-OTHER-99', // different clinic boundary!
      transport: async (operations) =>
        processCloudSyncBatch({
          clinicId: 'PHC-OTHER-99',
          clinicianId: doctorA.clinicianId,
          operations,
          storePath: tmpStore,
        }),
    })
    assert.equal(conflictRes.conflicts, 1)
    const conflicts = await getSyncConflictsOffline()
    assert.equal(conflicts.length, 1)
    assert.equal(conflicts[0].status, 'pending_review')
    await resolveSyncConflictOffline(conflicts[0].id, 'resolved_keep_local')
  } finally {
    if (fs.existsSync(tmpStore)) fs.unlinkSync(tmpStore)
  }
})

test('E2E encrypted backup, wrong passphrase/tamper rejection, restore, and optional IPFS unavailable behavior', async () => {
  const tmpStore = path.join(
    os.tmpdir(),
    `zaomni-backup-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  )

  try {
    const passphrase = 'Strong-Clinic-Passphrase-2026!'
    const envelope = await exportEncryptedBackupOffline({
      clinicId: 'PHC-TENALI-01',
      passphrase,
      session: doctorA,
    })

    // Wrong passphrase rejected
    await assert.rejects(
      decryptBackupEnvelope(envelope, 'Wrong-Passphrase-12345'),
      /decryption failed/i,
    )

    // Corrupted backup rejected
    const tampered = {
      ...envelope,
      ciphertext: envelope.ciphertext.slice(0, -4) + 'ZZZZ',
    }
    await assert.rejects(
      decryptBackupEnvelope(tampered, passphrase),
      /integrity check failed/i,
    )

    // Optional IPFS refuses plaintext & degrades cleanly when unconfigured
    const ipfs = new OptionalLighthouseIpfsAdapter({ apiKey: null })
    await assert.rejects(
      ipfs.uploadEncryptedBackup({ ...envelope, ciphertext: '' }),
      /only encrypted backup envelopes/i,
    )
    const ipfsRes = await ipfs.uploadEncryptedBackup(envelope)
    assert.equal(ipfsRes.available, false)
    assert.equal(ipfsRes.status, 'ipfs_unavailable')

    // Save & list encrypted backup in cloud store
    saveCloudEncryptedBackup({
      clinicId: 'PHC-TENALI-01',
      clinicianId: doctorA.clinicianId,
      envelope,
      storePath: tmpStore,
    })
    const list = listCloudEncryptedBackups({
      clinicId: 'PHC-TENALI-01',
      storePath: tmpStore,
    })
    assert.equal(list.length, 1)
    const fetched = getCloudEncryptedBackupById({
      clinicId: 'PHC-TENALI-01',
      backupId: envelope.backupId,
      storePath: tmpStore,
    })
    assert.ok(fetched)

    // Restore into clean DB and verify Merkle versions preserved
    const db = getSwasthyaDb()
    await db.patients.clear()
    await db.visits.clear()
    await db.recordVersions.clear()

    const restored = await restoreEncryptedBackupOffline({
      envelope: fetched,
      passphrase,
      approveRestore: true,
      session: doctorA,
    })
    assert.ok(restored.restoredPatients >= 1)
    assert.ok(restored.restoredVisits >= 1)
    const versionsAfter = await getRecordVersionsOffline()
    assert.ok(versionsAfter.length >= 1)
  } finally {
    if (fs.existsSync(tmpStore)) fs.unlinkSync(tmpStore)
  }
})
