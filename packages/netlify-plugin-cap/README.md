# @conciergeprotocol/netlify-plugin-cap

Netlify build plugin that makes any Netlify site [CAP-ready](https://conciergeprotocol.org) (Concierge Agent Protocol).

This plugin writes an `agent.txt` file and adds the `Link` header on your homepage, so AI agents can find your site's CAP door. It does not run the door. It only points to one.

## Get a door

`doorUrl` and `siteName` turn the plugin on. Until both are set, the build continues, the deploy log shows "CAP not configured: set CAP_DOOR_URL and CAP_SITE_NAME", and the plugin writes nothing.

1. [Cosmic](https://www.cosmicjs.com/cap) hosts the door for you, from content you publish there or from your public pages. Copy the door URL it gives you into `CAP_DOOR_URL`.
2. Or run your own door: `npx create-cap-door https://your-site.example`, then point `CAP_DOOR_URL` at it.

## What is CAP?

The [Concierge Agent Protocol](https://conciergeprotocol.org/docs/spec) lets AI agents ask a company's agent questions and get answers back. The company's tools, prompts, and keys stay with the company.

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
npm install --save-dev @conciergeprotocol/netlify-plugin-cap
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

| Input | Environment Variable | Needed to enable | Description |
|-------|---------------------|-----------------|-------------|
| `doorUrl` | `CAP_DOOR_URL` | Yes | The CAP endpoint URL (e.g., `https://example.com/cap/v1`) |
| `siteName` | `CAP_SITE_NAME` | Yes | The public name of your site/agent |
| `chatUrl` | `CAP_CHAT_URL` | No | URL to the chat page for humans |
| `oauthUrl` | `CAP_OAUTH_URL` | No | OAuth authorization server URL for account questions |

Set the environment variables under Site configuration > Environment variables:

- `CAP_DOOR_URL`
- `CAP_SITE_NAME`
- `CAP_CHAT_URL` (optional)
- `CAP_OAUTH_URL` (optional)

A value that is set but not an `http` or `https` URL fails the build. A missing `CAP_DOOR_URL` or `CAP_SITE_NAME` does not.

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

See [Get a door](#get-a-door) for where the door URL comes from, and the [CAP specification](https://conciergeprotocol.org/docs/spec) for the protocol.

## License

Apache-2.0
