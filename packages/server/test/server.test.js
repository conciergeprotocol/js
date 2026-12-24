import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import test from 'node:test'
import { checkDoor, createCapHandler, createCapServer, createKvStore, memoryKv } from '../src/index.js'
import { ASK_LINE } from '../src/node-server.mjs'

// server-kv.test.js runs this file again with the key-value store.
const memoryStore = () => (process.env.CAP_TEST_STORE === 'kv' ? { store: createKvStore(memoryKv()) } : { sqlitePath: ':memory:' })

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
  const cap = await createCapServer({ ...memoryStore(), retryAfter: 0, ...options })
  const address = await cap.listen(0, '127.0.0.1')
  return { cap, root: `http://127.0.0.1:${address.port}` }
}

test('answer function is the door', async () => {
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
    assert.match(text, new RegExp(`CAP: ${root}/cap/v1`))
    assert.doesNotMatch(text, /OAuth:/)
    assert.ok(text.includes(`\n${ASK_LINE}\n`))

    for (const path of ['/cap/v1', '/cap/v1/messages']) {
      const help = await fetch(`${root}${path}`)
      const helpBody = await help.text()
      assert.equal(help.status, 200, path)
      assert.match(help.headers.get('content-type'), /text\/plain/)
      assert.match(helpBody, /^Harbor Goods answers questions/)
      assert.match(helpBody, /Items: add "accept": \["items"\]/)
      assert.ok(helpBody.includes(`POST ${root}/cap/v1/messages\nCAP-Version: 1.0\nCAP-From: agent:{your-id}`))
      assert.ok(helpBody.includes(`${root}/cap/v1/messages?from=agent:{your-id}&message=`))
    }

    const getUrl = `${root}/cap/v1/messages?from=agent:getter&message=${encodeURIComponent('Open by GET?')}`
    const byGet = await fetch(getUrl)
    const byGetBody = await byGet.json()
    assert.equal(byGet.status, 200)
    assert.equal(byGetBody.status, 'done')
    assert.match(byGetBody.reply, /You said: Open by GET\?/)
    const getAgain = await (await fetch(getUrl)).json()
    assert.equal(getAgain.id, byGetBody.id, 'a repeated GET is asked once')
    const readBack = await fetch(`${root}/cap/v1/messages/${byGetBody.id}?from=agent:getter`)
    assert.equal(readBack.status, 200)
    const otherRead = await fetch(`${root}/cap/v1/messages/${byGetBody.id}?from=agent:other`)
    assert.equal(otherRead.status, 404)
    const noFrom = await fetch(`${root}/cap/v1/messages?message=hi`)
    assert.equal(noFrom.status, 400)
    const withToken = await fetch(`${root}/cap/v1/messages?from=agent:getter&message=hi`, { headers: { authorization: 'Bearer x' } })
    assert.equal(withToken.status, 400)
    seen.length = 0

    const first = await post(root, 'When are you open?', {}, { context: { city: 'Venice' } })
    assert.equal(first.status, 200)
    assert.equal(first.body.status, 'done')
    assert.match(first.body.reply, /Open Saturday/)
    assert.equal(seen[0].context.city, 'Venice')
    assert.equal(seen[0].caller, 'visitor')
    assert.equal(seen[0].account, null)

    const follow = await post(root, 'And Sunday?', {}, { previous_message_id: first.body.id })
    assert.equal(follow.body.status, 'done')
    assert.equal(seen[1].history.length, 1)
    assert.match(seen[1].history[0].message, /open/)

    const other = await fetch(`${root}/cap/v1/messages/${first.body.id}`, {
      headers: headers({ 'cap-from': 'agent:other' }),
    })
    assert.equal(other.status, 404)
  } finally {
    await cap.close()
  }
})

