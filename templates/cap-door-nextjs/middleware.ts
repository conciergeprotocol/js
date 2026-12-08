import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  const response = NextResponse.next()
  
  if (request.nextUrl.pathname === '/') {
    const proto = request.headers.get('x-forwarded-proto') || 'http'
    const host = request.headers.get('host') || 'localhost:3000'
    const agentTxtUrl = `${proto}://${host}/agent.txt`
    response.headers.set('Link', `<${agentTxtUrl}>; rel="agent"`)
  }
  
  return response
}

export const config = {
  matcher: '/',
}
