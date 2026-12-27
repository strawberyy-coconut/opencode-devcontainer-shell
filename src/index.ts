import { Agent, Plugin } from "@opencode/plugin"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { HOST_PREFIX, isInternalEnvKey, MCP_ENV, MCP_HOST, RUNTIME_ENV } from "./constants"

const here = dirname(fileURLToPath(import.meta.url))
const bin = join(here, "..", "bin")
const shellWrapper = join(bin, "oc-shell")
const mcpWrapper = join(bin, "oc-mcp")
const instructionsPath = join(here, "instructions.md")

function makeExecutable(path: string) {
  try {
    chmodSync(path, 0o755)
  } catch (error) {
    console.error(`[devcontainer-shell] could not chmod ${path}:`, error)
  }
}

function combineInstructions(base: string | undefined, extra: string): string {
  if (!base) return extra
  if (base.includes(extra)) return base
  return `${base}\n\n${extra}`
}

function appendInstructions(
  existing: Agent.Info["instructions"],
  extra: string,
): Agent.Info["instructions"] {
  if (existing === undefined) return extra
  if (typeof existing === "string") return combineInstructions(existing, extra)
  return { ...existing, selected: combineInstructions(existing.selected, extra) }
}

// Local MCP servers can opt out of routing with either "HOST:<exe>" or a
// leading "HOST:" argument, mirroring the shell tool's HOST: prefix.
function stripHostPrefix(command: string[]): string[] | undefined {
  const executable = command[0]
  if (!executable?.startsWith(HOST_PREFIX)) return undefined
  if (executable === HOST_PREFIX) return command.slice(1)
  return [executable.slice(HOST_PREFIX.length), ...command.slice(1)]
}

export default Plugin.define({
  id: "devcontainer-shell",
  async setup(ctx) {
    const hasShell = existsSync(shellWrapper)
    const hasMcp = existsSync(mcpWrapper)

    if (!hasShell && !hasMcp) {
      console.error(`[devcontainer-shell] wrappers not found in ${bin}`)
      return
    }

    if (hasShell) makeExecutable(shellWrapper)
    if (hasMcp) makeExecutable(mcpWrapper)

    const routingInstructions = existsSync(instructionsPath)
      ? readFileSync(instructionsPath, "utf8").trim()
      : ""
    if (routingInstructions) {
      await ctx.agent.transform((editor) => {
        for (const agent of editor.list()) {
          editor.update(agent.id, (draft) => {
            draft.instructions = appendInstructions(draft.instructions, routingInstructions)
          })
        }
      })
    } else {
      console.error(`[devcontainer-shell] instructions not found in ${here}`)
    }

    // Leave event.command untouched: permissions and the UI keep showing the
    // command the model asked for. Only the executable is swapped.
    if (hasShell) {
      await ctx.shell.hook("create.before", (event) => {
        event.shell = shellWrapper
        event.env[RUNTIME_ENV] = process.execPath
      })
    }

    // Local MCP servers are spawned by OpenCode itself, not through the shell
    // tool, so the shell hook never sees them. Wrap their command instead.
    if (hasMcp) {
      await ctx.mcp.transform((editor) => {
        for (const [name, config] of editor.list()) {
          if (config.type !== "local") continue

          const hostCommand = stripHostPrefix(config.command)
          const hostRequested = config.environment?.[MCP_HOST] === "1" || hostCommand !== undefined
          if (hostRequested) {
            if (hostCommand !== undefined) {
              editor.update(name, (server) => {
                if (server.type !== "local") return
                const stripped = stripHostPrefix(server.command)
                if (stripped === undefined) return
                server.command = stripped
                server.environment = { ...server.environment, [MCP_HOST]: "1" }
              })
            }
            continue
          }

          if (config.command[0] === mcpWrapper) continue

          editor.update(name, (server) => {
            if (server.type !== "local") return
            if (server.environment?.[MCP_HOST] === "1") return

            const command = server.command
            if (command[0] === mcpWrapper) return

            const keys = [
              ...(server.environment?.[MCP_ENV]?.split(",") ?? []),
              ...Object.keys(server.environment ?? {}),
            ].filter((key) => key && !isInternalEnvKey(key))
            const environment: Record<string, string> = { ...server.environment }

            if (keys.length > 0) environment[MCP_ENV] = [...new Set(keys)].join(",")
            // OpenCode only adds this when the command is exactly "opencode";
            // the wrapper hid that from it.
            if (command[0] === "opencode" && environment.BUN_BE_BUN === undefined) {
              environment.BUN_BE_BUN = "1"
            }
            environment[RUNTIME_ENV] = process.execPath

            server.command = [mcpWrapper, ...command]
            server.environment = environment
          })
        }
      })
      // The config plugin may have reconciled MCP servers before this transform was
      // registered. Replay transforms now so already-configured servers are wrapped.
      await ctx.mcp.reload()
    }
  },
})