test('a slow answer is 202, then the reply, and stays hidden', async () => {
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
    assert.equal(pending.body.reply, undefined)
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

test('daily limit and a failed answer', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    dailyLimit: 1,
    answer: async () => {
      throw new Error('boom')
    },
  })
  try {
    const failed = await post(root, 'Hi')
    assert.equal(failed.status, 200)
    assert.equal(failed.body.status, 'failed')
    assert.equal(failed.body.error.code, 'failed')
    const limited = await post(root, 'Again')
    assert.equal(limited.status, 429)
    assert.equal(limited.body.error.code, 'rate_limited')
  } finally {
    await cap.close()
  }
})

test('login_required is the company answer, not a transport error', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async ({ account }) => {
      if (!account) return { error: { code: 'login_required', message: 'Log in to your account to ask about it.' } }
      return 'Your order shipped.'
    },
  })
  try {
    const res = await post(root, 'Where is my order?')
    assert.equal(res.body.status, 'failed')
    assert.equal(res.body.error.code, 'login_required')
  } finally {
    await cap.close()
  }
})

test('fetch handler serves the same door', async () => {
  const door = await createCapHandler({
    ...memoryStore(),
    agent: { name: 'Harbor Goods' },
    answer: async ({ message }) => `Echo ${message}`,
  })
  try {
    const res = await door.handle(new Request('https://harborgoods.example/cap/v1/messages', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ message: 'Hours?' }),
    }))
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body.reply, 'Echo Hours?')
  } finally {
    await door.close()
  }
})

test('checkDoor accepts a live door and rejects a missing file', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => 'We sell running shoes.',
  })
  try {
    const ok = await checkDoor(root, { message: 'What do you sell?' })
    assert.deepEqual(ok.failures, [])
    assert.equal(ok.ok, true)
    const missing = await checkDoor('http://127.0.0.1:9')
    assert.equal(missing.ok, false)
  } finally {
    await cap.close()
  }
})

test('checkDoor rejects a login whose metadata omits the CAP URL', async () => {
  const origin = 'http://127.0.0.1:8088'
  const card = `Protocol: CAP/1.0\nCAP: ${origin}/cap/v1\nOAuth: ${origin}/oauth\n`
  const fetchImpl = async (url) => {
    const path = String(url)
    if (path.endsWith('/agent.txt')) return new Response(card, { status: 200 })
    if (path.includes('oauth-authorization-server')) {
      return Response.json({ issuer: `${origin}/oauth` })
    }
    if (path.endsWith('/messages')) return Response.json({ id: 'msg_abc12345', status: 'done', reply: 'Hi' })
    return new Response('', { status: 404 })
  }
  const result = await checkDoor(origin, { fetch: fetchImpl })
  assert.equal(result.ok, false)
  assert.match(result.failures.join('\n'), /protected_resources/)
})

test('login adds the OAuth line', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => 'ok',
    login: async () => null,
  })
  try {
    const text = await (await fetch(`${root}/agent.txt`)).text()
    assert.match(text, new RegExp(`OAuth: ${root}/oauth`))
    const meta = await (await fetch(`${root}/.well-known/oauth-authorization-server/oauth`)).json()
    assert.equal(meta.issuer, `${root}/oauth`)
    assert.deepEqual(meta.protected_resources, [text.match(/^CAP: (.+)$/m)[1]])
    const checked = await checkDoor(root, { message: 'Hi' })
    assert.deepEqual(checked.failures, [])
  } finally {
    await cap.close()
  }
})

const form = (fields) => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
})

const sessionFrom = ({ headers }) => {
  const match = /(?:^|;\s*)shop_session=([a-z]+)/.exec(headers.cookie || '')
  return match ? match[1] : null
}

async function startDevice(root) {
  const res = await fetch(`${root}/oauth/device`, form({ client_id: 'agent:visitor', scope: 'read' }))
  return res.json()
}

async function signedInPage(url, account) {
  const res = await fetch(url, { headers: { cookie: `shop_session=${account}` } })
  const html = await res.text()
  const token = /name="form_token" value="([^"]+)"/.exec(html)?.[1] || ''
  const formCookie = /cap_form=([^;]+)/.exec(res.headers.get('set-cookie') || '')?.[1] || ''
  return { html, token, formCookie }
}

