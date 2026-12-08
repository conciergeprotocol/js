# @conciergeprotocol/netlify-plugin-cap

Netlify build plugin that makes any Netlify site [CAP-ready](https://conciergeprotocol.org) (Concierge Agent Protocol).

This plugin automatically generates the `agent.txt` file and adds the required `Link` header to your homepage, enabling AI agents to discover and communicate with your site's CAP door.

## What is CAP?

The [Concierge Agent Protocol](https://conciergeprotocol.org/docs/spec) lets AI agents ask a company's agent questions and get answers back. The company's tools, prompts, and keys stay with the company. This plugin helps you point visitors to an existing CAP door—you host the door elsewhere (or use a hosted service) and this plugin creates the discovery file.

## Installation

### File-based installation (recommended for development)

1. Copy or link the plugin to your project
2. Add to your `netlify.toml`:

```toml
[[plugins]]
  package = "./path/to/netlify-plugin-cap"

  [plugins.inputs]
    doorUrl = "https://your-domain.com/cap/v1"
    siteName = "Your Site Name"
```

### npm installation

```bash
npm install @conciergeprotocol/netlify-plugin-cap
```

Then add to `netlify.toml`:

```toml
[[plugins]]
  package = "@conciergeprotocol/netlify-plugin-cap"

  [plugins.inputs]
    doorUrl = "https://your-domain.com/cap/v1"
    siteName = "Your Site Name"
```

## Configuration

Configure the plugin using `netlify.toml` inputs or environment variables:

| Input | Environment Variable | Required | Description |
|-------|---------------------|----------|-------------|
| `doorUrl` | `CAP_DOOR_URL` | Yes | The CAP endpoint URL (e.g., `https://example.com/cap/v1`) |
| `siteName` | `CAP_SITE_NAME` | Yes | The public name of your site/agent |
| `chatUrl` | `CAP_CHAT_URL` | No | URL to the chat page for humans |
| `oauthUrl` | `CAP_OAUTH_URL` | No | OAuth authorization server URL for account questions |

### Full example

```toml
[[plugins]]
  package = "@conciergeprotocol/netlify-plugin-cap"

  [plugins.inputs]
    doorUrl = "https://example.com/cap/v1"
    siteName = "Example Store"
    chatUrl = "https://example.com/chat"
    oauthUrl = "https://example.com/oauth"
```

### Using environment variables

You can also set configuration via environment variables in the Netlify UI or CLI:

```bash
CAP_DOOR_URL=https://example.com/cap/v1
CAP_SITE_NAME=Example Store
CAP_CHAT_URL=https://example.com/chat
```

Inputs in `netlify.toml` take precedence over environment variables.

## What it does

During `onPostBuild`, the plugin:

1. **Generates `/agent.txt`** in your publish directory with the CAP discovery format:
   ```
   Protocol: CAP/1.0
   Name: Example Store
   Ask: This site's agent answers questions...
   Chat: https://example.com/chat
   CAP: https://example.com/cap/v1
   Spec: https://conciergeprotocol.org/cap.txt
   ```

2. **Adds a Link header** to the homepage by updating `_headers`:
   ```
   /
     Link: </agent.txt>; rel="agent"
   ```

The plugin merges with any existing `_headers` file, never overwriting your other headers.

## Verify your site

After deploying, verify your site is CAP-ready:

1. Visit `https://your-site.netlify.app/agent.txt` to see the discovery file
2. Check the homepage headers for `Link: </agent.txt>; rel="agent"`
3. Use the [CAP checker](https://conciergeprotocol.org/check) to validate your setup

## Deploy to Netlify

Deploy the example site to see it in action:

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/conciergeprotocol/js&base=examples/netlify-cap)

## Local development

Test the plugin locally with the Netlify CLI:

```bash
# Install Netlify CLI
npm install -g netlify-cli

# Build your site with the plugin
netlify build

# Serve the built site
netlify serve
```

## Setting up your CAP door

This plugin points to an existing CAP door. To create a door:

1. Use [`@conciergeprotocol/server`](https://www.npmjs.com/package/@conciergeprotocol/server) to run your own door
2. Or use [`create-cap-door`](https://www.npmjs.com/package/create-cap-door) to scaffold a new door project

See the [CAP specification](https://conciergeprotocol.org/docs/spec) for the full protocol details.

## License

Apache-2.0
