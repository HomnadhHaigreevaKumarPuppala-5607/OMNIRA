import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  generatePatientCode,
  isAuthorizedClinician,
  isDuplicatePatient,
  isDuplicateVisit,
  validatePatientInput,
  validateVisitInput,
} from '../src/lib/swasthyaValidation.ts'
import {
  createVisitOffline,
  getPendingSyncCountOffline,
  getVisitsForPatientOffline,
  registerPatientOffline,
  resetSwasthyaDbForTest,
  searchPatientsOffline,
  updatePatientDemographicsOffline,
} from '../src/offline/swasthyaDb.ts'

const root = path.resolve(process.cwd())

const clinicianSession = {
  clinicianId: 'MO-TEST-01',
  clinicianName: 'Dr. Anitha Rao',
  role: 'doctor',
  authenticated: true,
}

const viewerSession = {
  clinicianId: 'VIEW-01',
  clinicianName: 'Read Only',
  role: 'viewer',
  authenticated: true,
}

test('authorization guard blocks viewer and unauthenticated users', () => {
  assert.equal(isAuthorizedClinician(clinicianSession), true)
  assert.equal(isAuthorizedClinician(viewerSession), false)
  assert.equal(isAuthorizedClinician(null), false)
})

test('patient validation enforces consent, emergency contact consent, and allergy status', () => {
  const code = generatePatientCode()
  assert.match(code, /^SP-\d{8}-[A-Z0-9]{4}$/)

  const invalid = validatePatientInput({
    fullName: 'A',
    ageYears: 150,
    sex: 'female',
    phone: '12',
    villageOrDistrict: '',
    emergencyContactName: 'Ravi',
    emergencyContactPhone: '+919000000010',
    emergencyContactConsent: false,
    allergiesStatus: 'has_allergies',
    allergies: [],
    medicalHistory: '',
    consentRecorded: false,
    consentNote: '',
    accessScope: 'clinic_team',
  })
  assert.ok(invalid.length >= 6)
})

test('duplicate patient and visit helpers detect collisions', () => {
  assert.equal(
    isDuplicatePatient(
      [{ fullName: 'Lakshmi Devi', phone: '+91 9000000001' }],
      { fullName: ' lakshmi devi ', phone: '+919000000001' },
    ),
    true,
  )
  assert.equal(
    isDuplicateVisit(
      [{ patientId: 'p1', visitDateTime: '2026-12-11T12:00' }],
      { patientId: 'p1', visitDateTime: '2026-12-11T12:00' },
    ),
    true,
  )
})

test('visit validation enforces clinician fields, BP format, and voice consent', () => {
  const errors = validateVisitInput({
    patientId: 'p1',
    patientCode: 'SP-20261211-ABCD',
    visitDateTime: '2026-12-11T12:00',
    bloodPressure: 'bad-bp',
    bloodGlucoseMgDl: 110,
    weightKg: 60,
    symptomsReported: 'Fever',
    clinicalObservations: 'Temp 100.4F',
    clinicianDiagnosis: '',
    clinicianPrescription: 'Paracetamol',
    allergiesAtVisit: [],
    followUpInstructions: 'Hydrate',
    voiceNoteConsent: false,
    hasVoiceNote: true,
    clinicianId: 'MO-TEST-01',
    clinicianName: '',
    clinicianRole: 'doctor',
  })
  assert.ok(errors.some((e) => e.includes('Blood pressure')))
  assert.ok(errors.some((e) => e.includes('diagnosis')))
  assert.ok(errors.some((e) => e.includes('Clinician identity')))
  assert.ok(errors.some((e) => e.includes('consent')))
})