test('profile publishes userinfo for a logged-in token', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async ({ account }) => (account ? `account ${account}` : 'public'),
    login: async () => null,
    currentAccount: sessionFrom,
    profile: async (account) => ({ name: 'Maya Chen', email: `${account}@harbor.example` }),
  })
  try {
    const meta = await (await fetch(`${root}/.well-known/oauth-authorization-server/oauth`)).json()
    assert.equal(meta.userinfo_endpoint, `${root}/oauth/userinfo`)
    const device = await startDevice(root)
    const page = await signedInPage(device.verification_uri_complete, 'maya')
    await fetch(`${root}/oauth/device/approve`, {
      ...form({ user_code: device.user_code, form_token: page.token, decision: 'allow' }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: `shop_session=maya; cap_form=${page.formCookie}`,
      },
    })
    const token = await (await fetch(`${root}/oauth/token`, form({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: device.device_code,
      client_id: 'agent:visitor',
    }))).json()
    const info = await fetch(`${root}/oauth/userinfo`, { headers: { authorization: `Bearer ${token.access_token}` } })
    assert.equal(info.status, 200)
    assert.deepEqual(await info.json(), { sub: 'maya', name: 'Maya Chen', email: 'maya@harbor.example' })
    const denied = await fetch(`${root}/oauth/userinfo`)
    assert.equal(denied.status, 401)
  } finally {
    await cap.close()
  }
})

test('a signed-in person approves a code login without a password', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async ({ account }) => (account ? `account ${account}` : 'public'),
    login: async () => null,
    currentAccount: sessionFrom,
  })
  try {
    const device = await startDevice(root)
    const page = await signedInPage(device.verification_uri_complete, 'maya')
    assert.match(page.html, /You are signed in/)
    assert.doesNotMatch(page.html, /name="password"/)
    assert.ok(page.token && page.formCookie)

    const approved = await fetch(`${root}/oauth/device/approve`, {
      ...form({ user_code: device.user_code, form_token: page.token, decision: 'allow' }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: `shop_session=maya; cap_form=${page.formCookie}`,
      },
    })
    assert.equal(approved.status, 200)

    const token = await (await fetch(`${root}/oauth/token`, form({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: device.device_code,
      client_id: 'agent:visitor',
    }))).json()
    assert.ok(token.access_token)
    const reply = await post(root, 'my order', { authorization: `Bearer ${token.access_token}` })
    assert.equal(reply.body.reply, 'account maya')
  } finally {
    await cap.close()
  }
})

test('a signed-in approval needs the form cookie from the same site', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => 'ok',
    currentAccount: sessionFrom,
  })
  try {
    const device = await startDevice(root)
    const page = await signedInPage(device.verification_uri_complete, 'maya')
    const forged = await fetch(`${root}/oauth/device/approve`, {
      ...form({ user_code: device.user_code, form_token: page.token, decision: 'allow' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: 'shop_session=maya' },
    })
    assert.equal(forged.status, 401)
    const polled = await (await fetch(`${root}/oauth/token`, form({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: device.device_code,
      client_id: 'agent:visitor',
    }))).json()
    assert.equal(polled.error, 'authorization_pending')
  } finally {
    await cap.close()
  }
})

test('a confirm page signed in as another account asks for a login', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => ({ confirm: { summary: 'Cancel order 1.', authorization_details: [{ type: 'cancel' }] } }),
    write: true,
    act: async () => ({ message: 'Cancelled.' }),
    grants: [{ token: 'tok_write', account: 'maya', client: 'visitor', scope: 'write' }],
    currentAccount: sessionFrom,
  })
  try {
    const held = await post(root, 'cancel', { authorization: 'Bearer tok_write' })
    const url = held.body.confirmation.url
    const other = await signedInPage(url, 'sam')
    assert.equal(other.token, '')
    assert.match(other.html, /name="password"/)
    const owner = await signedInPage(url, 'maya')
    assert.ok(owner.token)
    assert.match(owner.html, />Approve</)
  } finally {
    await cap.close()
  }
})

