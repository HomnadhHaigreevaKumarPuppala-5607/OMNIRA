import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import QRCode from 'qrcode'
import {
  createEncryptedQrBundle,
  decryptQrFrames,
  generateTransferSecret,
  parseQrFrame,
} from '../src/lib/qrTransferCrypto.ts'
import {
  commitTransferImportOffline,
  createVisitOffline,
  getTransferAuditLogsOffline,
  getVisitsForPatientOffline,
  previewTransferImportOffline,
  registerPatientOffline,
  resetSwasthyaDbForTest,
  searchPatientsOffline,
} from '../src/offline/swasthyaDb.ts'

const doctorA = {
  clinicianId: 'DOC-A-01',
  clinicianName: 'Dr. Anitha Rao',
  role: 'doctor',
  authenticated: true,
}

const doctorB = {
  clinicianId: 'DOC-B-02',
  clinicianName: 'Dr. Vikram Kumar',
  role: 'doctor',
  authenticated: true,
}

const viewer = {
  clinicianId: 'VIEW-01',
  clinicianName: 'Viewer',
  role: 'viewer',
  authenticated: true,
}

test('QR encryption, QR image generation, payload sizing, and decryption round-trip', async () => {
  const secret = generateTransferSecret()
  assert.match(secret, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/)

  const patient = await registerPatientOffline(
    {
      fullName: 'Padma Kumari (Demo)',
      ageYears: 31,
      sex: 'female',
      phone: '+919000000101',
      villageOrDistrict: 'Tenali',
      emergencyContactName: 'Suresh',
      emergencyContactPhone: '+919000000102',
      emergencyContactConsent: true,
      allergiesStatus: 'has_allergies',
      allergies: ['Penicillin'],
      medicalHistory: 'Gestational hypertension history',
      consentRecorded: true,
      consentNote: 'Consent signed',
      accessScope: 'clinic_team',
      isDemo: true,
    },
    doctorA,
  )

  const visit = await createVisitOffline(
    {
      patientId: patient.id,
      patientCode: patient.patientCode,
      visitDateTime: '2026-12-11T10:00',
      bloodPressure: '132/84',
      bloodGlucoseMgDl: 108,
      weightKg: 61,
      symptomsReported: 'Mild headache',
      clinicalObservations: 'BP slightly elevated',
      clinicianDiagnosis: 'Gestational hypertension monitoring',
      clinicianPrescription: 'Follow PHC protocol',
      allergiesAtVisit: ['Penicillin'],
      followUpInstructions: 'Check BP in 48 hours',
      voiceNoteConsent: false,
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      clinicianRole: doctorA.role,
      isDemo: true,
    },
    null,
    doctorA,
  )

  const bundle = await createEncryptedQrBundle({
    patient,
    selectedVisits: [visit],
    senderClinician: {
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      role: doctorA.role,
    },
    sourceDeviceClinic: 'Tenali PHC',
    consentRecorded: true,
    consentNote: 'Patient approved transfer',
    secret,
    ttlMinutes: 15,
    includeMedicalHistory: true,
    includeEmergencyContact: true,
  })

  // Secret must NOT appear inside QR frames
  assert.equal(bundle.frames.some((f) => f.includes(secret)), false)
  assert.ok(bundle.partCount >= 1 && bundle.partCount <= 12)

  // Verify actual QR SVG rendering succeeds
  const svg = await QRCode.toString(bundle.frames[0], { type: 'svg' })
  assert.ok(svg.includes('<svg'))

  // Decrypt on receiving side
  const decrypted = await decryptQrFrames(bundle.frames, secret)
  assert.equal(decrypted.patient.patientCode, patient.patientCode)
  assert.equal(decrypted.visits.length, 1)
  assert.equal(decrypted.canonicalSha256, bundle.canonicalSha256)
})

