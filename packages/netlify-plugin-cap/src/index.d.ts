export interface CapConfig {
  doorUrl: string
  siteName: string
  chatUrl: string
  oauthUrl: string
}

export interface PluginInputs {
  doorUrl?: string
  siteName?: string
  chatUrl?: string
  oauthUrl?: string
}

export interface PluginConstants {
  PUBLISH_DIR: string
  FUNCTIONS_SRC?: string
  FUNCTIONS_DIST?: string
  IS_LOCAL: boolean
  CONFIG_PATH?: string
  NETLIFY_BUILD_VERSION: string
  SITE_ID?: string
}

export interface PluginUtils {
  build: {
    failBuild(message: string, options?: { error?: Error }): void
    failPlugin(message: string, options?: { error?: Error }): void
    cancelBuild(message: string, options?: { error?: Error }): void
  }
  status: {
    show(options: { title?: string; summary: string; text?: string }): void
  }
  cache: {
    save(path: string | string[], options?: object): Promise<boolean>
    restore(path: string | string[], options?: object): Promise<boolean>
    list(options?: object): Promise<string[]>
    remove(path: string | string[]): Promise<boolean>
    has(path: string | string[]): Promise<boolean>
  }
  run: {
    command(command: string, options?: object): Promise<object>
  }
  functions: {
    add(path: string): Promise<void>
    list(): Promise<object[]>
  }
}

export interface PluginContext {
  inputs: PluginInputs
  constants: PluginConstants
  utils: PluginUtils
}

export function onPostBuild(context: PluginContext): Promise<void>
export function handlePostBuild(context: PluginContext): Promise<void>
export function resolveConfig(inputs: PluginInputs): CapConfig
export function validateConfig(config: CapConfig): string[]
export function buildAgentTxt(config: CapConfig): string
export function writeAgentTxt(publishDir: string, config: CapConfig): Promise<void>
export function buildLinkHeader(agentTxtPath?: string): string
export function mergeHeadersContent(existing: string, linkHeader: string): string
export function mergeHeaders(publishDir: string, config: CapConfig): Promise<void>
