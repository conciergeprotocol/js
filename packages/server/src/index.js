import { join } from 'node:path'
import { createLog } from './log.mjs'
import { createOAuth } from './oauth.mjs'
import { createCapServer as createNodeServer } from './node-server.mjs'
import { createStore } from './store.mjs'
import { handleWeb } from './web.mjs'

export { checkDoor } from './check.mjs'
export { createKvStore, memoryKv } from './store-kv.mjs'

/**
 * Run a CAP front door. `answer` is the only part that belongs to the company.
 * It receives `{ message, context, history, account, scope, caller, accept }` and
 * returns a reply string, `{ reply }`, `{ reply, items, as_of }`, or `{ error: { code, message } }`.
 */
export async function createCapServer(options = {}) {
  const agent = normalizeAgent(options.agent)
  if (typeof options.answer !== 'function') throw new Error('createCapServer needs an answer function.')

  const store = options.store || await defaultStore(options)
  const retentionHours = options.retentionHours ?? 24
  const log = options.log
    ? createLog({ store, agentName: agent.name, retentionHours, secret: options.log.secret, path: options.log.path })
    : null

  for (const grant of options.grants || []) {
    if (grant.token && grant.account && grant.client) {
      await store.upsertGrant({
        token: grant.token,
        account: grant.account,
        clientId: grant.client,
        scope: grant.scope === 'write' ? 'write' : 'read',
      })
    }
  }

  const oauth = options.login || options.currentAccount
    ? createOAuth({
      store,
      agentName: agent.name,
      login: options.login,
      currentAccount: options.currentAccount || null,
      write: Boolean(options.write),
      act: options.act || null,
      accessTokenSeconds: options.accessTokenSeconds ?? 3600,
      writeAccessTokenSeconds: options.writeAccessTokenSeconds ?? 900,
      allowHttpClients: Boolean(options.allowHttpClients),
      hint: options.hint || '',
      fetchImpl: options.fetch,
      deviceInterval: options.deviceInterval ?? 5,
      profile: typeof options.profile === 'function' ? options.profile : null,
    })
    : null

  const node = createNodeServer({
    store,
    agent,
    answer: normalizeAnswer(options.answer),
    waitMs: options.waitMs ?? (options.waitSeconds ?? 20) * 1000,
    retryAfter: options.retryAfter ?? 5,
    retentionHours,
    dailyLimit: options.dailyLimit ?? 0,
    maxTurns: options.maxTurns ?? 20,
    oauth,
    log,
    publicUrl: options.publicUrl ?? process.env.PUBLIC_URL ?? '',
    extraRoutes: options.extraRoutes,
  })

  return {
    handle: node.handle,
    fetch(request) {
      return handleWeb(node.handle, request)
    },
    accountFor: (req) => node.accountFor(nodeLike(req)),
    requestApproval: (req, input) => node.requestApproval(nodeLike(req), input),
    finishApproval: async (id, outcome) => (oauth ? Boolean(await oauth.finishApproval(id, outcome)) : false),
    listen(port = Number(process.env.PORT || 8088), host = process.env.HOST || '0.0.0.0') {
      return new Promise((resolve, reject) => {
        node.server.once('error', reject)
        node.server.listen(port, host, () => {
          const address = node.server.address()
          resolve(address)
        })
      })
    },
    async close() {
      await new Promise((resolve) => node.server.close(resolve))
      await store.close()
    },
  }
}

/** Same server, as a Fetch handler for Next.js and other Web servers. */
export async function createCapHandler(options) {
  const cap = await createCapServer(options)
  return {
    handle: (request) => cap.fetch(request),
    accountFor: cap.accountFor,
    requestApproval: cap.requestApproval,
    finishApproval: cap.finishApproval,
    close: () => cap.close(),
  }
}

function defaultStore(options) {
  const sqlitePath = options.sqlitePath ?? process.env.SQLITE_PATH ?? join(process.cwd(), 'data', 'cap.sqlite')
  const databaseUrl = options.databaseUrl != null
    ? options.databaseUrl
    : (options.sqlitePath ? '' : (process.env.DATABASE_URL || ''))
  return createStore({
    databaseUrl,
    sqlitePath: databaseUrl ? undefined : sqlitePath,
  })
}

/** A Fetch API Request reads like a Node request for header checks. */
function nodeLike(req) {
  if (typeof req?.headers?.get !== 'function') return req
  const headers = {}
  req.headers.forEach((value, key) => {
    headers[key] = value
  })
  try {
    const url = new URL(req.url)
    headers.host ||= url.host
    headers['x-forwarded-proto'] ||= url.protocol.replace(':', '')
  } catch {
    // Without a URL the origin falls back to the Host header.
  }
  return { headers }
}

function normalizeAgent(agent) {
  if (!agent?.name || typeof agent.name !== 'string') throw new Error('createCapServer needs agent.name.')
  return {
    name: agent.name,
    status: agent.status || 'active',
    chat: agent.chat || '',
    spec: agent.spec || '',
    oauth: agent.oauth || '',
  }
}

function normalizeAnswer(answer) {
  return async (input) => {
    const value = await answer(input)
    if (typeof value === 'string') return { reply: value }
    return value
  }
}
