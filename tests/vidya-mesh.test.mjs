import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'

import {
  buildVidyaKnowledgePack,
  loadVidyaKnowledgeFromDisk,
  validateVidyaDatasetPayload,
} from '../src/lib/vidyaDatasetPipeline.ts'
import {
  computeVidyaAnalytics,
  evaluateQuizSubmission,
  generateStudyPlan,
  selectQuizQuestions,
  validateGeneratedQuestionDraft,
  validateStudentProfile,
} from '../src/lib/vidyaDomain.ts'
import { retrieveVidyaChunks, runVidyaTutorQuery } from '../src/lib/vidyaRag.ts'
import {
  getLatestLearningPack,
  getStudentProfile,
  getVidyaDb,
  listQuizAttempts,
  saveDownloadedLearningPack,
  saveQuizAttempt,
  saveStudentProfile,
} from '../src/offline/vidyaDb.ts'
import packHandler from '../src/pages/api/v1/vidya/pack.ts'
import ragHandler from '../src/pages/api/v1/vidya/rag.ts'
import generateHandler from '../src/pages/api/v1/vidya/generate.ts'
import syncHandler, { resetVidyaSyncServerStateForTests } from '../src/pages/api/v1/vidya/sync.ts'
import adminIngestHandler from '../src/pages/api/v1/vidya/admin/ingest.ts'

function createMockReqRes(method = 'GET', body = {}, query = {}, headers = {}) {
  const req = { method, body, query, headers }
  let statusCode = 200
  let jsonPayload = null
  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(payload) {
      jsonPayload = payload
      return this
    },
    setHeader() {},
  }
  return { req, res, getResult: () => ({ statusCode, body: jsonPayload }) }
}

test('1. Dataset validation, deduplication, and SHA-256 learning pack build', async () => {
  const raw = loadVidyaKnowledgeFromDisk()
  const checked = validateVidyaDatasetPayload(raw)
  assert.equal(checked.valid, true)
  assert.ok(checked.syllabi.length >= 4)
  assert.ok(checked.studyNotes.length >= 6)
  assert.ok(checked.questionBank.length >= 6)

  const pack = await buildVidyaKnowledgePack(raw)
  assert.equal(pack.module, 'vidya')
  assert.equal(pack.sha256.length, 64)
  assert.ok(pack.skillPaths.length >= 3)
})

test('2. Student profile validation & Dexie persistence across DB reopen', async () => {
  const bad = validateStudentProfile({ displayName: 'A', subjects: [], dailyStudyMinutes: 5 })
  assert.equal(bad.valid, false)

  const dbName = `VidyaTestDB_${Date.now()}`
  const db1 = getVidyaDb(dbName)
  const profile = {
    studentId: 'stu-test-1',
    displayName: 'Kiran Kumar',
    educationCategory: 'school',
    boardOrUniversity: 'State Board',
    courseOrDegree: 'Class 10',
    subjects: ['Physical Science & Biology'],
    preferredLang: 'te',
    learningGoals: 'Board exam prep',
    examTargets: 'SSC 2027',
    dailyStudyMinutes: 120,
    skillLevel: 'intermediate',
    updatedAt: new Date().toISOString(),
  }
  assert.equal(validateStudentProfile(profile).valid, true)
  await saveStudentProfile(db1, profile)
  const raw = loadVidyaKnowledgeFromDisk()
  const pack = await buildVidyaKnowledgePack(raw)
  await saveDownloadedLearningPack(db1, pack)
  db1.close()

  // Simulate app restart
  const db2 = getVidyaDb(dbName)
  const restoredProfile = await getStudentProfile(db2, 'stu-test-1')
  const restoredPack = await getLatestLearningPack(db2)
  assert.equal(restoredProfile?.displayName, 'Kiran Kumar')
  assert.equal(restoredPack?.sha256, pack.sha256)
  db2.close()
})