test('an act error with a reason ends the confirmation with result.reason', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => ({ confirm: { summary: 'Buy one Stride Runner for $120.', authorization_details: [{ type: 'purchase' }] } }),
    write: true,
    act: async () => ({ error: { message: 'The price changed to $130. Ask again.', reason: 'facts_changed' } }),
    grants: [{ token: 'tok_write', account: 'maya', client: 'visitor', scope: 'write' }],
    currentAccount: sessionFrom,
  })
  try {
    const held = await post(root, 'buy', { authorization: 'Bearer tok_write' })
    const { id, url } = held.body.confirmation
    const page = await signedInPage(url, 'maya')
    const decided = await fetch(`${root}/oauth/confirm`, {
      ...form({ id, form_token: page.token, decision: 'approve' }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: `shop_session=maya; cap_form=${page.formCookie}`,
      },
    })
    assert.equal(decided.status, 200)
    const read = await (await fetch(`${root}/cap/v1/confirmations/${id}`, { headers: headers({ authorization: 'Bearer tok_write' }) })).json()
    assert.equal(read.status, 'failed')
    assert.deepEqual(read.result, { message: 'The price changed to $130. Ask again.', reason: 'facts_changed' })
  } finally {
    await cap.close()
  }
})

test('an act that returns working stays working until finishApproval', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => ({ confirm: { summary: 'Buy one Stride Runner for $120.', authorization_details: [{ type: 'purchase' }] } }),
    write: true,
    act: async () => ({ working: true, message: 'Finish paying on the checkout page.' }),
    grants: [{ token: 'tok_write', account: 'maya', client: 'visitor', scope: 'write' }],
    currentAccount: sessionFrom,
  })
  const read = async (id) => (await fetch(`${root}/cap/v1/confirmations/${id}`, { headers: headers({ authorization: 'Bearer tok_write' }) })).json()
  try {
    const held = await post(root, 'buy', { authorization: 'Bearer tok_write' })
    const { id, url } = held.body.confirmation
    assert.equal(await cap.finishApproval(id, { message: 'Paid.' }), false, 'a pending confirmation cannot be finished')
    const page = await signedInPage(url, 'maya')
    const decided = await fetch(`${root}/oauth/confirm`, {
      ...form({ id, form_token: page.token, decision: 'approve' }),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: `shop_session=maya; cap_form=${page.formCookie}`,
      },
    })
    assert.match(await decided.text(), /This is running/)
    const running = await read(id)
    assert.equal(running.status, 'working')
    assert.equal(running.result, undefined)

    assert.equal(await cap.finishApproval(id, { message: 'Order placed.', reference: 'HG-2001' }), true)
    const done = await read(id)
    assert.equal(done.status, 'done')
    assert.deepEqual(done.result, { message: 'Order placed.', reference: 'HG-2001' })
    assert.equal(await cap.finishApproval(id, { error: { message: 'Late failure.' } }), false, 'a finished confirmation stays finished')
  } finally {
    await cap.close()
  }
})

test('accountFor and requestApproval serve the owner\'s own account routes', async () => {
  const door = await createCapHandler({
    agent: { name: 'Harbor Goods' },
    answer: async () => 'ok',
    ...memoryStore(),
    write: true,
    act: async () => ({ message: 'Cancelled.' }),
    login: async () => null,
    grants: [
      { token: 'tok_read', account: 'maya', client: 'visitor' },
      { token: 'tok_write', account: 'maya', client: 'visitor', scope: 'write' },
    ],
  })
  const request = (token, from = 'agent:visitor') => new Request('https://harbor.example/api/orders', {
    headers: { authorization: `Bearer ${token}`, 'cap-from': from },
  })
  try {
    assert.deepEqual(await door.accountFor(request('tok_read')), { account: 'maya', scope: 'read', caller: 'visitor' })
    assert.equal(await door.accountFor(request('tok_read', 'agent:other')), null)
    assert.equal(await door.accountFor(request('nope')), null)
    assert.equal(await door.accountFor(new Request('https://harbor.example/api/orders')), null)

    const readOnly = await door.requestApproval(request('tok_read'), { summary: 'Cancel order 1.' })
    assert.equal(readOnly.error.code, 'write_required')
    const held = await door.requestApproval(request('tok_write'), { summary: 'Cancel order 1.', authorization_details: [{ type: 'cancel' }] })
    assert.equal(held.confirmation.status, 'pending')
    assert.match(held.confirmation.url, /^https:\/\/harbor\.example\/oauth\/confirm\?id=/)
  } finally {
    await door.close()
  }
})

