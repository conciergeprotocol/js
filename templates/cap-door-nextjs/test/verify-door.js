#!/usr/bin/env node

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000'

async function test(name, fn) {
  try {
    await fn()
    console.log(`✓ ${name}`)
  } catch (err) {
    console.error(`✗ ${name}`)
    console.error(`  ${err.message}`)
    process.exitCode = 1
  }
}

async function main() {
  console.log(`Testing CAP door at ${BASE_URL}\n`)

  await test('GET /health returns ok', async () => {
    const res = await fetch(`${BASE_URL}/health`)
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`)
    const text = await res.text()
    if (text !== 'ok') throw new Error(`Expected 'ok', got '${text}'`)
  })

  await test('GET /agent.txt returns CAP/1.0 protocol card', async () => {
    const res = await fetch(`${BASE_URL}/agent.txt`)
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`)
    const text = await res.text()
    if (!text.startsWith('Protocol: CAP/1.0')) {
      throw new Error(`Expected Protocol: CAP/1.0, got: ${text.slice(0, 50)}...`)
    }
    if (!text.includes('Name:')) throw new Error('Missing Name: line')
    if (!text.includes('CAP:')) throw new Error('Missing CAP: line')
  })

  await test('GET / returns Link header with rel="agent"', async () => {
    const res = await fetch(BASE_URL)
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`)
    const link = res.headers.get('link')
    if (!link) throw new Error('Missing Link header')
    if (!link.includes('rel="agent"')) {
      throw new Error(`Link header missing rel="agent": ${link}`)
    }
    if (!link.includes('/agent.txt')) {
      throw new Error(`Link header missing /agent.txt: ${link}`)
    }
  })

  await test('GET /cap/v1 returns help text', async () => {
    const res = await fetch(`${BASE_URL}/cap/v1`)
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`)
    const text = await res.text()
    if (!text.includes('answers questions')) {
      throw new Error(`Expected help text, got: ${text.slice(0, 100)}...`)
    }
  })

  await test('GET /cap/v1/messages returns help text', async () => {
    const res = await fetch(`${BASE_URL}/cap/v1/messages`)
    if (res.status !== 200) throw new Error(`Expected 200, got ${res.status}`)
    const text = await res.text()
    if (!text.includes('answers questions')) {
      throw new Error(`Expected help text, got: ${text.slice(0, 100)}...`)
    }
  })

  await test('POST /cap/v1/messages requires CAP headers', async () => {
    const res = await fetch(`${BASE_URL}/cap/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'What do you offer?' }),
    })
    if (res.status !== 400) throw new Error(`Expected 400, got ${res.status}`)
  })

  if (process.env.TEST_ROUND_TRIP === 'true') {
    await test('POST /cap/v1/messages returns a reply', async () => {
      const res = await fetch(`${BASE_URL}/cap/v1/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cap-version': '1.0',
          'cap-from': 'agent:test-verify',
        },
        body: JSON.stringify({ message: 'What do you offer?' }),
      })
      if (res.status !== 200 && res.status !== 202) {
        throw new Error(`Expected 200 or 202, got ${res.status}`)
      }
      const body = await res.json()
      if (!body.id) throw new Error('Missing message id')
      if (body.status === 'done' && !body.reply) {
        throw new Error('Status is done but no reply')
      }
    })
  }

  console.log('\nAll tests passed!')
}

main().catch((err) => {
  console.error('Test failed:', err)
  process.exit(1)
})
