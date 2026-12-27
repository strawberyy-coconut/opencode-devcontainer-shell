export const HOST_PREFIX = "HOST:"

export const MCP_ENV = "OPENCODE_DC_MCP_ENV"
export const MCP_HOST = "OPENCODE_DC_HOST"

export const ENGINE_ENV = "OPENCODE_DC_ENGINE"
export const DISABLE_ENV = "OPENCODE_DC_DISABLE"
export const RUNTIME_ENV = "OPENCODE_DC_BUN"

export const CONTEXT_ENV_KEYS = [
  "OPENCODE_SESSION_ID",
  "AGENT",
  "OPENCODE",
  "AI_AGENT",
] as const

// Plugin-internal routing controls are never forwarded into the container.
export function isInternalEnvKey(key: string): boolean {
  return key.startsWith("OPENCODE_DC_")
}
