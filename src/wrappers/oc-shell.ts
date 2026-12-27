import { canonicalPath, mapPath, resolveContainer, rewritePaths } from "../container"
import { CONTEXT_ENV_KEYS, DISABLE_ENV, HOST_PREFIX } from "../constants"
import { restoreBunBeBunEnv, runProcess } from "../process"

restoreBunBeBunEnv()

const hostShell = process.env.SHELL || "/bin/bash"
const args = process.argv.slice(2)

function runHostShell(shellArgs: string[]): Promise<number> {
  return runProcess(hostShell, shellArgs)
}

let code = 0
try {
  if (args[0] !== "-c") {
    // Interactive invocations (the TUI terminal) stay on the host.
    code = await runHostShell(args)
  } else {
    const command = args[1] ?? ""
    if (command.startsWith(HOST_PREFIX)) {
      code = await runHostShell(["-c", command.slice(HOST_PREFIX.length)])
    } else if (process.env[DISABLE_ENV] === "1") {
      code = await runHostShell(["-c", command])
    } else {
      const cwd = process.cwd()
      const here = canonicalPath(cwd)
      const container = resolveContainer(here)

      if (!container) {
        code = await runHostShell(["-c", command])
      } else {
        const mapped = mapPath(here, container)
        const pwd = process.env.PWD
        const rawCwd = pwd && canonicalPath(pwd) === here ? pwd : cwd
        const rewritten = rewritePaths(command, [
          [rawCwd, mapped],
          [here, mapped],
        ])

        const envArgs: string[] = []
        for (const key of CONTEXT_ENV_KEYS) {
          if (process.env[key]) envArgs.push("-e", key)
        }

        code = await runProcess(container.engine, [
          "exec",
          "-i",
          ...envArgs,
          "-w",
          mapped,
          container.containerId,
          "bash",
          "-lc",
          rewritten,
        ])
      }
    }
  }
} catch (error) {
  process.stderr.write(`oc-shell: ${error instanceof Error ? error.message : String(error)}\n`)
  code = 127
}

process.exit(code)