test('3. Syllabus-aware RAG retrieval (EN + TE) & offline fallback', async () => {
  const raw = loadVidyaKnowledgeFromDisk()
  const pack = await buildVidyaKnowledgePack(raw)

  const teChunks = retrieveVidyaChunks({
    query: 'ఓం నియమం విద్యుత్',
    lang: 'te',
    notes: pack.studyNotes,
    syllabi: pack.syllabi,
  })
  assert.ok(teChunks.length >= 1)
  assert.equal(teChunks[0].lang, 'te')

  const offlineResp = await runVidyaTutorQuery({
    query: "Ohm's law parallel resistors",
    lang: 'en',
    notes: pack.studyNotes,
    syllabi: pack.syllabi,
    isOnline: false,
  })
  assert.equal(offlineResp.aiStatus, 'offline_curated_fallback')
  assert.equal(offlineResp.verifiedSyllabusContextUsed, true)
  assert.ok(offlineResp.citations.length >= 1)
})

test('4. Practice quiz engine evaluates all 6 question types & prevents duplicate submission', async () => {
  const raw = loadVidyaKnowledgeFromDisk()
  const pack = await buildVidyaKnowledgePack(raw)
  const qs = selectQuizQuestions(pack.questionBank, { lang: 'en', seed: 42 })
  assert.ok(qs.length >= 6)

  const answers = {
    'q-ohm-mcq-1': '10 V',
    'q-circuit-multi-1': [
      'Voltage across each resistor is identical',
      'Equivalent resistance is smaller than the smallest individual resistor',
      '1/R_eq equals the sum of reciprocals 1/R_i',
    ],
    'q-photo-tf-1': 'True',
    'q-deriv-fill-1': '4x^3',
    'q-bsearch-short-1': 'The array must be sorted',
    'q-pct-num-1': 999, // intentionally wrong to test incorrect tracking
  }

  const summary = evaluateQuizSubmission({
    attemptId: 'att-unique-1',
    studentId: 'stu-test-1',
    mode: 'full_mock',
    questions: qs,
    answers,
    startedAt: new Date().toISOString(),
  })

  assert.equal(summary.correctCount, 5)
  assert.equal(summary.totalQuestions, 6)
  assert.deepEqual(summary.incorrectQuestionIds, ['q-pct-num-1'])

  assert.throws(() =>
    evaluateQuizSubmission({
      attemptId: 'att-unique-1',
      studentId: 'stu-test-1',
      mode: 'full_mock',
      questions: qs,
      answers,
      startedAt: new Date().toISOString(),
      completedAttemptIds: ['att-unique-1'],
    }),
  )

  const db = getVidyaDb(`VidyaQuizDB_${Date.now()}`)
  await saveQuizAttempt(db, summary)
  const saved = await listQuizAttempts(db)
  assert.equal(saved.length, 1)
  await assert.rejects(() => saveQuizAttempt(db, summary))
  db.close()
})

