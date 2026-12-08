# CAP Door for Next.js

A [Concierge Agent Protocol](https://conciergeprotocol.org) door that answers AI agents from your website's pages. Deploy to Vercel in one click.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fconciergeprotocol%2Fcap-door-nextjs&env=AI_GATEWAY_API_KEY,SITE_NAME,SITE_URL&envDescription=AI%20Gateway%20key%20and%20site%20configuration&envLink=https%3A%2F%2Fvercel.com%2Fdocs%2Fai-gateway&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon-postgres%22%7D%5D)

## What it does

The door reads your website's pages and answers questions from them. AI agents using the Concierge Agent Protocol can ask the door questions like "What are your pricing plans?" or "How do I contact support?" and get accurate answers with links to the source pages.

## Deploy

1. Click the Deploy button above
2. Connect your GitHub account and create the repository
3. Add the Neon Postgres integration when prompted (required for serverless)
4. Set the environment variables:
   - `AI_GATEWAY_API_KEY` — Your [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) API key
   - `SITE_NAME` — The name of your site (shown in agent.txt)
   - `SITE_URL` — The URL of the site the door answers for
5. Deploy

## After deployment

1. Add a `<link rel="agent">` tag to your site's home page:

   ```html
   <link rel="agent" href="https://your-door.vercel.app/agent.txt">
   ```

2. Or redirect `https://yoursite.com/agent.txt` to your door's `/agent.txt`

3. Test at [conciergeprotocol.org/check](https://conciergeprotocol.org/check)

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `AI_GATEWAY_API_KEY` | Yes | Vercel AI Gateway API key |
| `SITE_NAME` | Yes | Name shown in agent.txt |
| `SITE_URL` | Yes | URL of the site to answer for |
| `DATABASE_URL` | Yes | Postgres connection string (auto-set by Neon integration) |
| `LLMS_TXT_URL` | No | URL to your llms.txt if the site has one |
| `PUBLIC_URL` | No | Override the door's public URL if different from deployment URL |
| `CAP_MODEL` | No | Model to use (default: `anthropic/claude-sonnet-4.5`) |
| `CAP_DAILY_TOKENS` | No | Model tokens per UTC day (default: 500000) |
| `CAP_DAILY_LIMIT` | No | Messages per caller per day (default: 50) |

## Local development

```sh
cp .env.example .env   # add AI_GATEWAY_API_KEY and configure site
npm install
npm run dev
npm run check          # test the door
```

For local development without Postgres, messages are stored in memory and lost on restart. Set `DATABASE_URL` to a local Postgres for persistence.

## Alternative: Cosmic-hosted door

For a no-setup alternative, use a [Cosmic](https://cosmic.sh)-hosted door. It handles hosting, storage, and the AI Gateway key — just point your `agent.txt` to it.

## Protocol

The Concierge Agent Protocol is documented at [conciergeprotocol.org](https://conciergeprotocol.org). This door implements the server side:

- `GET /agent.txt` — The agent card with protocol version, name, and CAP URL
- `GET /cap/v1` — API help text
- `POST /cap/v1/messages` — Ask a question
- `GET /cap/v1/messages/:id` — Get a message by ID

## License

Apache 2.0
