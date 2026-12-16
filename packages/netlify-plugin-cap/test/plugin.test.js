import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, rm, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  resolveConfig,
  validateConfig,
  buildAgentTxt,
  buildLinkHeader,
  mergeHeadersContent,
  writeAgentTxt,
  mergeHeaders,
  handlePostBuild,
} from '../src/index.js'

const tempDir = () => join(tmpdir(), `cap-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)

test('resolveConfig reads from inputs first, then env', () => {
  const original = { ...process.env }
  try {
    process.env.CAP_DOOR_URL = 'https://env.example/cap/v1'
    process.env.CAP_SITE_NAME = 'Env Site'
    
    const withInputs = resolveConfig({
      doorUrl: 'https://input.example/cap/v1',
      siteName: 'Input Site',
    })
    assert.equal(withInputs.doorUrl, 'https://input.example/cap/v1')
    assert.equal(withInputs.siteName, 'Input Site')
    
    const withEnv = resolveConfig({})
    assert.equal(withEnv.doorUrl, 'https://env.example/cap/v1')
    assert.equal(withEnv.siteName, 'Env Site')
  } finally {
    Object.assign(process.env, original)
    delete process.env.CAP_DOOR_URL
    delete process.env.CAP_SITE_NAME
  }
})

test('validateConfig catches missing and invalid values', () => {
  const empty = validateConfig({ doorUrl: '', siteName: '', chatUrl: '', oauthUrl: '' })
  assert.ok(empty.some(e => e.includes('Missing CAP door URL')))
  assert.ok(empty.some(e => e.includes('Missing site name')))
  
  const badUrl = validateConfig({ doorUrl: 'not-a-url', siteName: 'Test', chatUrl: '', oauthUrl: '' })
  assert.ok(badUrl.some(e => e.includes('Invalid CAP door URL')))
  
  const badChat = validateConfig({ doorUrl: 'https://x.com/cap/v1', siteName: 'Test', chatUrl: 'bad', oauthUrl: '' })
  assert.ok(badChat.some(e => e.includes('Invalid chat URL')))
  
  const badOauth = validateConfig({ doorUrl: 'https://x.com/cap/v1', siteName: 'Test', chatUrl: '', oauthUrl: 'bad' })
  assert.ok(badOauth.some(e => e.includes('Invalid OAuth URL')))
  
  const valid = validateConfig({
    doorUrl: 'https://example.com/cap/v1',
    siteName: 'Example Store',
    chatUrl: 'https://example.com/chat',
    oauthUrl: 'https://example.com/oauth',
  })
  assert.deepEqual(valid, [])
})

test('buildAgentTxt formats correctly per spec', () => {
  const minimal = buildAgentTxt({
    doorUrl: 'https://example.com/cap/v1',
    siteName: 'Harbor Goods',
    chatUrl: '',
    oauthUrl: '',
  })
  assert.match(minimal, /^Protocol: CAP\/1\.0\n/)
  assert.match(minimal, /Name: Harbor Goods\n/)
  assert.match(minimal, /CAP: https:\/\/example\.com\/cap\/v1\n/)
  assert.match(minimal, /Spec: https:\/\/conciergeprotocol\.org\/cap\.txt\n$/)
  assert.match(minimal, /Ask: This site's agent answers questions/)
  assert.doesNotMatch(minimal, /Chat:/)
  assert.doesNotMatch(minimal, /OAuth:/)
  
  const full = buildAgentTxt({
    doorUrl: 'https://example.com/cap/v1',
    siteName: 'Harbor Goods',
    chatUrl: 'https://example.com/chat',
    oauthUrl: 'https://example.com/oauth',
  })
  assert.match(full, /Chat: https:\/\/example\.com\/chat\n/)
  assert.match(full, /OAuth: https:\/\/example\.com\/oauth\n/)
})

test('buildLinkHeader produces correct Link header', () => {
  const header = buildLinkHeader()
  assert.equal(header, 'Link: </agent.txt>; rel="agent"')
  
  const custom = buildLinkHeader('/custom/agent.txt')
  assert.equal(custom, 'Link: </custom/agent.txt>; rel="agent"')
})

test('mergeHeadersContent adds Link header to empty file', () => {
  const result = mergeHeadersContent('', 'Link: </agent.txt>; rel="agent"')
  assert.match(result, /^\/\n/)
  assert.match(result, /Link: <\/agent\.txt>; rel="agent"/)
})

test('mergeHeadersContent appends to existing home section', () => {
  const existing = `/
  X-Frame-Options: DENY
/api/*
  Cache-Control: no-cache`
  
  const result = mergeHeadersContent(existing, 'Link: </agent.txt>; rel="agent"')
  assert.match(result, /X-Frame-Options: DENY/)
  assert.match(result, /Link: <\/agent\.txt>; rel="agent"/)
  assert.match(result, /Cache-Control: no-cache/)
})

test('mergeHeadersContent does not duplicate existing agent link', () => {
  const existing = `/
  Link: </agent.txt>; rel="agent"
  X-Frame-Options: DENY`
  
  const result = mergeHeadersContent(existing, 'Link: </agent.txt>; rel="agent"')
  const matches = result.match(/Link:.*agent/g)
  assert.equal(matches?.length, 1, 'should not duplicate Link header')
})

test('mergeHeadersContent creates home section if only other paths exist', () => {
  const existing = `/api/*
  Cache-Control: no-cache`
  
  const result = mergeHeadersContent(existing, 'Link: </agent.txt>; rel="agent"')
  assert.match(result, /^\/api\/\*/)
  assert.match(result, /\n\/\n/)
  assert.match(result, /Link: <\/agent\.txt>; rel="agent"/)
})