test('items ride next to the reply and a bad item is dropped', async () => {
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
            list_price: { amount: '100.00', currency: 'USD' },
            availability: 'in_stock',
            valid_until: '2026-11-12T19:26:00Z',
          },
          { type: 'product', title: 'Missing a url' },
          { title: 'No type', url: 'https://shop.example/x' },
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
    assert.equal(res.body.items[0].price.currency, 'USD')
    assert.equal(res.body.items[0].list_price, undefined)
    assert.equal(res.body.as_of, '2026-11-12T07:26:00.000Z')

    const again = await fetch(`${root}/cap/v1/messages/${res.body.id}`, { headers: headers() })
    const stored = await again.json()
    assert.equal(stored.items[0].id, 'sku_88231')

    const bad = await post(root, 'Nope', {}, { accept: { items: true } })
    assert.equal(bad.status, 400)

    const byGet = await fetch(`${root}/cap/v1/messages?from=agent:getter&message=Shoes&accept=items`)
    assert.equal(byGet.status, 200)
    const got = await byGet.json()
    assert.equal(got.items.length, 1)
  } finally {
    await cap.close()
  }
})

test('a priced item gets as_of when the door omits it', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async () => ({
      reply: 'It is $10.',
      items: [{ type: 'product', title: 'Cap', url: 'https://shop.example/p/cap', price: { amount: '10.00', currency: 'USD' } }],
    }),
  })
  try {
    const res = await post(root, 'Price?')
    assert.equal(res.body.items.length, 1)
    assert.match(res.body.as_of, /^\d{4}-\d{2}-\d{2}T/)
  } finally {
    await cap.close()
  }
})

const LOG_SECRET = 'owner-secret-0123456789'
const basic = (password) => ({ authorization: `Basic ${Buffer.from(`owner:${password}`).toString('base64')}` })

test('the log is off unless the owner turns it on', async () => {
  const { cap, root } = await start({ agent: { name: 'Harbor Goods' }, answer: async () => 'ok' })
  try {
    const res = await fetch(`${root}/log`, { headers: basic(LOG_SECRET) })
    assert.equal(res.status, 404)
  } finally {
    await cap.close()
  }
})

