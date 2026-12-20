# CLI reference (`kca`)

The `kca` command runs and manages KCA servers, background services, remote access, threads, workflows, and diagnostics. Run `kca --help` or `kca <command> --help` for full flags.

See [Install KCA](./install.md#command-line) for installation (`npm i -g kca-code`, or `npx kca-code@latest` to try it once).

## Running and connecting

| Command                    | Description                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `kca [path]` / `kca start` | Start a foreground server and open the web app (optionally in a project directory).                                              |
| `kca serve`                | Start the server without opening a browser (`--lan`, `--tailscale-serve`, `--host`, `--port`, `--base-dir`).                     |
| `kca app [path]`           | Open a directory as a project/thread in the running desktop app.                                                                 |
| `kca up`                   | Interactive setup for remote access (T3 Connect and/or LAN) plus background service (`--connect`, `--lan`, `--no-lan`, `--yes`). |
| `kca connect`              | Manage T3 Connect (`kca connect`, `--for <email>`, `request`, `status`, `login`, `logout`, `link`, `unlink`).                    |
| `kca status`               | Show how other devices can reach this host (`--json`).                                                                           |
| `kca pair`                 | Generate a one-time pairing URL / QR code (`--tailscale`, `--scope <scope>`).                                                    |

## Background service and updates

| Command                | Description                                                                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kca service`          | Manage the background service (`install`, `status`, `restart`, `uninstall`, `protect [--undo]`). See [Background service](./background-service.md). |
| `kca update [version]` | Update a global npm install of `kca`, then the service if one is installed (`--channel nightly`, `--allow-downgrade`).                              |
| `kca install`          | Install the running version globally with npm, so `kca` runs from any terminal (for example after `npx kca-code`).                                  |
| `kca uninstall`        | Remove the launcher, background service, and downloaded versions (keeps `~/.t3/userdata` and `service.env`).                                        |

## Threads, projects, and workflows

| Command        | Description                                                                                                                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kca thread`   | Script threads on the host (`start`, `send`, `show`, `configure`, `list`; supports `--wait`, `--json`, `--worktree`, `--provider`, `--model`, `--option`). See [Host scripts](./outside-agents.md#host-scripts-kca-thread). |
| `kca project`  | Manage projects on the host (e.g. `kca project add <path> --track <folder>`).                                                                                                                                               |
| `kca workflow` | Start and steer durable workflows (`start`, `list`, `show`, `resume`, `cancel`, `questions`, `signal`, `withdraw`, `hooks`, `store`). See [Workflows](./workflows.md).                                                      |

## Environments, auth, themes, and policy

| Command           | Description                                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kca environment` | Name this environment on every device (`kca environment name "Big Box"`, `--reset`), or link peer environments (`link <addr> --pairing-code <code> --access <mode>`, `--from <file>`). |
| `kca auth`        | Manage pairing codes, sessions, and T3 Connect device approvals (`pairing create`, `session list/revoke/issue`, `connect-device list/approve/revoke`).                                 |
| `kca theme`       | Manage server-published themes (`set <id>`, `clear`, `show`). See [Appearance](./appearance.md#environment-themes).                                                                    |
| `kca policy`      | Validate, inspect, and generate MDM/GPO templates for [managed policies](./managed-policy.md) (`check`, `show`, `settings`, `templates`).                                              |

## Diagnostics and maintenance

| Command             | Description                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------- |
| `kca doctor`        | Inspect database size and reclaim disk space (`--dry-run`, `--fix`); names a settings file it cannot read. |
| `kca browser setup` | One-time Linux host setup (AppArmor sandbox profile, libraries, fonts) for the headless preview browser.   |
| `kca browser open`  | Open a URL in the thread's built-in browser or the default browser; Linux terminals use it as `BROWSER`.   |
| `kca trace summary` | Summarize local server trace latency and errors (`--since 30m`, `--limit 50`).                             |
| `kca triage`        | Launch Claude Code, Codex, or Antigravity in your terminal with the T3 triage playbook.                    |
| `kca feedback`      | Send or inspect agent feedback reports (`list [--json]`, `--kind`, `--subject`, `--expected`, `--actual`). |
