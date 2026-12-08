#!/usr/bin/env node

import { createCapServer } from '@conciergeprotocol/server'

const PORT = process.env.PORT || 3001
const DATABASE_URL = process.env.DATABASE_URL

async function main() {
  const cap = await createCapServer({
    agent: { name: 'Test Site' },
    answer: async ({ message }) => {
      return `You asked: "${message}". This is a stub response from the test server.`
    },
    dailyLimit: 50,
    databaseUrl: DATABASE_URL || undefined,
    publicUrl: `http://127.0.0.1:${PORT}`,
  })

  const address = await cap.listen(Number(PORT), '127.0.0.1')
  console.log(`Stub CAP door running on http://127.0.0.1:${address.port}`)
}

main().catch((err) => {
  console.error('Failed to start:', err)
  process.exit(1)
})
