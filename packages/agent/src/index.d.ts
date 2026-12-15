export type LlmsSource = {
  type: 'llms'
  url: string
  name?: string
}

/** A public website, read from its sitemap or its home page links. */
export type SiteSource = {
  type: 'site'
  url: string
  name?: string
  /** Pages to read, including the home page. Default 50. */
  maxPages?: number
}

export type McpSource = {
  type: 'mcp'
  url: string
  name?: string
  headers?: Record<string, string>
}

export type WriteTool = {
  write: true
  tool: unknown
}

export type AnswerInput = {
  message: string
  context?: Record<string, unknown>
  history?: { message: string; context?: Record<string, unknown>; reply?: string | null }[]
  account?: string | null
  scope?: 'read' | 'write' | null
  caller?: string
}

/** Model tokens for one answer. The server keeps them for the owner and never sends them to the caller. */
export type TokenUsage = { input_tokens: number | null; output_tokens: number | null }

export type AnswerResult =
  | { reply: string; usage?: TokenUsage }
  | { error: { code: string; message: string }; usage?: TokenUsage }

export type CapAnswer = ((input: AnswerInput) => Promise<AnswerResult>) & {
  close(): Promise<void>
}

export function createAnswer(options: {
  /** A provider model object, or a `provider/model` string for the AI Gateway. */
  model: unknown
  instructions?: string
  sources?: Array<LlmsSource | SiteSource | McpSource>
  /** AI SDK tools. Wrap a tool as `{ write: true, tool }` to keep it off a read-only caller. */
  tools?: Record<string, unknown | WriteTool>
  maxSteps?: number
  /** Token cap for this process, reset at UTC midnight. A restart clears the count. */
  dailyTokens?: number
  /** When true, write tools run for a caller whose grant scope is `write`. */
  executeWrites?: boolean
  fetch?: typeof fetch
  /** Custom generate function (defaults to AI SDK's generateText). Use to inject per-request auth like OIDC tokens. */
  generate?: (options: { model: unknown; system?: string; messages: unknown[]; tools?: unknown; [key: string]: unknown }) => Promise<unknown>
  /** Called with a failed model call. The caller only sees "The agent could not answer." Defaults to `console.error`. */
  onError?: (error: unknown) => void
}): Promise<CapAnswer>
