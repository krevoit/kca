# KCA

KCA is a control surface for the coding agents on your machines — drive your
Claude Code, Codex, Cursor, Grok Build, OpenCode, and Google Antigravity
subscriptions from a web UI, a desktop app, and a mobile app. If a provider is
set up on a machine, KCA can control it there, locally or remotely.

KCA is a fork of [T3 Code](https://github.com/pingdotgg/t3code), which remains
MIT-licensed © T3 Tools Inc (see [LICENSE](./LICENSE)). This fork keeps the
upstream T3 Connect relay, so remote access, pairing, and mobile push keep
working with no self-hosting required.

What the fork changes:

- **Usage tab counts everything.** Every configured Codex home (all
  `CODEX_HOME` instances, including `archived_sessions`) is scanned, and usage
  is merged across all connected environments — including runs made outside KCA.
  Free-tier models (`*-free`) are priced at their paid API rates instead of
  showing $0.00.
- **Familiar defaults, no Legacy section.** The grouped sidebar and the composer
  context meter are on by default under **Settings → General** as **Sidebar**
  and **Context window indicator** (not hidden behind Legacy features).
  **Stream token by token** also lives there (off by default — buffered output
  stays faster and easier to follow). Only Plan mode remains under Legacy.
  Mobile mirrors this: **Grouped thread list** is in General, Plan Mode stays
  in Legacy. The context meter reports % and token counts for OpenCode models
  too, same as Codex/Claude: usage is the latest step's window footprint (not
  an ever-growing sum), clamped at 100%, with the cumulative total shown
  separately. Quota errors ("Free usage exceeded, subscribe to Go") fail the
  turn immediately instead of retrying with a spinner.
- **Chat tabs with provider logos, reorderable.** Open chats sit in a slimmer
  tab strip showing the same provider icons as the sidebar, a running
  indicator, and model details in the tooltip. Drag tabs to reorder (desktop
  inherits the web tab bar); keyboard: arrows switch, Ctrl/Cmd + arrows move
  the focused tab. On mobile, threads reorder with the existing drag handles.
- **Sticky thread notes, every surface.** Each thread has a private note —
  collapsed to a chip by default, visible only to you, never sent to the
  agent. On web/desktop the chip sits in the bottom-left gutter beside the
  composer and the expanded card grows vertically instead of covering chat;
  on mobile the same collapsed chip sits above the feed and expands in place,
  slim enough to stay clear of the composer.
- **Two-pane sidebar.** A narrow projects rail (logo tiles, collapsible)
  sits beside the threads list on web/desktop: pick a project to see just
  its threads, flat and uncapped, or All for the grouped tree. **Thread
  density** under **Settings → General** switches comfortable and compact
  thread rows.
- **Binaries from this repo.** Linux AppImage + `.deb`, Apple Silicon DMG and
  Windows x64 installer are built by this repo's Release workflow, and the desktop app auto-updates
  from `krevoit/kca` releases. Server self-update and remote-install messages
  reference the `kca-code` npm package (not upstream `t3`).

## 0. Providers first

KCA drives your existing provider CLIs. Install and log in to at least one
_where the KCA server will run_:

