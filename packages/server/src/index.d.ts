import type { IncomingMessage, ServerResponse } from 'node:http'

export type AgentCard = {
  name: string
  chat?: string
  status?: 'active' | 'paused' | 'draft' | 'archived' | string
  spec?: string
  oauth?: string
}

export type Turn = {
  message: string
  context: Record<string, unknown>
  reply: string | null
}

export type AnswerInput = {
  message: string
  context: Record<string, unknown>
  history: Turn[]
  account: string | null
  scope: 'read' | 'write' | null
  caller: string
  /** Values the caller asked for, such as `items`. Empty when it asked for none. */
  accept: string[]
}

export type AnswerError = { error: { code: string; message: string } }

export type StructuredResult = { items?: unknown[]; as_of?: string }

/** Model tokens for one answer. Kept for the owner's log, never sent to the caller. */
export type TokenUsage = { input_tokens?: number | null; output_tokens?: number | null }

export type AnswerResult =
  | string
  | ({ reply: string; usage?: TokenUsage } & StructuredResult)
  | (AnswerError & { usage?: TokenUsage })
  | ({ confirm: { summary: string; authorization_details?: unknown[] }; reply?: string; usage?: TokenUsage } & StructuredResult)

export type Answer = (input: AnswerInput) => AnswerResult | Promise<AnswerResult>

export type CapServerOptions = {
  agent: AgentCard
  answer: Answer
  /** Checks the company's own user store. Returning an account id turns on OAuth. */
  login?: (input: { username: string; password: string }) => string | null | Promise<string | null>
  /**
   * Reads the company's own session from the request headers and returns the
   * signed-in account id. The login and confirm pages then ask only for the decision.
   */
  currentAccount?: (input: { headers: Record<string, string | string[] | undefined> }) => string | null | Promise<string | null>
  /**
   * Optional. Returns the logged-in person's name, email, and picture.
   * When set, the server publishes `userinfo_endpoint` and answers `GET /oauth/userinfo`.
   */
  profile?: (account: string) => { name?: string; email?: string; picture?: string } | null | Promise<{ name?: string; email?: string; picture?: string } | null>
  /**
   * Runs once after a person approves a held action. Return `error` only when nothing took effect,
   * with `reason: 'facts_changed'` when the price or details changed. When the outcome is not known yet,
   * such as a payment still settling, return `{ working: true }` and call `finishApproval` once it is.
   */
  act?: (input: { account: string; authorization_details: unknown; caller: string }) => ActOutcome | Promise<ActOutcome>
  write?: boolean
  allowHttpClients?: boolean
  grants?: { token: string; account: string; client: string; scope?: 'read' | 'write' }[]
  waitSeconds?: number
  waitMs?: number
  retryAfter?: number
  retentionHours?: number
  dailyLimit?: number
  maxTurns?: number
  publicUrl?: string
  databaseUrl?: string
  /** SQLite file, or `:memory:`. Ignored when databaseUrl is a Postgres URL. */
  sqlitePath?: string
  /** Replaces SQLite and Postgres. Build one with `createKvStore`. */
  store?: CapStore
  accessTokenSeconds?: number
  writeAccessTokenSeconds?: number
  deviceInterval?: number
  hint?: string
  fetch?: typeof fetch
  /**
   * A read-only page of recent messages from every caller, for the owner.
   * Off unless set. The browser asks for `secret` with Basic auth; any username works.
   * `path` defaults to `/log` and cannot sit under `/cap/v1`, `/oauth`, or `/.well-known`.
   * Add `?format=json` for the same data as JSON.
   */
  log?: { secret: string; path?: string }
  extraRoutes?: (req: IncomingMessage, res: ServerResponse, url: URL) => boolean | Promise<boolean>
}

export type ListenAddress = {
  port: number
  address: string
  family: string
}

export type FinishedOutcome = { message: string; reference?: string } | { error: { message: string; reason?: string } }

export type ActOutcome = FinishedOutcome | { working: true; message?: string }

export type AccountAccess = { account: string; scope: 'read' | 'write'; caller: string }

export type ApprovalResult =
  | { confirmation: { id: string; status: 'pending'; url: string; summary: string; expires_at: string; authorization_details?: unknown[] } }
  | AnswerError

export type Handoff = {
  status: 'requested'
  summary: string
  url?: string
}

export type AccountHelpers = {
  /** The account behind the request's bearer token, for your own account routes. Null without a valid token for the agent in CAP-From. */
  accountFor(request: Request | IncomingMessage): Promise<AccountAccess | null>
  /** Holds an action until the person approves it on the confirm page. `act` runs it once after. */
  requestApproval(request: Request | IncomingMessage, input: { summary: string; authorization_details?: unknown[] }): Promise<ApprovalResult>
  /** Ends a confirmation that `act` left `working`, for example from a payment webhook. False when it is not `working`. */
  finishApproval(id: string, outcome: FinishedOutcome): Promise<boolean>
}

export type CapServer = AccountHelpers & {
  listen(port?: number, host?: string): Promise<ListenAddress | string | null>
  close(): Promise<void>
  fetch(request: Request): Promise<Response>
  handle(req: IncomingMessage, res: ServerResponse): Promise<void>
}

/** Any key-value service with JSON values. `close` is optional. */
export type KeyValue = {
  get(key: string): Promise<unknown | null>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  close?(): Promise<void>
}

/** Where the door keeps messages, logins, grants, and approvals. */
export type CapStore = { close(): Promise<void> } & Record<string, (...args: any[]) => Promise<unknown>>

/** A door store over a key-value service, for hosts without a disk. */
export function createKvStore(kv: KeyValue): CapStore

/** An in-memory key-value service, for tests and local runs. */
export function memoryKv(): KeyValue

export function createCapServer(options: CapServerOptions): Promise<CapServer>

export function createCapHandler(options: CapServerOptions): Promise<AccountHelpers & {
  handle(request: Request): Promise<Response>
  close(): Promise<void>
}>

export function checkDoor(origin: string, options?: {
  message?: string
  timeoutMs?: number
  fetch?: typeof fetch
}): Promise<{ ok: boolean; failures: string[] }>
