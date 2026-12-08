import { getAgentTxt } from '@/lib/cap'

export async function GET() {
  return new Response(getAgentTxt(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=60',
    },
  })
}