test('5. Study planner, analytics, and AI draft safety gate', async () => {
  const raw = loadVidyaKnowledgeFromDisk()
  const pack = await buildVidyaKnowledgePack(raw)
  const sciSyllabus = pack.syllabi[0]

  const plan = generateStudyPlan({
    planId: 'plan-1',
    studentId: 'stu-test-1',
    syllabus: sciSyllabus,
    examDate: '2026-12-31',
    dailyStudyMinutes: 60,
    completedTopicIds: ['top-power'],
    nowIso: '2026-12-01T00:00:00.000Z',
  })
  assert.ok(plan.items.length >= 2)
  assert.ok(plan.disclaimer.includes('Does not guarantee'))

  const analytics = computeVidyaAnalytics({
    attempts: [
      {
        attemptId: 'a1',
        studentId: 'stu-1',
        mode: 'topic_quiz',
        startedAt: '2026-12-01',
        submittedAt: '2026-12-01',
        totalQuestions: 2,
        correctCount: 1,
        accuracyPct: 50,
        results: [
          {
            questionId: 'q1',
            topicId: 'top-ohm-law',
            subject: 'Science',
            userAnswer: '10 V',
            correctAnswer: '10 V',
            isCorrect: true,
            explanation: 'ok',
            aiGenerated: false,
          },
          {
            questionId: 'q2',
            topicId: 'top-percentage',
            subject: 'Math',
            userAnswer: '100',
            correctAnswer: '162',
            isCorrect: false,
            explanation: 'no',
            aiGenerated: false,
          },
        ],
        incorrectQuestionIds: ['q2'],
        syncStatus: 'pending',
      },
    ],
    completedTopicIds: ['top-power'],
    totalTopicsCount: 3,
    studyMinutesTotal: 45,
    studyStreakDays: 1,
  })
  assert.equal(analytics.averageScorePct, 50)
  assert.equal(analytics.weakTopics[0].topicId, 'top-percentage')

  // AI draft safety check
  const draftCheck = validateGeneratedQuestionDraft({
    prompt: 'What is the SI unit of electrical resistance?',
    correctAnswer: 'Ohm',
    explanation: 'Resistance is measured in Ohms.',
    validationStatus: 'reviewed', // attempt to auto-publish must be overridden
  })
  assert.equal(draftCheck.valid, true)
  assert.equal(draftCheck.sanitized?.aiGenerated, true)
  assert.equal(draftCheck.sanitized?.validationStatus, 'pending')
})

test('6. VidyaMesh API routes: pack, rag, generate, sync idempotency & RBAC ingest', async () => {
  resetVidyaSyncServerStateForTests()

  // Pack GET
  const packCall = createMockReqRes('GET', {}, { installedVersion: '0.9.0' })
  await packHandler(packCall.req, packCall.res)
  assert.equal(packCall.getResult().statusCode, 200)
  assert.equal(packCall.getResult().body.updateAvailable, true)

  // RAG POST (offline)
  const ragCall = createMockReqRes('POST', {
    query: 'binary search sorted array',
    lang: 'en',
    isOnline: false,
  })
  await ragHandler(ragCall.req, ragCall.res)
  assert.equal(ragCall.getResult().statusCode, 200)
  assert.equal(ragCall.getResult().body.aiStatus, 'offline_curated_fallback')

  // Generate POST (must not auto-publish)
  const genCall = createMockReqRes('POST', { topicId: 'top-ohm-law', lang: 'en', isOnline: false })
  await generateHandler(genCall.req, genCall.res)
  assert.equal(genCall.getResult().statusCode, 200)
  assert.equal(genCall.getResult().body.autoPublishedToSharedBank, false)
  assert.equal(genCall.getResult().body.draft.validationStatus, 'pending')

  // Sync POST idempotency
  const ops = [
    {
      opId: 'op-1',
      entityType: 'quiz_attempt',
      entityId: 'att-1',
      idempotencyKey: 'quiz:att-1',
    },
  ]
  const sync1 = createMockReqRes('POST', { operations: ops })
  await syncHandler(sync1.req, sync1.res)
  assert.equal(sync1.getResult().body.acknowledged[0].status, 'accepted')

  const sync2 = createMockReqRes('POST', { operations: ops })
  await syncHandler(sync2.req, sync2.res)
  assert.equal(sync2.getResult().body.acknowledged[0].status, 'duplicate_ignored')

  // RBAC admin ingest
  const raw = loadVidyaKnowledgeFromDisk()
  const nonAdmin = createMockReqRes('POST', { action: 'ingest_dataset', dataset: raw }, {}, { 'x-zeroai-role': 'student' })
  await adminIngestHandler(nonAdmin.req, nonAdmin.res)
  assert.equal(nonAdmin.getResult().statusCode, 403)

  const adminOk = createMockReqRes('POST', { action: 'ingest_dataset', dataset: raw }, {}, { 'x-zeroai-role': 'system_admin' })
  await adminIngestHandler(adminOk.req, adminOk.res)
  assert.equal(adminOk.getResult().statusCode, 200)
})
