import { Plugin } from "@opencode/plugin"
import { chmodSync, existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const wrapper = join(here, "..", "bin", "oc-shell")

export default Plugin.define({
  id: "devcontainer-shell",
  async setup(ctx) {
    if (!existsSync(wrapper)) {
      console.error(`[devcontainer-shell] wrapper not found: ${wrapper}`)
      return
    }

    try {
      chmodSync(wrapper, 0o755)
    } catch (error) {
      console.error(`[devcontainer-shell] could not chmod ${wrapper}:`, error)
    }

    // Leave event.command untouched: permissions and the UI keep showing the
    // command the model asked for. Only the executable is swapped.
    await ctx.shell.hook("create.before", (event) => {
      event.shell = wrapper
    })
  },
})
