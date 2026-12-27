import { canonicalPath, mapPath, resolveContainer, rewritePaths } from "../container"
import { CONTEXT_ENV_KEYS, DISABLE_ENV, MCP_ENV } from "../constants"
import { restoreBunBeBunEnv, runProcess } from "../process"

restoreBunBeBunEnv()

const args = process.argv.slice(2)

if (args.length === 0) {
  process.stderr.write("oc-mcp: missing command\n")
  process.exit(127)
}

function runHostCommand(commandArgs: string[]): Promise<number> {
  return runProcess(commandArgs[0], commandArgs.slice(1))
}

let code = 0
try {
  if (process.env[DISABLE_ENV] === "1") {
    code = await runHostCommand(args)
  } else {
    const cwd = process.cwd()
    const here = canonicalPath(cwd)
    const container = resolveContainer(here)

    // No devcontainer for this directory: behave like a normal host process.
    if (!container) {
      code = await runHostCommand(args)
    } else {
      const mapped = mapPath(here, container)
      const pwd = process.env.PWD
      const rawCwd = pwd && canonicalPath(pwd) === here ? pwd : cwd
      const replacements = [
        [rawCwd, mapped],
        [here, mapped],
        [container.hostSource, container.containerDestination],
      ] as const
      const mappedArgs = args.map((arg) => rewritePaths(arg, replacements))

      // The wrapper receives the server config's environment from OpenCode.
      // Forward those variables (named by the transform) plus the usual
      // OpenCode context.
      const keys: string[] = [...CONTEXT_ENV_KEYS]
      const extra = process.env[MCP_ENV]
      if (extra) keys.push(...extra.split(","))

      const seen = new Set<string>()
      const envArgs: string[] = []
      for (const key of keys) {
        if (!key || seen.has(key)) continue
        seen.add(key)
        if (!Object.hasOwn(process.env, key)) continue

        const value = rewritePaths(process.env[key] ?? "", [
          [container.hostSource, container.containerDestination],
        ])
        envArgs.push("-e", `${key}=${value}`)
      }

      code = await runProcess(container.engine, [
        "exec",
        "-i",
        ...envArgs,
        "-w",
        mapped,
        container.containerId,
        ...mappedArgs,
      ])
    }
  }
} catch (error) {
  process.stderr.write(`oc-mcp: ${error instanceof Error ? error.message : String(error)}\n`)
  code = 127
}

process.exit(code)
