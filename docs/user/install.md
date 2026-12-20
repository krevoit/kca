# Install KCA

KCA runs coding agents on your computer (or server) and lets you control them from the desktop app, web app, or mobile app. Install KCA on the machine where your agents will run first. KCA is a fork of T3 Code; see [remote access](./remote-access.md#kca-vs-t3-code-what-is-shared) for what the two share.

## Requirements

You need at least one installed, authenticated coding agent (provider) before starting a thread. You can launch KCA first and set up providers from the [Welcome page](./welcome-page.md) or **Settings → Providers**.

Command-line use and SSH hosts need Node.js 22.16+ (22.x), 23.11+ (23.x), or 24.10 and later. The desktop app includes its server runtime.

## Command line

The `kca-code` npm package (bin: `kca`) is published with each release:

```bash
npm install -g kca-code
kca serve
```

Use `kca-code@nightly` for nightly builds or `kca-code@<version>` to pin a version. To try it once without installing, run `npx kca-code@latest`. After trying it with `npx`, `npx kca-code install` installs that version globally so `kca` works in any terminal.

The desktop app also puts `kca` on your `PATH` (a link in `~/.local/bin` on macOS and Linux) the first time it starts. Manage it in **Settings → About → kca command**. On Linux the app's own executable is `kca-desktop`, so `kca` always runs the CLI.

| Task                          | Command                                                                  |
| ----------------------------- | ------------------------------------------------------------------------ |
| Start server and open web app | `kca` (or `kca ./my-project`)                                            |
| Start server without browser  | `kca serve`                                                              |
| Set up remote access          | `kca up` ([Remote access](./remote-access.md))                           |
| Run in the background         | `kca service install` ([Background service](./background-service.md))    |
| Update                        | `kca update`                                                             |
| Reclaim database space        | `kca doctor` ([Details](./background-service.md#reclaim-database-space)) |
| Uninstall                     | `kca uninstall`                                                          |

If `kca` reports a server is already running, connect with `kca pair` or pass a separate `--base-dir`. Run `kca --help` for all commands.

Prefer Docker? One container runs the server with the web client bundled; see the [README](../../README.md).

### From source

```bash
git clone https://github.com/krevoit/kca && cd kca
curl -fsSL https://vite.plus | bash   # provides `vp`
vp i
vp run --filter @t3tools/web build
node apps/server/scripts/cli.ts build
sudo ln -sf "$PWD/apps/server/dist/bin.mjs" /usr/local/bin/kca
```

`kca update` and the background service do not apply to a server run this way; update it with `git pull` and a rebuild.

## Desktop app

Download a release from [GitHub Releases](https://github.com/krevoit/kca/releases):

| Platform              | Install                                                                     |
| --------------------- | --------------------------------------------------------------------------- |
| macOS (Apple Silicon) | `KCA-<version>-arm64.dmg`                                                   |
| Debian / Ubuntu       | `sudo apt install ./KCA-<version>-amd64.deb` (an AppImage is published too) |
| Windows (x64)         | Run `KCA-<version>-x64.exe`                                                 |

- macOS builds are signed and notarized, so in-place updates work. Intel Macs and Windows on Arm are not shipped.
- The Windows installer may be unsigned; if SmartScreen blocks it, choose **More info → Run anyway**.
- The `.deb` updates itself and asks for your password to install each update. If your desktop has no password prompt, download the new `.deb` and install it the same way.
- The AppImage runs directly once executable (`chmod +x ./KCA-*.AppImage && ./KCA-*.AppImage`). Extracted copies cannot update themselves; if you already extracted the app, point your shortcut to the original AppImage.

### The `kca` command

The desktop app bundles `kca` (manage it under **Settings → About → kca command**). Use **Add to PATH** if needed, then open a new terminal. If you already have `kca` from npm, it stays as it is.

- **Open a folder in the running desktop app**: Run `kca app` (or `kca app ../my-project`) from a terminal, or drag folders from your file manager onto the desktop sidebar.

### Windows Subsystem for Linux

Select a WSL distro in **Settings → Sharing & access** to run agents and projects inside WSL (install provider CLIs inside that distro). KCA manages its own server runtime inside WSL automatically. With **WSL only** on, the `kca` command installs inside that distro, where it uses the same server and data as the app.

## Mobile app

No KCA mobile build is published. The upstream T3 Code app from the [App Store](https://apps.apple.com/us/app/t3-code-remote-claude-more/id6787819824) or [Google Play](https://play.google.com/store/apps/details?id=com.t3tools.t3code) works as a client and connects to a KCA server on another machine via [remote access](./remote-access.md).

- Store builds work with both Stable and Nightly servers.
- If the mobile app crashes on launch, open **Settings → Diagnostics** on the next launch to copy recent startup crash reports.

## Providers

Open **Settings → Providers** (web or desktop), select the environment, and enable the providers you use. Installation and sign-in always happen on the **environment's machine**.

| Provider         | Install and authenticate                                                                                                                | Guide                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **Codex**        | **Set up** on the Welcome page installs [Codex CLI](https://developers.openai.com/codex/cli) and signs in, or run `codex login`.        | [Codex](./providers-codex.md)             |
| **Claude**       | **Set up** on the Welcome page installs [Claude Code](https://claude.com/product/claude-code) and signs in, or run `claude auth login`. | [Claude](./providers-claude.md)           |
| **Grok Build**   | Enable Grok Build and sign in in Settings, or set `CURSOR_API_KEY`.                                                                     | [Grok Build](./providers-grok.md)         |
| **Antigravity**  | **Set up** on the Welcome page installs Google's CLI (or the managed runtime) and signs in with Google.                                 | [Antigravity](./providers-antigravity.md) |
| **OpenCode**     | Install [OpenCode](https://opencode.ai) and run `opencode auth login`.                                                                  | [OpenCode](./providers-opencode.md)       |
| **Kiro**         | Install [Kiro CLI](https://kiro.dev/docs/cli/) and run `kiro-cli login`.                                                                | [Kiro](./providers-kiro.md)               |
| **Pi**           | Install [Pi](./providers-pi.md) (Node.js 22.19+) and run `pi` → `/login`.                                                               | [Pi](./providers-pi.md)                   |
| **Muse Code**    | Install [Muse Code](https://dev.meta.ai/docs/muse-code) and run `muse login`.                                                           | [Muse Code](./providers-muse.md)          |
| **fx**           | Install [fx](https://fx.sh) and run `fx login`.                                                                                         | [fx](./providers-fx.md)                   |
| **ACP Registry** | Add GitHub Copilot and other agents in **Settings → Providers → Add provider → Show more**.                                             | [ACP](./providers-acp.md)                 |

- **Binary path**: If a CLI isn't on the server's `PATH` (common with version managers), set **Binary path** in the provider's settings.
- **Updates**: Click **Update now** on outdated provider cards (supports Homebrew, mise `latest`, npm/pnpm/Yarn/Bun/Volta/Vite+, or the CLI's own updater; update Nix, Chocolatey, or pinned mise installs manually).
- **Multiple instances**: Add extra provider instances for separate accounts, API keys, or custom endpoints (mark secret env vars as sensitive).

### Provider check timeouts

If a working CLI times out during KCA's readiness check, increase its probe deadline (in milliseconds) in the server's environment (or systemd override / `service.env`) and restart:

```bash
T3CODE_CODEX_PROBE_TIMEOUT_MS=60000 T3CODE_CLAUDE_PROBE_TIMEOUT_MS=60000 kca serve
```

| Provider     | Environment variable                   |
| ------------ | -------------------------------------- |
| Codex        | `T3CODE_CODEX_PROBE_TIMEOUT_MS`        |
| Claude       | `T3CODE_CLAUDE_PROBE_TIMEOUT_MS`       |
| Grok Build   | `T3CODE_CURSOR_PROBE_TIMEOUT_MS`       |
| Antigravity  | `T3CODE_ANTIGRAVITY_PROBE_TIMEOUT_MS`  |
| Kiro         | `T3CODE_KIRO_PROBE_TIMEOUT_MS`         |
| fx           | `T3CODE_FX_PROBE_TIMEOUT_MS`           |
| Pi           | `T3CODE_PI_PROBE_TIMEOUT_MS`           |
| Muse Code    | `T3CODE_MUSE_PROBE_TIMEOUT_MS`         |
| OpenCode     | `T3CODE_OPENCODE_PROBE_TIMEOUT_MS`     |
| ACP Registry | `T3CODE_ACP_REGISTRY_PROBE_TIMEOUT_MS` |

## Next steps

- [User guide index](./README.md): overview of how KCA works.
- [Working with threads](./thread-sidebar.md): start tasks and organize parallel work.
- [Permission modes](./permission-modes.md): control when agents ask before acting.
- [Remote access](./remote-access.md): connect from another device.
- [Updating KCA](./updating.md): keep apps, servers, and providers up to date.
