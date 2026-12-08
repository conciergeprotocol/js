import { headers } from 'next/headers'
import { getSiteName } from '@/lib/cap'

export default async function Home() {
  const headersList = await headers()
  const host = headersList.get('host') || 'localhost:3000'
  const proto = headersList.get('x-forwarded-proto') || 'http'
  const origin = `${proto}://${host}`

  const siteName = getSiteName()

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: '600px', margin: '2rem auto', padding: '0 1rem' }}>
      <h1>{siteName} CAP Door</h1>
      <p>
        This is a <a href="https://conciergeprotocol.org">Concierge Agent Protocol</a> door.
        AI agents can ask questions about the site and get answers from its pages.
      </p>
      
      <h2>Endpoints</h2>
      <ul>
        <li>
          <code><a href={`${origin}/agent.txt`}>/agent.txt</a></code> — The agent card
        </li>
        <li>
          <code><a href={`${origin}/cap/v1`}>/cap/v1</a></code> — API help
        </li>
        <li>
          <code>/cap/v1/messages</code> — POST to ask a question
        </li>
      </ul>

      <h2>Test it</h2>
      <p>
        Check this door at{' '}
        <a href={`https://conciergeprotocol.org/check?url=${encodeURIComponent(origin)}`}>
          conciergeprotocol.org/check
        </a>
      </p>
    </main>
  )
}

export async function generateMetadata() {
  const headersList = await headers()
  const host = headersList.get('host') || 'localhost:3000'
  const proto = headersList.get('x-forwarded-proto') || 'http'
  const agentTxtUrl = `${proto}://${host}/agent.txt`

  return {
    other: {
      'Link': `<${agentTxtUrl}>; rel="agent"`,
    },
  }
}