- Codex: install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`
- Claude: install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`
- Cursor: install [Cursor CLI](https://cursor.com/cli) and run `agent login`
- Grok Build: install [Grok Build CLI](https://x.ai/cli) and run `grok login`
- OpenCode: install [OpenCode](https://opencode.ai) and run `opencode auth login`
- Antigravity: enable it in Settings, then use **Install Antigravity** and **Sign in with Google**. No CLI is required.

Kiro, Pi, Muse Code, fx, and any ACP agent work too; see
[provider setup](./docs/user/install.md#providers) for each one.

## 1. WebUI (Docker — any host, including headless Linux)

The container runs the KCA server with the web client bundled. No Node.js or
checkout needed on the host.

```bash
docker run -d --name kca --restart unless-stopped \
  -p 8080:8080 \
  -v kca-data:/data \
  ghcr.io/krevoit/kca:latest
```

Then open `http://<host>:8080`.

- State (sessions, settings, pairing tokens) lives in the `kca-data` volume
  via `T3CODE_HOME=/data`. Back it up; delete it for a factory reset.
- Update: `docker pull ghcr.io/krevoit/kca:latest && docker rm -f kca`, then
  re-run the same `docker run` command.
- With docker compose:

  ```yaml
  services:
    kca:
      image: ghcr.io/krevoit/kca:latest
      restart: unless-stopped
      ports:
        - "8080:8080"
      volumes:
        - kca-data:/data
  volumes:
    kca-data:
  ```

- Mint a pairing link from inside a running container:

  ```bash
  docker exec -it kca node dist/bin.mjs pair
  ```

Provider CLIs must be installed _where the server runs_. For a Docker host
without them, either `docker exec` in and install/log in your CLIs, or run KCA
natively on the machine that has them (§2) and use the container purely as an
always-on WebUI attached to that environment via pairing (§2.3).

Tagged releases also publish versioned images
(`ghcr.io/krevoit/kca:v0.0.40`); `latest` tracks the newest stable release and
`edge` tracks `main`.

## 2. Linux (headless Debian server)

### 2.1 Run it

Pick one:

**A. npx + systemd service (recommended).** Requires Node.js 22.16+ or 24+.
One command installs KCA as a background service that survives logout and
starts at boot:

```bash
npx kca-code@latest service install
```

Manage it with `npx kca-code@latest service status`, update with
`npx kca-code@latest service update` (or from the app via
**Settings → Connections**). Prefer a global install?
`npm install -g kca-code` gives you a plain `kca` command instead.

**B. Docker (recommended for headless).** Same as §1. The container exposes
the full WebUI on port 8080; put it behind Caddy/Nginx with TLS if you expose
it beyond your LAN/Tailnet.

**C. From source.** Requires Node.js 24+ and the `vp` toolchain:

#### Debian, Ubuntu (`.deb`)

Download the `.deb` from [GitHub Releases](https://github.com/krevoit/kca/releases), then:

```bash
sudo apt install ./KCA-*.deb
```

#### Arch Linux (AUR)

Stable:

```bash
yay -S t3code-bin
```

Nightly:

```bash
yay -S t3code-nightly-bin
```

The AUR packaging is maintained in this repository under [`packaging/aur`](./packaging/aur).

#### Nix (nixpkgs)

```bash
nix profile add github:NixOS/nixpkgs/nixos-unstable#t3code
```

The package is maintained in [nixpkgs](https://github.com/NixOS/nixpkgs/tree/nixos-unstable/pkgs/by-name/t3/t3code)
and includes the desktop app (`t3code-desktop`) and the `t3` command.
See [Nix installation](./docs/user/install.md#nix-nixpkgs) for NixOS configuration and updates.

## Some notes

We are very very early in this project. Expect bugs.

We are (mostly) not accepting contributions yet. Small fixes may be considered. Big features will not be.

## Documentation

Full docs live in [docs/](./docs). There's no docs site yet.

- [FAQ](./docs/user/faq.md)
- [Install and first run](./docs/user/install.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Keyboard shortcuts](./docs/user/keybindings.md)
- [Project settings](./docs/user/project-settings.md)
- [Appearance preferences](./docs/user/appearance.md)
- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Connect Claude Code, Codex, ChatGPT and other agents over MCP](./docs/user/outside-agents.md)
- [Keeping app and server in sync](./docs/user/updating.md)
- [Source control integrations](./docs/user/source-control.md)
- Multiple accounts: [Codex](./docs/user/providers-codex.md) · [Claude](./docs/user/providers-claude.md)
- [Run T3 Code as a background service](./docs/user/background-service.md)

Building from source? Start at [docs/internals/overview.md](./docs/internals/overview.md).

## If you REALLY want to contribute still.... read this first

### Install `vp`

T3 Code uses Vite+ so you'll need to install the global `vp` command-line tool.

#### macOS / Linux

```bash
curl -fsSL https://vite.plus | bash
```

#### Windows

```bash
irm https://vite.plus/ps1 | iex
```

Checkout their getting started guide for more information: https://viteplus.dev/guide/

### Install dependencies

```bash
curl -fsSL https://vite.plus | bash   # provides `vp`
git clone https://github.com/krevoit/kca && cd kca
vp i
vp run --filter @t3tools/web build
node apps/server/scripts/cli.ts build
```

Then run it under systemd (`/etc/systemd/system/kca.service`):

```ini
[Unit]
Description=KCA server
After=network-online.target
Wants=network-online.target

[Service]
User=kca
Environment=T3CODE_HOME=/var/lib/kca
Environment=T3CODE_HOST=127.0.0.1
Environment=T3CODE_PORT=8080
Environment=T3CODE_NO_BROWSER=true
ExecStart=/usr/bin/node /opt/kca/apps/server/dist/bin.mjs serve
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload && sudo systemctl enable --now kca
```

**D. Debian desktop (GUI).** Grab the `.deb` from the
[releases page](https://github.com/krevoit/kca/releases) (an AppImage is
published too):

```bash
sudo apt install ./KCA-<version>-amd64.deb
```

### 2.2 Pair it with T3 Connect (remote access without open ports)

KCA keeps upstream's T3 Connect relay, so this works out of the box — no
server-side setup on your side.

On the headless machine, with the server installed (B) or its checkout handy:

```bash
# Log the server environment in via the relay (headless-friendly).
kca connect login --headless
# Check link + tunnel status any time.
kca connect status
```

For a direct (no-relay) link instead — same LAN, Tailscale, or SSH-forwarded
port — mint a one-time pairing URL and open it on the other device:

```bash
kca serve --host 0.0.0.0 --port 8080
kca pair
```

Over Tailscale, serve through it so the phone/browser gets HTTPS:

```bash
kca serve --tailscale-serve
kca pair --tailscale
```

Full matrix (LAN, Tailscale, SSH, hosted web): [`docs/user/remote-access.md`](./docs/user/remote-access.md).

### 2.3 Attach more machines

Each machine runs its own KCA server (§2.1) holding its providers and
filesystem. They all show up as environments in the WebUI/desktop/mobile
clients, and the Usage tab merges spend across every connected one. Offline
machines simply contribute nothing until they reconnect.

## 3. macOS (Apple Silicon)

1. Download `KCA-<version>-arm64.dmg` from the
   [releases page](https://github.com/krevoit/kca/releases).
2. Open it, drag the app into Applications (it must live in /Applications —
   running it from the disk image breaks updates).
3. Builds are signed and notarized, so Gatekeeper opens them directly and
   in-app updates install in place. Moving from an older unsigned build may
   show one keychain approval prompt; allow it to keep your saved sessions.

   ```bash
   xattr -cr "/Applications/KCA (Alpha).app"
   ```

   (Only needed if macOS still flags the app on first launch.)

4. If an in-app update ever reports an install error, use its
   **Download manually** button to grab the DMG from the release page and
   replace the app yourself.

Intel Macs are not shipped (no CI runners for them); the Linux AppImage/`.deb`,
the Windows installer and the Docker image cover the rest.

## 4. Windows (x64)

Download `KCA-<version>-x64.exe` from the
[releases page](https://github.com/krevoit/kca/releases) and run it. The
installer is unsigned unless the release had Azure Trusted Signing secrets, so
SmartScreen may ask you to confirm (**More info → Run anyway**). Windows on Arm
is not shipped.

## Docs & development

- Full user docs: [`docs/`](./docs) — start with
  [install & first run](./docs/user/install.md),
  [remote access](./docs/user/remote-access.md), and
  [running as a background service](./docs/user/background-service.md).
- Releases (desktop, Docker) are cut from tags: `git tag v0.0.40 && git push origin v0.0.40`.
  The Release workflow builds macOS arm64 DMG, Linux AppImage/`.deb` and a
  Windows x64 NSIS installer on standard GitHub runners; npm/Vercel/AUR/finalize steps are opt-in via
  `KCA_PUBLISH_NPM` / `KCA_DEPLOY_WEB` / `KCA_PUBLISH_AUR` / `KCA_FINALIZE` repo variables.
- The npm package is `kca-code` (bin: `kca`), published with each release:
  run it without installing via `npx kca-code`, or `npm install -g kca-code`
  for a global install.
  Background-service install, remote self-update, and desktop SSH to fresh
  hosts all pull this package.
- macOS builds sign with a Developer ID certificate and notarize when the
  `CSC_LINK` / `CSC_KEY_PASSWORD` / `APPLE_API_KEY*` secrets exist (passkey
  entitlements additionally need `MACOS_PROVISIONING_PROFILE` + `APPLE_TEAM_ID`).
  Signed builds install updates in place; unsigned ones fall back to manual
  download.
- Building from source: install `vp` (`curl -fsSL https://vite.plus | bash`),
  then `vp i`. Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a PR.

## License

MIT, © T3 Tools Inc — see [LICENSE](./LICENSE). Fork maintained at
[github.com/krevoit/kca](https://github.com/krevoit/kca).

KCA is an unofficial fork and is not affiliated with or endorsed by T3 Tools,
Inc. The MIT license covers the source code only, not the T3 Code name or
branding; see [TRADEMARK.md](./TRADEMARK.md).
