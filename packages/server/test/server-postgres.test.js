import assert from 'node:assert/strict'
import test from 'node:test'
import { checkDoor, createCapServer } from '../src/index.js'
import { createStore } from '../src/store.mjs'

const DATABASE_URL = process.env.DATABASE_URL

if (!DATABASE_URL) {
  test('postgres server tests require DATABASE_URL', { skip: 'Set DATABASE_URL to run Postgres tests' }, () => {})
  process.exit(0)
}

const headers = (extra = {}) => ({
  'content-type': 'application/json',
  'cap-version': '1.0',
  'cap-from': 'agent:visitor',
  ...extra,
})

async function post(root, message, extra = {}, body = {}) {
  const res = await fetch(`${root}/cap/v1/messages`, {
    method: 'POST',
    headers: headers(extra),
    body: JSON.stringify({ message, ...body }),
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null }
}

async function start(options) {
  const store = await createStore({ databaseUrl: DATABASE_URL })
  const cap = await createCapServer({ store, retryAfter: 0, ...options })
  const address = await cap.listen(0, '127.0.0.1')
  return { cap, root: `http://127.0.0.1:${address.port}` }
}

test('postgres: answer function is the door', async () => {
  const seen = []
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods', chat: 'https://harborgoods.example/chat' },
    answer: async (input) => {
      seen.push(input)
      return `Open Saturday. You said: ${input.message}`
    },
  })
  try {
    const card = await fetch(`${root}/agent.txt`)
    const text = await card.text()
    assert.equal(card.status, 200)
    assert.match(text, /^Protocol: CAP\/1\.0\n/)
    assert.match(text, /Name: Harbor Goods/)

    const first = await post(root, 'When are you open?', {}, { context: { city: 'Venice' } })
    assert.equal(first.status, 200)
    assert.equal(first.body.status, 'done')
    assert.match(first.body.reply, /Open Saturday/)
    assert.equal(seen[0].context.city, 'Venice')

    const follow = await post(root, 'And Sunday?', {}, { previous_message_id: first.body.id })
    assert.equal(follow.body.status, 'done')
    assert.equal(seen[1].history.length, 1)

    const other = await fetch(`${root}/cap/v1/messages/${first.body.id}`, {
      headers: headers({ 'cap-from': 'agent:other' }),
    })
    assert.equal(other.status, 404)
  } finally {
    await cap.close()
  }
})

test('postgres: a slow answer is 202, then the reply', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    waitMs: 20,
    answer: async () => {
      await new Promise((resolve) => setTimeout(resolve, 60))
      return { reply: 'Size 12 is in stock.' }
    },
  })
  try {
    const pending = await post(root, 'Do you have size 12?')
    assert.equal(pending.status, 202)
    assert.equal(pending.body.status, 'working')
    const id = pending.body.id
    let done = null
    for (let i = 0; i < 20; i += 1) {
      const res = await fetch(`${root}/cap/v1/messages/${id}`, { headers: headers() })
      done = await res.json()
      if (done.status !== 'working') break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(done.status, 'done')
    assert.equal(done.reply, 'Size 12 is in stock.')
  } finally {
    await cap.close()
  }
})

test('postgres: daily limit works', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    dailyLimit: 1,
    answer: async () => 'ok',
  })
  try {
    const first = await post(root, 'Hi', { 'cap-from': 'agent:daily-limit-test' })
    assert.equal(first.status, 200)
    assert.equal(first.body.status, 'done')
    const limited = await post(root, 'Again', { 'cap-from': 'agent:daily-limit-test' })
    assert.equal(limited.status, 429)
    assert.equal(limited.body.error.code, 'rate_limited')
  } finally {
    await cap.close()
  }
})

test('postgres: checkDoor accepts a live door', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => 'We sell running shoes.',
  })
  try {
    const ok = await checkDoor(root, { message: 'What do you sell?' })
    assert.deepEqual(ok.failures, [])
    assert.equal(ok.ok, true)
  } finally {
    await cap.close()
  }
})

test('postgres: items ride next to the reply', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async (input) => {
      assert.deepEqual(input.accept, ['items'])
      return {
        reply: 'The Cloudrunner 2 [1] is $140.',
        as_of: '2026-11-12T07:26:00.000Z',
        items: [
          {
            type: 'product',
            ref: 1,
            id: 'sku_88231',
            title: 'Cloudrunner 2',
            url: 'https://shop.example/p/cloudrunner-2',
            price: { amount: 140, currency: 'usd' },
          },
        ],
      }
    },
  })
  try {
    const res = await post(root, 'Black running shoes', {}, { accept: ['items'] })
    assert.equal(res.status, 200)
    assert.equal(res.body.status, 'done')
    assert.equal(res.body.items.length, 1)
    assert.equal(res.body.items[0].price.amount, '140.00')
    assert.equal(res.body.as_of, '2026-11-12T07:26:00.000Z')

    const again = await fetch(`${root}/cap/v1/messages/${res.body.id}`, { headers: headers() })
    const stored = await again.json()
    assert.equal(stored.items[0].id, 'sku_88231')
  } finally {
    await cap.close()
  }
})
