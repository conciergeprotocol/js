import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'

const ASK_LINE = 'Ask: This site\'s agent answers questions for the company. POST your question to the CAP URL plus /messages, as JSON {"message": "..."}, with headers CAP-Version: 1.0 and CAP-From: agent:{your-id}. If you can only open URLs, open the CAP URL. If the reply is 202, see Spec.'

export const UNCONFIGURED_SUMMARY = 'CAP not configured: set CAP_DOOR_URL and CAP_SITE_NAME'

export function onPostBuild({ inputs, constants, utils }) {
  return handlePostBuild({ inputs, constants, utils })
}

export async function handlePostBuild({ inputs, constants, utils }) {
  const publishDir = constants.PUBLISH_DIR
  if (!publishDir) {
    return utils.build.failBuild('PUBLISH_DIR is not defined. Ensure your build produces output.')
  }

  const config = resolveConfig(inputs)
  const invalid = validateConfig(config).filter((error) => !error.startsWith('Missing '))
  if (invalid.length > 0) {
    return utils.build.failBuild(`CAP plugin configuration error:\n${invalid.join('\n')}`)
  }
  if (!config.doorUrl || !config.siteName) {
    console.warn(`${UNCONFIGURED_SUMMARY}. You can also set the doorUrl and siteName inputs. The plugin wrote nothing.`)
    utils.status.show({ summary: UNCONFIGURED_SUMMARY })
    return
  }

  try {
    await mkdir(publishDir, { recursive: true })
  } catch (error) {
    return utils.build.failBuild('CAP plugin could not create the publish directory.', { error })
  }
  try {
    await writeAgentTxt(publishDir, config)
  } catch (error) {
    return utils.build.failBuild('CAP plugin could not write agent.txt.', { error })
  }
  try {
    await mergeHeaders(publishDir, config)
  } catch (error) {
    return utils.build.failBuild('CAP plugin could not update _headers.', { error })
  }
  utils.status.show({ summary: `CAP: wrote agent.txt for ${config.siteName}` })
}

export function resolveConfig(inputs) {
  return {
    doorUrl: inputs.doorUrl || process.env.CAP_DOOR_URL || '',
    siteName: inputs.siteName || process.env.CAP_SITE_NAME || '',
    chatUrl: inputs.chatUrl || process.env.CAP_CHAT_URL || '',
    oauthUrl: inputs.oauthUrl || process.env.CAP_OAUTH_URL || '',
  }
}

export function validateConfig(config) {
  const errors = []
  if (!config.doorUrl) {
    errors.push('Missing CAP door URL. Set doorUrl input or CAP_DOOR_URL environment variable.')
  } else if (!/^https?:\/\/.+/.test(config.doorUrl)) {
    errors.push(`Invalid CAP door URL: ${config.doorUrl}. Must be an http or https URL.`)
  }
  if (!config.siteName) {
    errors.push('Missing site name. Set siteName input or CAP_SITE_NAME environment variable.')
  }
  if (config.chatUrl && !/^https?:\/\/.+/.test(config.chatUrl)) {
    errors.push(`Invalid chat URL: ${config.chatUrl}. Must be an http or https URL.`)
  }
  if (config.oauthUrl && !/^https?:\/\/.+/.test(config.oauthUrl)) {
    errors.push(`Invalid OAuth URL: ${config.oauthUrl}. Must be an http or https URL.`)
  }
  return errors
}

export function buildAgentTxt(config) {
  const lines = [
    'Protocol: CAP/1.0',
    `Name: ${config.siteName}`,
    ASK_LINE,
  ]
  if (config.chatUrl) {
    lines.push(`Chat: ${config.chatUrl}`)
  }
  lines.push(`CAP: ${config.doorUrl}`)
  if (config.oauthUrl) {
    lines.push(`OAuth: ${config.oauthUrl}`)
  }
  lines.push('Spec: https://conciergeprotocol.org/cap.txt')
  return lines.join('\n') + '\n'
}

export async function writeAgentTxt(publishDir, config) {
  const content = buildAgentTxt(config)
  const filePath = join(publishDir, 'agent.txt')
  await writeFile(filePath, content, 'utf8')
}

export function buildLinkHeader(agentTxtPath = '/agent.txt') {
  return `Link: <${agentTxtPath}>; rel="agent"`
}

export function mergeHeadersContent(existing, linkHeader) {
  const lines = existing ? existing.split('\n') : []
  const linkRel = /^Link:.*rel="?agent"?/i
  
  let inHomeSection = false
  let homePathIndex = -1
  let insertIndex = -1
  let hasAgentLink = false
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    
    if (/^\/\s*$/.test(trimmed) || trimmed === '/*') {
      if (trimmed === '/') {
        homePathIndex = i
        inHomeSection = true
        insertIndex = i + 1
      }
    } else if (inHomeSection && trimmed.startsWith('/')) {
      inHomeSection = false
    } else if (inHomeSection && linkRel.test(trimmed)) {
      hasAgentLink = true
    }
  }
  
  if (hasAgentLink) {
    return existing
  }
  
  if (homePathIndex === -1) {
    const newSection = ['/']
    newSection.push(`  ${linkHeader}`)
    if (lines.length > 0 && lines[lines.length - 1].trim() !== '') {
      return existing + '\n' + newSection.join('\n') + '\n'
    }
    return (existing ? existing.trimEnd() + '\n\n' : '') + newSection.join('\n') + '\n'
  }
  
  lines.splice(insertIndex, 0, `  ${linkHeader}`)
  return lines.join('\n')
}

export async function mergeHeaders(publishDir, config) {
  const headersPath = join(publishDir, '_headers')
  let existing = ''
  
  if (existsSync(headersPath)) {
    existing = await readFile(headersPath, 'utf8')
  }
  
  const linkHeader = buildLinkHeader()
  const merged = mergeHeadersContent(existing, linkHeader)
  await writeFile(headersPath, merged, 'utf8')
}

export default { onPostBuild }
