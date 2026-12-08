import assert from 'node:assert/strict'
import test from 'node:test'
import { createStore, newMessageId, startOfUtcDay } from '../src/store.mjs'

const DATABASE_URL = process.env.DATABASE_URL

if (!DATABASE_URL) {
  test('postgres tests require DATABASE_URL', { skip: 'Set DATABASE_URL to run Postgres tests' }, () => {})
  process.exit(0)
}

let store

test.before(async () => {
  store = await createStore({ databaseUrl: DATABASE_URL })
})

test.after(async () => {
  await store.close()
})

test('postgres store migrates and creates tables', async () => {
  await store.migrate()
})

test('postgres store inserts and retrieves a message', async () => {
  const id = newMessageId()
  const msg = {
    id,
    caller_id: 'agent:test',
    account: '',
    client_id: '',
    idempotency_key: null,
    previous_id: null,
    message: 'What are your hours?',
    context: { city: 'Venice' },
    status: 'working',
    reply: null,
    error: null,
    created_at: new Date().toISOString(),
    finished_at: null,
  }
  const { message, created } = await store.insert(msg)
  assert.equal(created, true)
  assert.equal(message.id, id)
  assert.equal(message.message, 'What are your hours?')

  const fetched = await store.byId(id)
  assert.equal(fetched.id, id)
  assert.equal(fetched.message, 'What are your hours?')
  assert.equal(fetched.status, 'working')
  assert.deepEqual(fetched.context, { city: 'Venice' })
})

test('postgres store finishes a message with reply', async () => {
  const id = newMessageId()
  await store.insert({
    id,
    caller_id: 'agent:test2',
    account: '',
    client_id: '',
    idempotency_key: null,
    previous_id: null,
    message: 'What do you sell?',
    context: {},
    status: 'working',
    reply: null,
    error: null,
    created_at: new Date().toISOString(),
    finished_at: null,
  })

  await store.finish(id, {
    status: 'done',
    reply: 'We sell running shoes.',
    error: null,
    finishedAt: new Date().toISOString(),
    items: [{ type: 'product', title: 'Cloudrunner', url: 'https://shop.example/p/cloudrunner' }],
    asOf: '2026-12-08T00:00:00.000Z',
    inputTokens: 100,
    outputTokens: 50,
  })

  const finished = await store.byId(id)
  assert.equal(finished.status, 'done')
  assert.equal(finished.reply, 'We sell running shoes.')
  assert.equal(finished.items.length, 1)
  assert.equal(finished.items[0].title, 'Cloudrunner')
  assert.equal(finished.input_tokens, 100)
  assert.equal(finished.output_tokens, 50)
})

test('postgres store handles idempotency', async () => {
  const idempotencyKey = `idem_${Date.now()}`
  const id1 = newMessageId()
  const msg = {
    id: id1,
    caller_id: 'agent:idem-test',
    account: 'account1',
    client_id: 'client1',
    idempotency_key: idempotencyKey,
    previous_id: null,
    message: 'First',
    context: {},
    status: 'done',
    reply: 'First reply',
    error: null,
    created_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
  }
  const first = await store.insert(msg)
  assert.equal(first.created, true)
  assert.equal(first.message.id, id1)

  const id2 = newMessageId()
  const second = await store.insert({ ...msg, id: id2 })
  assert.equal(second.created, false)
  assert.equal(second.message.id, id1)
})

test('postgres store counts messages since a time', async () => {
  const callerId = `agent:counter_${Date.now()}`
  const sinceIso = startOfUtcDay()

  const countBefore = await store.countSince(callerId, sinceIso)
  assert.equal(countBefore, 0)

  for (let i = 0; i < 3; i++) {
    await store.insert({
      id: newMessageId(),
      caller_id: callerId,
      account: '',
      client_id: '',
      idempotency_key: null,
      previous_id: null,
      message: `Message ${i}`,
      context: {},
      status: 'done',
      reply: `Reply ${i}`,
      error: null,
      created_at: new Date().toISOString(),
      finished_at: new Date().toISOString(),
    })
  }

  const countAfter = await store.countSince(callerId, sinceIso)
  assert.equal(countAfter, 3)
})