test('Dexie IndexedDB end-to-end offline persistence, reload survival, and append-only visits', async () => {
  // Unauthorized viewer cannot register patient
  await assert.rejects(
    registerPatientOffline(
      {
        fullName: 'Test Patient',
        ageYears: 32,
        sex: 'male',
        phone: '+919000000055',
        villageOrDistrict: 'Vijayawada',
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
      viewerSession,
    ),
    /Unauthorized/,
  )

  const patient = await registerPatientOffline(
    {
      fullName: 'Sita Mahalakshmi (Demo)',
      ageYears: 29,
      sex: 'female',
      phone: '+919000000077',
      villageOrDistrict: 'Mangalagiri',
      emergencyContactName: 'Kiran (Demo)',
      emergencyContactPhone: '+919000000078',
      emergencyContactConsent: true,
      allergiesStatus: 'has_allergies',
      allergies: ['Sulfa'],
      medicalHistory: 'Mild anemia',
      consentRecorded: true,
      consentNote: 'Verbal consent recorded',
      accessScope: 'clinic_team',
      isDemo: true,
    },
    clinicianSession,
  )
  assert.match(patient.patientCode, /^SP-\d{8}-[A-Z0-9]{4}$/)

  // Duplicate patient blocked
  await assert.rejects(
    registerPatientOffline(
      {
        fullName: 'Sita Mahalakshmi (Demo)',
        ageYears: 29,
        sex: 'female',
        phone: '+919000000077',
        villageOrDistrict: 'Mangalagiri',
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
      clinicianSession,
    ),
    /already exists/,
  )

  // Search works offline
  const found = await searchPatientsOffline('Mangalagiri')
  assert.equal(found.length, 1)
  assert.equal(found[0].id, patient.id)

  // Demographic edit increments version
  const updated = await updatePatientDemographicsOffline(
    patient.id,
    { villageOrDistrict: 'Guntur' },
    clinicianSession,
  )
  assert.equal(updated.version, 2)

  // Create two visits offline
  await createVisitOffline(
    {
      patientId: patient.id,
      patientCode: patient.patientCode,
      visitDateTime: '2026-12-11T09:00',
      bloodPressure: '116/74',
      bloodGlucoseMgDl: 92,
      weightKg: 54,
      symptomsReported: 'Fatigue',
      clinicalObservations: 'Pallor mild',
      clinicianDiagnosis: 'Iron deficiency anemia',
      clinicianPrescription: 'IFA 100mg OD',
      allergiesAtVisit: ['Sulfa'],
      followUpInstructions: 'Review in 2 weeks',
      voiceNoteConsent: false,
      clinicianId: clinicianSession.clinicianId,
      clinicianName: clinicianSession.clinicianName,
      clinicianRole: clinicianSession.role,
      isDemo: true,
    },
    null,
    clinicianSession,
  )

  await createVisitOffline(
    {
      patientId: patient.id,
      patientCode: patient.patientCode,
      visitDateTime: '2026-12-11T11:30',
      bloodPressure: '118/76',
      bloodGlucoseMgDl: 95,
      weightKg: 54.5,
      symptomsReported: 'Feeling better',
      clinicalObservations: 'Vitals stable',
      clinicianDiagnosis: 'Improving anemia',
      clinicianPrescription: 'Continue IFA',
      allergiesAtVisit: ['Sulfa'],
      followUpInstructions: 'Review in 4 weeks',
      voiceNoteConsent: false,
      clinicianId: clinicianSession.clinicianId,
      clinicianName: clinicianSession.clinicianName,
      clinicianRole: clinicianSession.role,
      isDemo: true,
    },
    null,
    clinicianSession,
  )

  // Simulate app close + reload offline
  resetSwasthyaDbForTest()

  const reloadedPatients = await searchPatientsOffline(patient.patientCode)
  assert.equal(reloadedPatients.length, 1)
  assert.equal(reloadedPatients[0].villageOrDistrict, 'Guntur')
  assert.equal(reloadedPatients[0].version, 2)

  const reloadedVisits = await getVisitsForPatientOffline(patient.id)
  assert.equal(reloadedVisits.length, 2)
  assert.equal(reloadedVisits[0].visitDateTime, '2026-12-11T11:30')
  assert.equal(reloadedVisits[1].visitDateTime, '2026-12-11T09:00')

  const pending = await getPendingSyncCountOffline()
  assert.equal(pending, 3) // 1 patient + 2 visits
})

test('SwasthyaPocket EHR does not store PHI in localStorage', () => {
  const dbSrc = fs.readFileSync(
    path.join(root, 'src', 'offline', 'swasthyaDb.ts'),
    'utf8',
  )
  const uiSrc = fs.readFileSync(
    path.join(
      root,
      'src',
      'components',
      'Modules',
      'SwasthyaPocket',
      'SwasthyaEhrApp.tsx',
    ),
    'utf8',
  )
  assert.equal(/localStorage\./.test(dbSrc), false)
  assert.equal(/localStorage\./.test(uiSrc), false)
})