test('rejects wrong secret, invalid QR, tampered payload, expired package, and incomplete multi-part', async () => {
  const secret = generateTransferSecret()
  const patient = await registerPatientOffline(
    {
      fullName: 'Raju (Demo)',
      ageYears: 45,
      sex: 'male',
      phone: '+919000000201',
      villageOrDistrict: 'Guntur',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactConsent: false,
      allergiesStatus: 'none_known',
      allergies: [],
      medicalHistory: 'Type 2 diabetes',
      consentRecorded: true,
      consentNote: 'Signed',
      accessScope: 'clinic_team',
      isDemo: true,
    },
    doctorA,
  )

  const visit = await createVisitOffline(
    {
      patientId: patient.id,
      patientCode: patient.patientCode,
      visitDateTime: '2026-12-11T10:30',
      bloodPressure: '126/80',
      bloodGlucoseMgDl: 154,
      weightKg: 72,
      symptomsReported: 'Routine sugar check',
      clinicalObservations: 'Foot exam normal',
      clinicianDiagnosis: 'Type 2 DM',
      clinicianPrescription: 'Metformin 500mg BD',
      allergiesAtVisit: [],
      followUpInstructions: 'Fasting glucose next month',
      voiceNoteConsent: false,
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      clinicianRole: doctorA.role,
      isDemo: true,
    },
    null,
    doctorA,
  )

  const bundle = await createEncryptedQrBundle({
    patient,
    selectedVisits: [visit],
    senderClinician: {
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      role: doctorA.role,
    },
    sourceDeviceClinic: 'Guntur CHC',
    consentRecorded: true,
    consentNote: 'Signed',
    secret,
    ttlMinutes: 10,
    includeMedicalHistory: true,
    includeEmergencyContact: false,
  })

  // Wrong secret
  await assert.rejects(
    decryptQrFrames(bundle.frames, 'ZZZZ-ZZZZ-ZZZZ'),
    /Decryption failed/,
  )

  // Invalid QR format
  assert.throws(() => parseQrFrame('NOT_A_VALID_QR'), /Invalid QR format/)

  // Tampered frame
  const tampered = [...bundle.frames]
  tampered[0] = tampered[0].slice(0, -4) + 'AAAA'
  await assert.rejects(
    decryptQrFrames(tampered, secret),
    /integrity/,
  )

  // Expired transfer (simulate 1 hour later)
  const future = new Date(Date.now() + 3600_000)
  await assert.rejects(
    decryptQrFrames(bundle.frames, secret, future),
    /expired/,
  )

  // Multi-part missing frame check
  const bigHistory = 'Long clinical summary note. '.repeat(90)
  const multiPatient = { ...patient, medicalHistory: bigHistory }
  const multiBundle = await createEncryptedQrBundle({
    patient: multiPatient,
    selectedVisits: [visit],
    senderClinician: {
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      role: doctorA.role,
    },
    sourceDeviceClinic: 'Guntur CHC',
    consentRecorded: true,
    consentNote: 'Signed',
    secret,
    includeMedicalHistory: true,
  })
  if (multiBundle.partCount > 1) {
    await assert.rejects(
      decryptQrFrames(multiBundle.frames.slice(0, -1), secret),
      /Incomplete transfer/,
    )
  }
})

test('import approval, conflict/duplicate preservation, replay blocking, unauthorized guard, and restart persistence', async () => {
  const secret = generateTransferSecret()
  const patient = await registerPatientOffline(
    {
      fullName: 'Meena (Demo)',
      ageYears: 24,
      sex: 'female',
      phone: '+919000000301',
      villageOrDistrict: 'Repalle',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactConsent: false,
      allergiesStatus: 'unknown',
      allergies: [],
      medicalHistory: 'Asthma',
      consentRecorded: true,
      consentNote: 'Signed',
      accessScope: 'clinic_team',
      isDemo: true,
    },
    doctorA,
  )

  const v1 = await createVisitOffline(
    {
      patientId: patient.id,
      patientCode: patient.patientCode,
      visitDateTime: '2026-12-11T08:00',
      bloodPressure: '110/70',
      bloodGlucoseMgDl: null,
      weightKg: 50,
      symptomsReported: 'Wheezing',
      clinicalObservations: 'Bilateral rhonchi',
      clinicianDiagnosis: 'Mild asthma exacerbation',
      clinicianPrescription: 'Salbutamol MDI PRN',
      allergiesAtVisit: [],
      followUpInstructions: 'Avoid dust',
      voiceNoteConsent: false,
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      clinicianRole: doctorA.role,
      isDemo: true,
    },
    null,
    doctorA,
  )

  const bundle = await createEncryptedQrBundle({
    patient,
    selectedVisits: [v1],
    senderClinician: {
      clinicianId: doctorA.clinicianId,
      clinicianName: doctorA.clinicianName,
      role: doctorA.role,
    },
    sourceDeviceClinic: 'Repalle PHC',
    consentRecorded: true,
    consentNote: 'Signed',
    secret,
    includeMedicalHistory: true,
  })

  const decrypted = await decryptQrFrames(bundle.frames, secret)

  // Unauthorized viewer cannot preview or import
  await assert.rejects(
    previewTransferImportOffline(decrypted, viewer),
    /Unauthorized/,
  )
  await assert.rejects(
    commitTransferImportOffline(decrypted, true, viewer),
    /Unauthorized/,
  )

  // Existing patient match & duplicate visit detection
  const preview = await previewTransferImportOffline(decrypted, doctorB)
  assert.ok(preview.matchedExistingPatient !== null)
  assert.equal(preview.duplicateVisitIds.length, 1)
  assert.equal(preview.newVisits.length, 0)

  // Approve import -> skips duplicate, records audit, blocks replay
  const res = await commitTransferImportOffline(decrypted, true, doctorB)
  assert.equal(res.outcome, 'imported')
  assert.equal(res.skippedDuplicateCount, 1)

  // Replay attempt blocked
  await assert.rejects(
    commitTransferImportOffline(decrypted, true, doctorB),
    /Replay blocked/,
  )

  // Simulate app restart and verify persistence + audit log
  resetSwasthyaDbForTest()
  const persistedPatients = await searchPatientsOffline(patient.patientCode)
  assert.equal(persistedPatients.length, 1)
  const persistedVisits = await getVisitsForPatientOffline(patient.id)
  assert.equal(persistedVisits.length, 1)
  const logs = await getTransferAuditLogsOffline()
  assert.ok(logs.some((l) => l.transferId === bundle.transferId && l.outcome === 'imported'))
})
