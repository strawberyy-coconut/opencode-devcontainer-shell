# Shell routing

When a running devcontainer owns the project, the `shell` tool runs inside it. Otherwise
the shell runs on the host. In both cases, `read`, `glob`, `grep`, `edit`, and `write`
run on the host against the same files.

- Prefer **relative paths** and the `workdir` parameter. Do not hardcode host absolute
  paths such as `/var/home/...`; a container may see the project at a different path
  (for example `/workspaces/<repo>`).
- When routed into a container, do not assume host tools are installed; use the
  container's toolchain.
- If a command prints a container path, treat it as informative and keep using relative
  paths for follow-up file tools.
- Do not wrap commands in `podman exec` or `devcontainer exec`; the shell is already routed.
- If a command genuinely needs host tooling, prefix it with `HOST: `.
