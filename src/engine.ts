import { spawnSync } from "node:child_process"
import { accessSync, constants, statSync } from "node:fs"
import { delimiter, join } from "node:path"
import { ENGINE_ENV } from "./constants"

// Docker is the default; Podman is tried as a fallback.
const DEFAULT_ENGINES = ["docker", "podman"] as const

export function isExecutable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function findExecutable(
  name: string,
  pathEnv: string = process.env.PATH ?? "",
): string | undefined {
  if (name.includes("/")) return isExecutable(name) ? name : undefined

  for (const directory of pathEnv.split(delimiter)) {
    if (!directory) continue
    const candidate = join(directory, name)
    if (isExecutable(candidate)) return candidate
  }
  return undefined
}

export function candidateEngines(env: NodeJS.ProcessEnv = process.env): string[] {
  const forced = env[ENGINE_ENV]?.trim()
  if (forced) {
    const engine = findExecutable(forced)
    return engine ? [engine] : []
  }

  return DEFAULT_ENGINES.flatMap((name) => {
    const engine = findExecutable(name)
    return engine ? [engine] : []
  })
}

export function capture(command: string, args: string[]): string | undefined {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  })

  if (result.error || result.status !== 0 || typeof result.stdout !== "string") {
    return undefined
  }
  return result.stdout
}