test('writeAgentTxt creates the file', async () => {
  const dir = tempDir()
  try {
    await mkdir(dir, { recursive: true })
    await writeAgentTxt(dir, {
      doorUrl: 'https://example.com/cap/v1',
      siteName: 'Test Site',
      chatUrl: '',
      oauthUrl: '',
    })
    const content = await readFile(join(dir, 'agent.txt'), 'utf8')
    assert.match(content, /Protocol: CAP\/1\.0/)
    assert.match(content, /Name: Test Site/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('mergeHeaders creates or updates _headers file', async () => {
  const dir = tempDir()
  try {
    await mkdir(dir, { recursive: true })
    
    await mergeHeaders(dir, {
      doorUrl: 'https://example.com/cap/v1',
      siteName: 'Test Site',
      chatUrl: '',
      oauthUrl: '',
    })
    
    const content = await readFile(join(dir, '_headers'), 'utf8')
    assert.match(content, /Link: <\/agent\.txt>; rel="agent"/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('handlePostBuild fails without PUBLISH_DIR', async () => {
  let failed = false
  let failMessage = ''
  
  await handlePostBuild({
    inputs: {},
    constants: {},
    utils: {
      build: {
        failBuild(message) {
          failed = true
          failMessage = message
        },
      },
    },
  })
  
  assert.ok(failed)
  assert.match(failMessage, /PUBLISH_DIR/)
})

function withoutDoorEnv(run) {
  const saved = {
    CAP_DOOR_URL: process.env.CAP_DOOR_URL,
    CAP_SITE_NAME: process.env.CAP_SITE_NAME,
    CAP_CHAT_URL: process.env.CAP_CHAT_URL,
    CAP_OAUTH_URL: process.env.CAP_OAUTH_URL,
  }
  delete process.env.CAP_DOOR_URL
  delete process.env.CAP_SITE_NAME
  delete process.env.CAP_CHAT_URL
  delete process.env.CAP_OAUTH_URL
  return Promise.resolve()
    .then(run)
    .finally(() => {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    })
}

test('handlePostBuild skips when the door is not configured', async () => {
  const dir = tempDir()
  const warnings = []
  const statuses = []
  const originalWarn = console.warn

  await withoutDoorEnv(async () => {
    try {
      await mkdir(dir, { recursive: true })
      console.warn = (message) => { warnings.push(String(message)) }
      let failed = false

      await handlePostBuild({
        inputs: { doorUrl: 'https://example.com/cap/v1' },
        constants: { PUBLISH_DIR: dir },
        utils: {
          build: {
            failBuild() { failed = true },
          },
          status: {
            show(options) { statuses.push(options) },
          },
        },
      })

      assert.equal(failed, false)
      assert.equal(existsSync(join(dir, 'agent.txt')), false)
      assert.equal(existsSync(join(dir, '_headers')), false)
      assert.deepEqual(statuses, [{ summary: 'CAP not configured: set CAP_DOOR_URL and CAP_SITE_NAME' }])
      assert.match(warnings.join('\n'), /CAP_DOOR_URL/)
      assert.match(warnings.join('\n'), /CAP_SITE_NAME/)
      assert.match(warnings.join('\n'), /wrote nothing/)
    } finally {
      console.warn = originalWarn
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('handlePostBuild fails when a set value is not a URL', async () => {
  let failed = false
  let failMessage = ''
  const dir = tempDir()

  await withoutDoorEnv(async () => {
    try {
      await mkdir(dir, { recursive: true })

      await handlePostBuild({
        inputs: { doorUrl: 'not-a-url', siteName: 'Test Site' },
        constants: { PUBLISH_DIR: dir },
        utils: {
          build: {
            failBuild(message) {
              failed = true
              failMessage = message
            },
          },
          status: { show() {} },
        },
      })

      assert.ok(failed)
      assert.match(failMessage, /Invalid CAP door URL/)
      assert.equal(existsSync(join(dir, 'agent.txt')), false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('handlePostBuild succeeds with valid config', async () => {
  const dir = tempDir()
  const statuses = []

  await withoutDoorEnv(async () => {
    try {
      await mkdir(dir, { recursive: true })

      await handlePostBuild({
        inputs: {
          doorUrl: 'https://example.com/cap/v1',
          siteName: 'Test Site',
        },
        constants: { PUBLISH_DIR: dir },
        utils: {
          build: {
            failBuild(message) {
              throw new Error(`Unexpected fail: ${message}`)
            },
          },
          status: {
            show(options) { statuses.push(options) },
          },
        },
      })

      assert.ok(existsSync(join(dir, 'agent.txt')))
      assert.ok(existsSync(join(dir, '_headers')))
      assert.deepEqual(statuses, [{ summary: 'CAP: wrote agent.txt for Test Site' }])

      const agentTxt = await readFile(join(dir, 'agent.txt'), 'utf8')
      assert.match(agentTxt, /Protocol: CAP\/1\.0/)

      const headers = await readFile(join(dir, '_headers'), 'utf8')
      assert.match(headers, /Link: <\/agent\.txt>; rel="agent"/)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

test('mergeHeadersContent preserves all existing headers', async () => {
  const existing = `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY

/api/*
  Access-Control-Allow-Origin: *
  Cache-Control: no-store

/static/*
  Cache-Control: public, max-age=31536000`

  const result = mergeHeadersContent(existing, 'Link: </agent.txt>; rel="agent"')
  assert.match(result, /X-Content-Type-Options: nosniff/)
  assert.match(result, /X-Frame-Options: DENY/)
  assert.match(result, /Access-Control-Allow-Origin/)
  assert.match(result, /max-age=31536000/)
  assert.match(result, /Link: <\/agent\.txt>; rel="agent"/)
})
