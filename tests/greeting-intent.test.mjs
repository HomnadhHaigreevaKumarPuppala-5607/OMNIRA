import test from 'node:test'
import assert from 'node:assert/strict'
import { matchGreetingResponse, runUnifiedAiQuery } from '../src/lib/omniAiCore.ts'

test('Greeting intent responds naturally and ignores substantive questions', async () => {
  assert.equal(matchGreetingResponse('hi'), 'Hi! How can I help you today?')
  assert.equal(matchGreetingResponse('  Hello!  '), 'Hello! What can I help you with?')
  assert.equal(matchGreetingResponse('Thank you'), "You're welcome! Happy to help.")
  assert.equal(matchGreetingResponse('hi, how can I improve soil quality?'), null)

  const res = await runUnifiedAiQuery({
    module: 'auto',
    query: 'hi',
    lang: 'en',
    isOnline: false,
  })
  assert.equal(res.answer, 'Hi! How can I help you today?')
  assert.equal(res.provider, 'conversational_greeting')
})
