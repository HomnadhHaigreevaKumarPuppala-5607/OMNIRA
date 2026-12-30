import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import {
  getAiConversationDb,
  getConversationMessages,
  listAiConversations,
  pinAiConversation,
  renameAiConversation,
  saveAiInteraction,
  softDeleteAiConversation,
} from '../src/lib/aiConversationStore.ts'

test('Unified Dexie AI Conversation History across all 4 modules', async () => {
  const dbName = `zeroai_hist_${Date.now()}`

  const cKrishi = await saveAiInteraction({
    moduleId: 'krishi',
    linkedRecordId: 'farm-1',
    linkedRecordTitle: 'Paddy Kharif',
    category: 'linked',
    userQuestion: 'Best pH for paddy?',
    assistantAnswer: 'Neutral pH 6.5-7.5.',
    provider: 'ollama_local',
    modelUsed: 'qwen2.5:3b-instruct',
    citations: [{ id: 'k1', title: 'Soil pH', source: 'ICAR' }],
    dbName,
  })
  await saveAiInteraction({
    moduleId: 'aapda',
    linkedRecordId: 'sos-1',
    category: 'linked',
    userQuestion: 'Flood safety?',
    assistantAnswer: 'Move to higher ground.',
    provider: 'ollama_local',
    modelUsed: 'qwen2.5:3b-instruct',
    dbName,
  })
  await saveAiInteraction({
    moduleId: 'swasthya',
    userQuestion: 'ORS ratio?',
    assistantAnswer: '1 packet in 1 litre clean boiled water.',
    provider: 'ollama_local',
    modelUsed: 'qwen2.5:3b-instruct',
    dbName,
  })
  await saveAiInteraction({
    moduleId: 'vidya',
    userQuestion: 'Ohm law?',
    assistantAnswer: 'V = I * R.',
    provider: 'ollama_local',
    modelUsed: 'qwen2.5:3b-instruct',
    dbName,
  })

  // Search and read original messages offline without regeneration
  const krishiList = await listAiConversations('krishi', { searchQuery: 'paddy', dbName })
  assert.equal(krishiList.length, 1)
  assert.equal(krishiList[0].conversationId, cKrishi)

  const msgs = await getConversationMessages(cKrishi, dbName)
  assert.equal(msgs.length, 2)
  assert.equal(msgs[1].citations[0].source, 'ICAR')

  // Soft delete krishi conversation and ensure tombstone prevents reappearing & leaves aapda intact
  await softDeleteAiConversation(cKrishi, dbName)
  assert.equal((await listAiConversations('krishi', { dbName })).length, 0)
  assert.equal((await listAiConversations('aapda', { dbName })).length, 1)

  const rawTombstone = await getAiConversationDb(dbName).aiConversations.get(cKrishi)
  assert.equal(rawTombstone?.isDeleted, 1)
  assert.equal(rawTombstone?.syncStatus, 'deleted_pending')
})

test('Phase 6 Dexie rename, pin, sortBy, cross-module listing, and retry deduplication', async () => {
  const dbName = `zeroai_p6_${Date.now()}`
  const c1 = await saveAiInteraction({
    moduleId: 'general',
    userQuestion: 'What is ZEROAI OMNI?',
    assistantAnswer: 'An offline-first community platform.',
    dbName,
  })
  await saveAiInteraction({
    conversationId: c1,
    moduleId: 'general',
    userQuestion: 'What is ZEROAI OMNI?',
    assistantAnswer: 'An offline-first community platform.',
    dbName,
  })
  const msgs = await getConversationMessages(c1, dbName)
  assert.equal(msgs.length, 2)

  const c2 = await saveAiInteraction({
    moduleId: 'krishi',
    userQuestion: 'Soil pH for paddy?',
    assistantAnswer: '6.5 to 7.5.',
    dbName,
  })

  await renameAiConversation(c1, 'Platform Overview', dbName)
  await pinAiConversation(c1, true, dbName)

  const all = await listAiConversations(undefined, { sortBy: 'updatedAt', dbName })
  assert.equal(all.length, 2)
  assert.equal(all[0].conversationId, c1)
  assert.equal(all[0].title, 'Platform Overview')
  assert.equal(all[0].isPinned, 1)
  assert.equal(all[1].conversationId, c2)
})