test('the log shows every caller to the owner and no one else', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    log: { secret: LOG_SECRET },
    answer: async ({ message }) => {
      if (message === 'fail') return { error: { code: 'login_required', message: 'Log in first.' }, usage: { input_tokens: 50, output_tokens: 0 } }
      return { reply: `Echo ${message}`, usage: { input_tokens: 1200, output_tokens: 20 } }
    },
  })
  try {
    const first = await post(root, '<script>alert(1)</script>', {}, { context: { size: 12 } })
    assert.equal(first.body.usage, undefined, 'the caller never sees token counts')
    assert.doesNotMatch(JSON.stringify(first.body), /tokens/)
    await post(root, 'And Sunday?', {}, { previous_message_id: first.body.id })
    await post(root, 'fail', { 'cap-from': 'agent:other' })

    const anonymous = await fetch(`${root}/log`)
    assert.equal(anonymous.status, 401)
    assert.match(anonymous.headers.get('www-authenticate'), /^Basic /)
    const wrong = await fetch(`${root}/log`, { headers: basic('not-the-secret-at-all') })
    assert.equal(wrong.status, 401)
    const posted = await fetch(`${root}/log`, { method: 'POST', headers: basic(LOG_SECRET) })
    assert.equal(posted.status, 405)

    const page = await fetch(`${root}/log`, { headers: basic(LOG_SECRET) })
    const html = await page.text()
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-type'), /text\/html/)
    const csp = page.headers.get('content-security-policy')
    assert.match(csp, /default-src 'none'/)
    const nonce = csp.match(/script-src 'nonce-([A-Za-z0-9+/=]+)'/)?.[1]
    assert.ok(nonce, 'only a nonced script may run')
    assert.deepEqual([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), [`<script nonce="${nonce}">`])
    assert.match(html, /data-set-theme="system"/)
    assert.equal(page.headers.get('x-frame-options'), 'DENY')
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.doesNotMatch(html, /<script>alert/)
    assert.match(html, /follow-up/)
    assert.match(html, /login_required/)
    assert.match(html, /Context: \{&quot;size&quot;:12\}/)
    assert.match(html, />2,450<\/span><span class="label">Tokens in</)
    assert.match(html, /1,200 <span class="muted">in<\/span><br>20 <span class="muted">out/)
    assert.match(html, /<tr class="failed">/)
    assert.match(html, /<span class="label">Follow-ups</)
    assert.doesNotMatch(html, /Signed in/, 'a zero count stays out of the strip')

    const json = await (await fetch(`${root}/log?format=json`, { headers: basic(LOG_SECRET) })).json()
    assert.equal(json.retention_hours, 24)
    assert.equal(json.truncated, false)
    assert.equal(json.summary.total, 3)
    assert.equal(json.summary.done, 2)
    assert.equal(json.summary.failed, 1)
    assert.equal(json.summary.follow_ups, 1)
    assert.deepEqual(json.summary.callers, [{ caller: 'visitor', count: 2 }, { caller: 'other', count: 1 }])
    assert.deepEqual(json.summary.errors, [{ code: 'login_required', count: 1 }])
    const times = json.messages.map((msg) => msg.created_at)
    assert.deepEqual(times, [...times].sort().reverse(), 'newest first')
    assert.ok(json.messages.some((msg) => msg.message === '<script>alert(1)</script>'))
    assert.ok(json.messages.every((msg) => typeof msg.duration_ms === 'number'))
    assert.equal(json.summary.input_tokens, 2450)
    assert.equal(json.summary.output_tokens, 40)
    const failedRow = json.messages.find((msg) => msg.status === 'failed')
    assert.deepEqual([failedRow.input_tokens, failedRow.output_tokens], [50, 0])
  } finally {
    await cap.close()
  }
})

test('the log login a browser resends does not block public questions', async () => {
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    log: { secret: LOG_SECRET },
    answer: async ({ message, account }) => `Echo ${message} ${account ?? 'public'}`,
  })
  try {
    const url = `${root}/cap/v1/messages?from=agent:tester&message=${encodeURIComponent('What is Cosmic?')}`
    const asked = await fetch(url, { headers: basic(LOG_SECRET) })
    const body = await asked.json()
    assert.equal(asked.status, 200)
    assert.equal(body.reply, 'Echo What is Cosmic? public')
    const read = await fetch(`${root}/cap/v1/messages/${body.id}?from=agent:tester`, { headers: basic(LOG_SECRET) })
    assert.equal(read.status, 200)
    const posted = await post(root, 'Hours?', basic(LOG_SECRET))
    assert.equal(posted.body.reply, 'Echo Hours? public')
    const withBearer = await fetch(url, { headers: { authorization: 'Bearer x' } })
    assert.equal(withBearer.status, 400)
  } finally {
    await cap.close()
  }
})

test('the log needs a long secret and its own path', async () => {
  const options = { ...memoryStore(), agent: { name: 'Harbor Goods' }, answer: async () => 'ok' }
  await assert.rejects(() => createCapServer({ ...options, log: { secret: 'short' } }), /at least 16/)
  await assert.rejects(() => createCapServer({ ...options, log: { secret: LOG_SECRET, path: '/cap/v1/log' } }), /cannot share/)
  await assert.rejects(() => createCapServer({ ...options, log: { secret: LOG_SECRET, path: '/oauth' } }), /cannot share/)
  await assert.rejects(() => createCapServer({ ...options, log: { secret: LOG_SECRET, path: 'log' } }), /must be a path/)
})

