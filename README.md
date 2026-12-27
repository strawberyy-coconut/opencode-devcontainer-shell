# opencode-devcontainer-shell

An [OpenCode](https://opencode.ai) plugin that runs the `shell` tool and local
stdio MCP servers inside the devcontainer that owns the current project, while
OpenCode and the editor keep running on the host.

This is for the workflow where you use the OpenCode CLI (or a host-side editor)
for the agent, but want `cargo`, `npm`, `pytest`, and friends to use the
devcontainer's toolchain instead of the host's. It also fixes local MCP servers
whose command (or the toolchain it drives) only exists inside the container.

## Requirements

- Linux
- Docker (default) or Podman
- A running devcontainer with the standard
  `devcontainer.local_folder` label (Zed, VS Code, and the Dev Containers CLI
  set this)

## Install

### Published

```sh
opencode plugin add opencode-devcontainer-shell --global
```

### Local checkout

```jsonc title="~/.config/opencode/opencode.jsonc"
{
  "plugins": ["/home/you/Projects/tools/opencode-devcontainer-shell"]
}
```

OpenCode loads the plugin on startup and installs missing package dependencies
in the background.

## How it works

1. The plugin registers a `shell` hook:

   ```ts
   ctx.shell.hook("create.before", (event) => {
     event.shell = "<bundled oc-shell>"
   })
   ```

   It deliberately leaves `event.command` alone, so permission prompts and the
   UI still show the command the model actually asked for.

2. For each command, the bundled `bin/oc-shell` (a tiny bootstrap that runs
   `src/wrappers/oc-shell.ts` with OpenCode's embedded Bun runtime):

   - finds the running devcontainer whose `devcontainer.local_folder` is the
     deepest ancestor of the current directory, trying Docker first and Podman
     as a fallback;
   - maps the host path to the container path using the container's bind mounts;
   - rewrites the project mount prefix in the command;
   - runs `<engine> exec -i -w <mapped> <container> bash -lc <command>`.

3. OpenCode spawns local MCP servers itself, so the shell hook never sees them.
   The plugin also registers an MCP transform that wraps each local (stdio)
   server's command:

   ```jsonc
   // configured
   { "type": "local", "command": ["npx", "@playwright/mcp@latest"] }
   // what OpenCode runs
   { "type": "local", "command": ["<bundled oc-mcp>", "npx", "@playwright/mcp@latest"] }
   ```

   `bin/oc-mcp` runs `src/wrappers/oc-mcp.ts` with OpenCode's embedded Bun
   runtime. It resolves the container from the server's working directory, maps
   the working directory, arguments, and configured environment values, then
   runs `<engine> exec -i -w <mapped> <container> <command> ...`. stdio stays
   connected, so the MCP transport works normally.

4. The plugin also bundles routing instructions and appends them to every
   agent's instructions, so the model knows to prefer relative paths, avoid
   nesting container-exec commands, and use `HOST: ` when host tooling is
   genuinely needed.

5. If no devcontainer matches, both wrappers run the original command on the
   host as before.

## Escape hatches

- Prefix a shell command with `HOST:` to force host execution.
- Prefix a local MCP server's command with `HOST:` to leave that server on the
  host. Either form works:

  ```jsonc
  { "type": "local", "command": ["HOST:", "npx", "-y", "example-mcp-server"] }
  { "type": "local", "command": ["HOST:npx", "-y", "example-mcp-server"] }
  ```

- Add `"OPENCODE_DC_HOST": "1"` to a local MCP server's `environment` to leave
  that one server on the host (still supported as an alias).
- Set `OPENCODE_DC_DISABLE=1` to bypass routing.
- Set `OPENCODE_DC_ENGINE=podman` (or `docker`) to restrict lookup to one engine
  instead of trying Docker first and Podman as a fallback.

## Limitations

- Only the `shell` tool and local stdio MCP servers are routed. `read`, `edit`,
  `grep`, `glob`, LSP, and formatters still use the host. With a bind-mounted
  workspace this is fine for files; use relative paths so both sides agree.
- Remote (HTTP) MCP servers are not rerouted. A remote server listening only on
  the container's loopback interface is not reachable from the host unless its
  port is published, or you expose it another way.
- MCP commands are executed directly, not through a login shell. Put the
  command on the container's `PATH` (or use its absolute container path).
- Host paths are rewritten only within the project's bind mount. Relative paths
  are always safest.
- Worktrees outside the `devcontainer.local_folder` path fall back to the host.
- Environment forwarding is limited to `OPENCODE_SESSION_ID`, `AGENT`,
  `OPENCODE`, and `AI_AGENT`, plus keys a local MCP server declares in its
  `environment`. The container's own environment (compose, image) is used for
  everything else.
- The TUI terminal is not routed; it keeps using the host shell.

## Development

```sh
npm install
npm run typecheck
```

The TypeScript wrappers under `src/wrappers/` are executed directly by
OpenCode's embedded Bun runtime, so no build step is needed. The small
`bin/oc-shell` and `bin/oc-mcp` shims bootstrap that runtime; when invoked
outside OpenCode they fall back to `opencode` or `bun` on `PATH`.

Then add the checkout path to `plugins` as shown above.

## License

MIT
