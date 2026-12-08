import { createAnswer } from '@conciergeprotocol/agent'
import { createCapHandler, createKvStore, memoryKv } from '@conciergeprotocol/server'

function getSiteUrl(): string {
  if (process.env.SITE_URL) return process.env.SITE_URL
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  }
  return 'http://localhost:3000'
}

function getSiteName(): string {
  return process.env.SITE_NAME || 'My Site'
}

const SITE_NAME = getSiteName()
const SITE_URL = getSiteUrl()
const MODEL = process.env.CAP_MODEL || 'anthropic/claude-sonnet-4.5'

const instructions = `You are the concierge for ${SITE_NAME}, the website at ${SITE_URL}. Answer from the website. End each answer with the link to the page you used. When the site does not say, say so and link to ${SITE_URL}.`

let handlerPromise: ReturnType<typeof createCapHandler> | null = null

async function getHandler() {
  if (handlerPromise) return handlerPromise
  
  handlerPromise = (async () => {
    const sources: Array<{ type: 'site' | 'llms'; url: string }> = [
      { type: 'site', url: SITE_URL },
    ]
    
    const llmsTxtUrl = process.env.LLMS_TXT_URL
    if (llmsTxtUrl) {
      sources.push({ type: 'llms', url: llmsTxtUrl })
    }

    const answer = await createAnswer({
      model: MODEL,
      instructions,
      sources,
      dailyTokens: Number(process.env.CAP_DAILY_TOKENS || 500_000),
    })

    const storeOptions: Record<string, unknown> = {}
    
    if (process.env.DATABASE_URL) {
      storeOptions.databaseUrl = process.env.DATABASE_URL
    } else if (process.env.VERCEL) {
      console.warn('DATABASE_URL not set. Using in-memory storage (messages will be lost on restart).')
      storeOptions.store = createKvStore(memoryKv())
    }

    return createCapHandler({
      agent: { name: SITE_NAME },
      answer,
      dailyLimit: Number(process.env.CAP_DAILY_LIMIT || 50),
      publicUrl: process.env.PUBLIC_URL || '',
      ...storeOptions,
    })
  })()

  return handlerPromise
}

export async function handleCapRequest(request: Request): Promise<Response> {
  const handler = await getHandler()
  return handler.handle(request)
}

export function getAgentTxt(): string {
  const capUrl = process.env.PUBLIC_URL
    ? `${process.env.PUBLIC_URL}/cap/v1`
    : `${SITE_URL}/cap/v1`
  
  return [
    'Protocol: CAP/1.0',
    `Name: ${SITE_NAME}`,
    `CAP: ${capUrl}`,
    '',
    'Ask questions about this site. The agent answers from the published pages.',
    '',
  ].join('\n')
}

export { getSiteUrl, getSiteName }