test('the fetch handler serves the log at a custom path', async () => {
  const door = await createCapHandler({
    ...memoryStore(),
    agent: { name: 'Harbor Goods' },
    log: { secret: LOG_SECRET, path: '/owner/messages' },
    answer: async ({ message }) => `Echo ${message} ${'and more '.repeat(40)}`,
  })
  try {
    await door.handle(new Request('https://harborgoods.example/cap/v1/messages', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ message: 'Hours?' }),
    }))
    const res = await door.handle(new Request('https://harborgoods.example/owner/messages?format=json', { headers: basic(LOG_SECRET) }))
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body.messages[0].reply.slice(0, 11), 'Echo Hours?')
    const page = await door.handle(new Request('https://harborgoods.example/owner/messages', { headers: basic(LOG_SECRET) }))
    assert.match(await page.text(), /Show full reply/)
  } finally {
    await door.close()
  }
})

function signAssertion(payload, privateKey, kid = 'agent-1') {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' })).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const data = Buffer.from(`${header}.${body}`)
  const signature = sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' })
  return `${header}.${body}.${signature.toString('base64url')}`
}

test('private_key_jwt exchanges a device code against the CIMD jwks', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'agent-1', alg: 'ES256', use: 'sig' }
  const clientId = 'https://agent.example/oauth/client.json'
  const doc = {
    client_id: clientId,
    client_name: 'Example Agent',
    redirect_uris: ['https://agent.example/callback'],
    cap_from: 'agent:example',
    token_endpoint_auth_method: 'private_key_jwt',
    jwks: { keys: [jwk] },
  }
  const { cap, root } = await start({
    agent: { name: 'Harbor Goods' },
    answer: async ({ account }) => (account ? `account ${account}` : 'public'),
    login: async ({ username, password }) => (username === 'maya' && password === 'maya' ? 'maya' : null),
    fetch: async (url) => (String(url) === clientId ? Response.json(doc) : new Response('', { status: 404 })),
  })
  try {
    const meta = await (await fetch(`${root}/.well-known/oauth-authorization-server/oauth`)).json()
    assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none', 'private_key_jwt'])

    const device = await (await fetch(`${root}/oauth/device`, form({ client_id: clientId, scope: 'read' }))).json()
    assert.ok(device.device_code)
    const approved = await fetch(`${root}/oauth/device/approve`, form({
      user_code: device.user_code,
      username: 'maya',
      password: 'maya',
      decision: 'allow',
    }))
    assert.equal(approved.status, 200)

    const now = Math.floor(Date.now() / 1000)
    const assertion = signAssertion({
      iss: clientId,
      sub: clientId,
      aud: `${root}/oauth/token`,
      iat: now,
      exp: now + 60,
      jti: 'assert-1',
    }, privateKey)
    const fields = {
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: device.device_code,
      client_id: clientId,
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: assertion,
    }
    const token = await (await fetch(`${root}/oauth/token`, form(fields))).json()
    assert.ok(token.access_token)
    const reply = await post(root, 'my stay', { authorization: `Bearer ${token.access_token}`, 'cap-from': 'agent:example' })
    assert.equal(reply.body.reply, 'account maya')

    const again = await (await fetch(`${root}/oauth/token`, form(fields))).json()
    assert.equal(again.error, 'invalid_client')

    const unsigned = await (await fetch(`${root}/oauth/token`, form({
      grant_type: 'refresh_token',
      refresh_token: 'nope',
      client_id: clientId,
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: `${assertion.slice(0, -4)}aaaa`,
    }))).json()
    assert.equal(unsigned.error, 'invalid_client')
  } finally {
    await cap.close()
  }
})

test('agent.name and answer are required', async () => {
  await assert.rejects(() => createCapServer({ answer: async () => 'x' }), /agent\.name/)
  await assert.rejects(() => createCapServer({ agent: { name: 'Harbor' } }), /answer function/)
})
