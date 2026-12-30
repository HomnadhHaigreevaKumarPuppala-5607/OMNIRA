import 'fake-indexeddb/auto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildSmsShareBody,
  validateEmergencyContact,
} from '../src/lib/aapdaDomain.ts'
import {
  fetchOfficialDisasterAlerts,
  flagCommunityReportAbuse,
  loadAapdaPackFromDisk,
  moderateCommunityReport,
  submitCommunityReport,
  syncAapdaSosBatch,
} from '../src/lib/aapdaAlertsAndStore.ts'
import { runAapdaRagQuery } from '../src/lib/aapdaRag.ts'
import {
  getEmergencyContactsOffline,
  getSosEventsOffline,
  resetAapdaDbForTest,
  saveAapdaPackOffline,
  saveEmergencyContactOffline,
  searchAapdaGuidesOffline,
  syncAapdaQueueOffline,
  triggerSosEventOffline,
  updateSosStateOffline,
} from '../src/offline/aapdaDb.ts'

test('emergency contact validation and SMS fallback formatting', () => {
  const errs = validateEmergencyContact({
    name: 'A',
    phone: '123',
    relationship: 'Family',
    preferredMethod: 'sms',
    priority: 1,
    active: true,
    userPermissionGranted: false,
  })
  assert.equal(errs.length, 3)

  const sms = buildSmsShareBody({
    category: 'flood',
    location: {
      mode: 'manual_landmark',
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      capturedAt: null,
      manualLandmark: 'Near ZP High School, Tenali',
      consentForSharing: false,
    },
    senderLabel: 'Ravi',
  })
  assert.ok(sms.includes('FLOOD'))
  assert.ok(sms.includes('Near ZP High School, Tenali'))
})

test('offline SOS creation, duplicate prevention, restart persistence, and sync retry', async () => {
  const tmpStore = path.join(
    os.tmpdir(),
    `zaomni-aapda-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  )

  try {
    await saveEmergencyContactOffline({
      name: 'Sita (Demo)',
      phone: '+919000000801',
      relationship: 'Spouse',
      preferredMethod: 'both',
      priority: 1,
      active: true,
      userPermissionGranted: true,
    })

    const fixedClientId = 'sos-idem-001'
    const ev1 = await triggerSosEventOffline({
      userId: 'user-demo-1',
      category: 'cyclone',
      notes: 'Water entering house',
      location: {
        mode: 'manual_landmark',
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        capturedAt: null,
        manualLandmark: 'Ward 4 Temple Street',
        consentForSharing: true,
      },
      clientEventId: fixedClientId,
    })
    assert.equal(ev1.state, 'awaiting_notification')
    assert.equal(ev1.notifications.length, 1)

    // Duplicate clientEventId returns same event without creating duplicate
    const evDup = await triggerSosEventOffline({
      userId: 'user-demo-1',
      category: 'cyclone',
      notes: 'Water entering house',
      location: ev1.location,
      clientEventId: fixedClientId,
    })
    assert.equal(evDup.id, ev1.id)

    await updateSosStateOffline(ev1.id, 'notification_attempted')

    // Simulate app restart offline
    resetAapdaDbForTest()

    const contactsAfter = await getEmergencyContactsOffline()
    assert.equal(contactsAfter.length, 1)
    const eventsAfter = await getSosEventsOffline()
    assert.equal(eventsAfter.length, 1)
    assert.equal(eventsAfter[0].state, 'notification_attempted')

    // Failed sync keeps record safe
    const fail = await syncAapdaQueueOffline({
      userId: 'user-demo-1',
      transport: async () => {
        throw new Error('OFFLINE')
      },
    })
    assert.equal(fail.failed, 1)

    // Reconnect -> idempotent sync succeeds
    const ok = await syncAapdaQueueOffline({
      userId: 'user-demo-1',
      transport: async (ops) =>
        syncAapdaSosBatch({
          userId: 'user-demo-1',
          operations: ops,
          storePath: tmpStore,
        }),
    })
    assert.equal(ok.synced, 1)
    assert.equal(ok.failed, 0)
  } finally {
    if (fs.existsSync(tmpStore)) fs.unlinkSync(tmpStore)
  }
})

test('official alert unconfigured/stale handling, offline pack search, RAG citations, and community report moderation', async () => {
  const unconfigured = await fetchOfficialDisasterAlerts({})
  assert.equal(unconfigured.status, 'unconfigured')
  assert.equal(unconfigured.alerts.length, 0)

  const cached = {
    status: 'live',
    provider: 'IMD',
    fetchedAt: '2026-12-11T05:00:00.000Z',
    staleWarning: null,
    alerts: [],
  }
  const stale = await fetchOfficialDisasterAlerts({ cached })
  assert.equal(stale.status, 'cached_stale')

  const pack = await loadAapdaPackFromDisk()
  assert.ok(pack.guides.length >= 6)
  assert.ok(
    pack.verifiedResources.every(
      (r) => r.verificationStatus === 'verified_official',
    ),
  )
  await saveAapdaPackOffline(pack)

  const floodGuides = await searchAapdaGuidesOffline('flood', 'en')
  assert.ok(floodGuides.length >= 1)

  const rag = await runAapdaRagQuery({
    query: 'What should I do during a flood?',
    lang: 'en',
    guides: pack.guides,
    isOnline: false,
  })
  assert.equal(rag.aiStatus, 'offline_curated_fallback')
  assert.ok(rag.citations.length >= 1)
  assert.ok(rag.immediateSafetyLine.includes('112'))

  // Community report moderation & RBAC
  const tmpStore = path.join(
    os.tmpdir(),
    `zaomni-rep-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  )
  try {
    const rep = submitCommunityReport({
      category: 'flooded_road',
      description: 'Main bridge waterlogged 2 feet',
      approximateArea: 'Tenali Bypass',
      reporterRef: 'anon-01',
      storePath: tmpStore,
    })
    assert.equal(rep.status, 'pending_review')

    assert.throws(
      () =>
        moderateCommunityReport({
          reportId: rep.id,
          status: 'verified',
          moderatorRole: 'patient',
          storePath: tmpStore,
        }),
      /Unauthorized/,
    )

    const flagged = flagCommunityReportAbuse({
      reportId: rep.id,
      storePath: tmpStore,
    })
    assert.equal(flagged.abuseFlags, 1)

    const verified = moderateCommunityReport({
      reportId: rep.id,
      status: 'verified',
      moderatorRole: 'district_admin',
      storePath: tmpStore,
    })
    assert.equal(verified.status, 'verified')
  } finally {
    if (fs.existsSync(tmpStore)) fs.unlinkSync(tmpStore)
  }
})