test('postgres store manages grants', async () => {
  const token = `tok_${Date.now()}`
  await store.upsertGrant({
    token,
    account: 'maya',
    clientId: 'visitor',
    kind: 'access',
    scope: 'read',
  })

  const grant = await store.grantByToken(token)
  assert.equal(grant.account, 'maya')
  assert.equal(grant.client_id, 'visitor')
  assert.equal(grant.scope, 'read')

  await store.revokeGrant(token)
  const revoked = await store.grantByToken(token)
  assert.equal(revoked, null)
})

test('postgres store manages oauth codes', async () => {
  const code = `code_${Date.now()}`
  await store.insertCode({
    code,
    account: 'maya',
    oauthClient: 'agent:test',
    capFrom: 'agent:visitor',
    redirectUri: 'https://example.com/callback',
    codeChallenge: 'challenge123',
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    scope: 'read',
  })

  const taken = await store.takeCode(code)
  assert.equal(taken.account, 'maya')
  assert.equal(taken.cap_from, 'agent:visitor')

  const takenAgain = await store.takeCode(code)
  assert.equal(takenAgain, null)
})

test('postgres store handles device flow', async () => {
  const deviceCode = `device_${Date.now()}`
  const userCode = `USER${Date.now().toString().slice(-6)}`

  await store.insertDevice({
    deviceCode,
    userCode,
    oauthClient: 'agent:test',
    capFrom: 'agent:visitor',
    clientName: 'Test Client',
    verifiedHost: 'example.com',
    expiresAt: new Date(Date.now() + 600000).toISOString(),
    scope: 'read',
  })

  const byUserCode = await store.deviceByUserCode(userCode)
  assert.equal(byUserCode.user_code, userCode)
  assert.equal(byUserCode.status, 'pending')

  const byDeviceCode = await store.deviceByCode(deviceCode)
  assert.equal(byDeviceCode.user_code, userCode)

  const decided = await store.decideDevice(userCode, { status: 'approved', account: 'maya' })
  assert.equal(decided.status, 'approved')
  assert.equal(decided.account, 'maya')

  const approved = await store.takeApprovedDevice(deviceCode)
  assert.equal(approved.account, 'maya')

  const takenAgain = await store.takeApprovedDevice(deviceCode)
  assert.equal(takenAgain, null)
})

test('postgres store manages confirmations', async () => {
  const id = `cfm_${Date.now()}`
  const messageId = newMessageId()

  await store.insertConfirmation({
    id,
    caller_id: 'agent:test',
    account: 'maya',
    client_id: 'visitor',
    message_id: messageId,
    summary: 'Cancel order 123',
    authorization_details: [{ type: 'cancel_order', order_id: '123' }],
    expires_at: new Date(Date.now() + 300000).toISOString(),
    created_at: new Date().toISOString(),
  })

  const fetched = await store.confirmationById(id)
  assert.equal(fetched.summary, 'Cancel order 123')
  assert.equal(fetched.status, 'pending')

  const claimed = await store.claimConfirmation(id, 'claimed')
  assert.equal(claimed.status, 'claimed')

  const claimedAgain = await store.claimConfirmation(id, 'other')
  assert.equal(claimedAgain, null)

  await store.finishConfirmation(id, { status: 'approved', result: { success: true } })
  const finished = await store.confirmationById(id)
  assert.equal(finished.status, 'approved')
  assert.deepEqual(finished.result, { success: true })
})

test('postgres store retrieves recent messages', async () => {
  const callerId = `agent:recent_${Date.now()}`
  const sinceIso = startOfUtcDay()

  for (let i = 0; i < 3; i++) {
    await store.insert({
      id: newMessageId(),
      caller_id: callerId,
      account: '',
      client_id: '',
      idempotency_key: null,
      previous_id: null,
      message: `Message ${i}`,
      context: {},
      status: 'done',
      reply: `Reply ${i}`,
      error: null,
      created_at: new Date(Date.now() + i).toISOString(),
      finished_at: new Date().toISOString(),
    })
  }

  const recent = await store.recentMessages({ sinceIso, limit: 100 })
  const callerMessages = recent.filter((m) => m.caller_id === callerId)
  assert.equal(callerMessages.length, 3)
  assert.ok(callerMessages[0].created_at >= callerMessages[1].created_at)
})
