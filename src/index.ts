import { Plugin } from "@opencode/plugin"
import { chmodSync, existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const bin = join(here, "..", "bin")
const shellWrapper = join(bin, "oc-shell")
const mcpWrapper = join(bin, "oc-mcp")

// Local MCP servers inherit the server config's environment from OpenCode. The
// MCP transform records the declared keys here so oc-mcp can forward them into
// the container, where the container's own environment is used otherwise.
const MCP_ENV = "OPENCODE_DC_MCP_ENV"
// Escape hatch: put this in a local MCP server's environment to leave it on the host.
const MCP_HOST = "OPENCODE_DC_HOST"

function makeExecutable(path: string) {
  try {
    chmodSync(path, 0o755)
  } catch (error) {
    console.error(`[devcontainer-shell] could not chmod ${path}:`, error)
  }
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

    // Leave event.command untouched: permissions and the UI keep showing the
    // command the model asked for. Only the executable is swapped.
    if (hasShell) {
      await ctx.shell.hook("create.before", (event) => {
        event.shell = shellWrapper
      })
    }

    // Local MCP servers are spawned by OpenCode itself, not through the shell
    // tool, so the shell hook never sees them. Wrap their command instead.
    if (hasMcp) {
      await ctx.mcp.transform((editor) => {
        const wrap = editor.list().flatMap(([name, config]) =>
          config.type === "local" &&
          config.environment?.[MCP_HOST] !== "1" &&
          config.command[0] !== mcpWrapper
            ? [name]
            : [],
        )

        for (const name of wrap) {
          editor.update(name, (server) => {
            if (server.type !== "local") return
            if (server.environment?.[MCP_HOST] === "1") return

            const command = server.command
            if (command[0] === mcpWrapper) return

            const keys = [
              ...(server.environment?.[MCP_ENV]?.split(",") ?? []),
              ...Object.keys(server.environment ?? {}),
            ].filter(Boolean)
            const environment: Record<string, string> = { ...server.environment }

            if (keys.length > 0) environment[MCP_ENV] = [...new Set(keys)].join(",")
            // OpenCode only adds this when the command is exactly "opencode";
            // the wrapper hid that from it.
            if (command[0] === "opencode" && environment.BUN_BE_BUN === undefined) {
              environment.BUN_BE_BUN = "1"
            }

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
