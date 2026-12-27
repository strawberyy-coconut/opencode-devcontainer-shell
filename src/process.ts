import { spawn } from "node:child_process"
import { constants as osConstants } from "node:os"

const FORWARDED_SIGNALS: NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]

export interface RunOptions {
  env?: NodeJS.ProcessEnv
}

export async function runProcess(
  command: string,
  args: string[],
  options: RunOptions = {},
): Promise<number> {
  return await new Promise<number>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: options.env ?? process.env,
    })

    const handlers = new Map<NodeJS.Signals, () => void>()
    for (const signal of FORWARDED_SIGNALS) {
      const handler = () => {
        if (child.exitCode !== null || child.signalCode !== null) return
        try {
          child.kill(signal)
        } catch {}
      }
      try {
        process.on(signal, handler)
        handlers.set(signal, handler)
      } catch {}
    }

    const cleanup = () => {
      for (const [signal, handler] of handlers) process.off(signal, handler)
    }

    child.on("error", (error) => {
      cleanup()
      reject(error)
    })

    child.on("exit", (code, signal) => {
      cleanup()
      if (signal) {
        const signalNumber = (osConstants.signals as Record<string, number>)[signal] ?? 0
        resolve(128 + signalNumber)
      } else {
        resolve(code ?? 1)
      }
    })
  })
}
