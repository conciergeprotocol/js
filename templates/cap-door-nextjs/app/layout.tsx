import type { Metadata } from 'next'
import { headers } from 'next/headers'

export const metadata: Metadata = {
  title: process.env.SITE_NAME || 'CAP Door',
  description: 'A Concierge Agent Protocol door that answers AI agents.',
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const headersList = await headers()
  const host = headersList.get('host') || 'localhost:3000'
  const proto = headersList.get('x-forwarded-proto') || 'http'
  const agentTxtUrl = `${proto}://${host}/agent.txt`

  return (
    <html lang="en">
      <head>
        <link rel="agent" href={agentTxtUrl} />
      </head>
      <body>{children}</body>
    </html>
  )
}
