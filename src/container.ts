import { realpathSync } from "node:fs"
import { candidateEngines, capture } from "./engine"

const LABEL_FORMAT = '{{index .Config.Labels "devcontainer.local_folder"}}'
const MOUNTS_FORMAT =
  '{{range .Mounts}}{{if eq .Type "bind"}}{{.Source}}{{"\\t"}}{{.Destination}}{{"\\n"}}{{end}}{{end}}'

export interface ResolvedContainer {
  engine: string
  containerId: string
  hostSource: string
  containerDestination: string
}

export type PathReplacement = readonly [from: string, to: string]

export function canonicalPath(value: string): string {
  try {
    return realpathSync(value)
  } catch {
    return value
  }
}

export function isWithin(value: string, base: string): boolean {
  if (value === base) return true
  const prefix = base.endsWith("/") ? base : base + "/"
  return value.startsWith(prefix)
}

export function mapPath(value: string, container: ResolvedContainer): string {
  if (!isWithin(value, container.hostSource)) return value
  return container.containerDestination + value.slice(container.hostSource.length)
}

export function rewritePaths(
  value: string,
  replacements: readonly PathReplacement[],
): string {
  let result = value
  for (const [from, to] of replacements) {
    if (!from || from === to) continue
    result = result.replaceAll(from, to)
  }
  return result
}

export function resolveContainer(
  directory: string,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedContainer | undefined {
  const here = canonicalPath(directory)
  let best: ResolvedContainer | undefined
  let bestLabelLength = -1

  for (const engine of candidateEngines(env)) {
    const ids = capture(engine, ["ps", "-q", "--filter", "label=devcontainer.local_folder"])
    if (!ids) continue

    for (const containerId of ids.split(/\s+/).filter(Boolean)) {
      const rawLabel = capture(engine, ["inspect", containerId, "--format", LABEL_FORMAT])?.trim()
      if (!rawLabel) continue

      const label = canonicalPath(rawLabel)
      if (!isWithin(here, label)) continue

      const rawMounts = capture(engine, ["inspect", containerId, "--format", MOUNTS_FORMAT])
      if (!rawMounts) continue

      let mountSource = ""
      let mountDestination = ""
      for (const line of rawMounts.split("\n")) {
        if (!line) continue
        const separator = line.indexOf("\t")
        if (separator < 0) continue

        const rawSource = line.slice(0, separator)
        const destination = line.slice(separator + 1)
        if (!rawSource) continue

        const source = canonicalPath(rawSource)
        if (!isWithin(here, source)) continue
        if (source.length > mountSource.length) {
          mountSource = source
          mountDestination = destination
        }
      }
      if (!mountSource) continue

      if (label.length > bestLabelLength) {
        bestLabelLength = label.length
        best = {
          engine,
          containerId,
          hostSource: mountSource,
          containerDestination: mountDestination,
        }
      }
    }
  }

  return best
}
