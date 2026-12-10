# Mode 2 Design: Host CAP Door on Netlify Functions

This document outlines the design for a future enhancement where the plugin would host a complete CAP door using Netlify Functions, rather than pointing to an existing door.

## Current Status

**Not yet implemented.** Mode 1 (point at existing door) ships first.

## Technical Approach

### Function Injection

Netlify plugins can inject functions using `utils.functions.add()` in the `onPreBuild` event:

```javascript
export async function onPreBuild({ utils, constants }) {
  // Write function file
  const functionCode = generateCapFunction(config)
  const functionPath = join(constants.FUNCTIONS_SRC || 'netlify/functions', 'cap.js')
  await writeFile(functionPath, functionCode)
  await utils.functions.add(functionPath)
}
```

### Storage

Netlify offers [Netlify DB](https://docs.netlify.com/database/overview/) which provides Postgres via `NETLIFY_DATABASE_URL`. The `@conciergeprotocol/server` already supports Postgres:

```javascript
import { createCapHandler } from '@conciergeprotocol/server'

const door = await createCapHandler({
  databaseUrl: process.env.NETLIFY_DATABASE_URL || process.env.DATABASE_URL,
  agent: { name: process.env.CAP_SITE_NAME },
  answer: async (input) => {
    // AI-powered answer function
  }
})
```

### AI Model Integration

The answer function requires an AI model. Options:

1. **AI Gateway / AI SDK**: Use `@ai-sdk/openai`, `@ai-sdk/anthropic` etc. with `AI_GATEWAY_API_KEY` or provider-specific keys
2. **OpenAI-compatible endpoint**: Accept a generic `AI_API_KEY` and `AI_MODEL` env vars
3. **Use `@conciergeprotocol/agent`**: The existing package that builds an answer function from a model

### Configuration

New inputs for Mode 2:

```yaml
inputs:
  - name: hostDoor
    description: >
      When true, host a CAP door as a Netlify Function instead of pointing
      to an external door. Requires Netlify DB and an AI model key.
    required: false
    default: false
  - name: modelProvider
    description: >
      AI model provider (openai, anthropic, etc.). Set via AI_MODEL_PROVIDER.
    required: false
  - name: modelName
    description: >
      AI model name. Set via AI_MODEL_NAME.
    required: false
```

Environment variables:
- `AI_API_KEY` or `AI_GATEWAY_API_KEY`: API key for the AI model
- `NETLIFY_DATABASE_URL` or `DATABASE_URL`: Postgres connection string

## Implementation Challenges

### 1. Serverless Cold Starts

The `@conciergeprotocol/server` creates a full HTTP server with:
- Database connection pool
- OAuth state machine
- Request handlers

For serverless, we need:
- Use `createCapHandler` which returns a Fetch handler
- Lazy database connections
- Stateless OAuth (store tokens in DB only)

### 2. Function Size

Dependencies to bundle:
- `@conciergeprotocol/server` (~30KB)
- `pg` for Postgres (~150KB)
- AI SDK packages (varies)
- `zod` for validation

Consider esbuild/bundling configuration.

### 3. Database Migrations

The CAP server needs tables for messages, grants, etc. Options:
- Run migrations on first request (slow cold start)
- Separate migration script/command
- Document manual setup

### 4. Rate Limiting

CAP doors need rate limiting. In serverless:
- Store rate limit counters in database
- Or use Netlify Blobs for fast counting
- Accept higher limits for serverless

## Proposed API

```toml
[[plugins]]
  package = "@conciergeprotocol/netlify-plugin-cap"

  [plugins.inputs]
    # Mode 2: Host the door
    hostDoor = true
    siteName = "Example Store"
    # Optional: customize the function path
    functionPath = "/.netlify/functions/cap"
```

Environment variables:
```
AI_API_KEY=sk-...
NETLIFY_DATABASE_URL=postgresql://...
```

## Alternative: Standalone Package

Instead of adding Mode 2 to this plugin, consider a separate package:

- `@conciergeprotocol/netlify-cap-function` - Pre-built function you deploy
- `create-cap-door --template netlify` - Scaffold a Netlify-ready door

This keeps the plugin focused and simple.

## Next Steps

1. Prototype the function code generation
2. Test with Netlify Dev locally
3. Test database migrations
4. Document AI model setup
5. Consider the standalone package alternative

## References

- [Netlify Functions](https://docs.netlify.com/functions/overview/)
- [Netlify DB](https://docs.netlify.com/database/overview/)
- [@conciergeprotocol/server](https://www.npmjs.com/package/@conciergeprotocol/server)
- [utils.functions.add](https://www.npmjs.com/package/@netlify/functions-utils)
