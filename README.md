# portman

![status: beta](https://img.shields.io/badge/status-beta-orange) ![version](https://img.shields.io/badge/version-0.1.0--beta.0-blue) ![license: MIT](https://img.shields.io/badge/license-MIT-green)

> A safer cross-platform localhost port killer for developers.

## ⚠️ Beta notice

- **Portman is currently in beta.**
- It is intended for **local development workflows**.
- It has safety guardrails, but you should **review target processes before
  killing them**.
- **Do not run with `sudo` / Administrator** unless you fully understand the risks.

## Status

- **Current status:** `v0.1.0-beta.0`
- Tested with unit tests and CI across **Windows, macOS, and Linux** (Node 18/20/22).
- **Recommended usage:** local development only.

## The problem

Every developer eventually hits this:

```
Error: listen EADDRINUSE: address already in use :::3000
```

The usual fix is a chain of `lsof` / `netstat` / `ss`, eyeballing a PID, then
`kill`-ing it. **portman** collapses that into one tool: it lists active
listening ports with their process names, classifies how risky each one is to
kill, and lets you pick which to kill — with guardrails so you don't accidentally
take down your database.

## Installation (local)

```bash
git clone <this-repo> portman
cd portman
npm install
npm run build
```

Run the built CLI:

```bash
node dist/cli.js
```

Optionally link it globally so `portman` is on your PATH:

```bash
npm link
portman
```

During development you can run the TypeScript directly:

```bash
npm run dev -- list
```

## Usage

### Interactive mode

```bash
portman
```

Lists active ports, lets you select one (type to search), shows its details and
risk level, asks for confirmation, kills it, then offers to go back to the list
or exit.

### List mode

```bash
portman list      # or: portman ls
```

```txt
PORT   PID     PROCESS        PROTOCOL   STATUS   RISK
3000   18292   node           tcp        LISTEN   safe
5173   19120   vite           tcp        LISTEN   safe
5432   7781    postgres       tcp        LISTEN   protected
6379   9231    redis-server   tcp        LISTEN   protected
```

Rows are colored by risk: green (safe), yellow (caution), red (protected).

Filter to a single port:

```bash
portman list --port 3000
```

### JSON mode

```bash
portman list --json
```

```json
[
  {
    "port": 3000,
    "pid": 18292,
    "processName": "node",
    "protocol": "tcp",
    "status": "LISTEN",
    "riskLevel": "safe",
    "appType": "Next.js"
  }
]
```

### CSV mode

```bash
portman list --csv
```

```csv
port,pid,processName,protocol,status,riskLevel,appType
3000,18292,node,tcp,LISTEN,safe,Next.js
5432,7781,postgres,tcp,LISTEN,protected,
```

### Kill by port

```bash
portman kill 3000
```

Finds the process on port 3000, shows its details, and asks for confirmation.
Just before killing, portman **re-scans the port** and aborts if the PID has
changed (or the port is now free) — so a recycled port is never killed by
mistake.

```bash
portman kill 3000 --force          # skip prompt for non-protected processes
portman kill 3000 --dry-run        # show what would be killed, kill nothing
```

`--force` uses `SIGKILL` (Unix) / `taskkill /F` (Windows).

### Kill by PID

```bash
portman kill --pid 18292
portman kill --pid 18292 --dry-run
```

### Doctor

```bash
portman doctor
```

Reports the platform, Node/Portman version, and which OS dependencies are
present, with the available port-listing fallbacks. It never crashes if a
command is missing.

```txt
Platform:        linux
Node version:    v20.11.0
Portman version: 0.1.0

Dependencies:
  ✓ found    lsof       — list ports (preferred)
  ✓ found    ss         — list ports (fallback)
  ✗ missing  netstat    — list ports (fallback)
  ✓ found    kill       — kill processes

Available list methods: lsof → ss
```

## Cross-platform behavior

| OS      | List source (in order)                       | Kill                          |
| ------- | -------------------------------------------- | ----------------------------- |
| macOS   | `lsof -nP -iTCP -sTCP:LISTEN`                | `kill` / `kill -9`            |
| Linux   | `lsof` → `ss -ltnp` → `netstat -tulpn`       | `kill` / `kill -9`            |
| Windows | `netstat -ano -p tcp` + `tasklist` for names | `taskkill /PID` / `... /F /T` |

Each parser tolerates variable whitespace, skips lines it can't parse, and
de-duplicates repeated port/PID rows.

## Safety behavior

> ⚠️ **Read this first**
>
> - portman is meant for **local development** processes (dev servers, build
>   tools, local databases you started yourself).
> - **Do not run it with `sudo` / as Administrator** unless you fully understand
>   the risk — elevated privileges let you kill system-critical services.
> - **Protected processes are guarded** to prevent accidentally killing
>   important services (databases, Docker, OS components).
> - portman **never** kills critical PIDs — `0`, `1`, its own process, or its
>   parent shell — regardless of any flag.

### Risk levels

Every process is classified into one of three levels:

- **safe** — dev tooling: `node`, `npm`, `pnpm`, `yarn`, `bun`, `deno`, `vite`, `next`
- **caution** — runtimes/servers (and anything unrecognized): `python`, `java`, `php`, `ruby`, `nginx`, `apache`, `httpd`
- **protected** — databases & OS services: `postgres`, `mysql`, `mysqld`, `redis-server`, `docker`, `dockerd`, `com.docker`, `system`, `launchd`, `services`, `svchost`, `wininit`, `winlogon`, `lsass`

### Protected processes

When a target is protected:

```txt
Warning: Port 5432 is used by postgres. This may be a database or system service.
```

- Protected processes are **never** killed without an explicit confirmation.
- `--force` alone still prompts for protected processes.
- Only `--force --yes-i-know` together will kill a protected process without a prompt.

### Re-check before killing

Before the irreversible kill, portman re-scans the port and verifies the PID is
unchanged:

```txt
Port 3000 is no longer used by PID 18292. Current PID is 40512. Aborting for safety.
```

## Framework detection

When command data is available, portman labels the framework (`appType`):
Next.js, Vite, NestJS, FastAPI/Uvicorn, Django, Laravel, Spring Boot, Docker.
If no command data is available it falls back to the process name.

## Testing & CI

```bash
npm test          # run the Vitest suite
npm run build     # type-check + compile to dist/
```

Parsers are pure functions tested against real-world fixture output
(`tests/fixtures/`) for `lsof`, `ss`, Linux `netstat`, Windows `netstat`, and
`tasklist`. GitHub Actions runs `npm ci && npm run build && npm test` on
ubuntu / windows / macOS across Node 18, 20 and 22.

## Roadmap

- Better TUI (richer details panel, multi-select)
- Port groups
- Recently killed history
- Publish to npm
- Expand framework auto-detection

## Release checklist (maintainers)

```bash
npm run build              # type-check + compile to dist/
npm test                   # full Vitest suite
npm pack --dry-run         # preview the tarball contents
# inspect the file list — it should contain only dist/, README.md, LICENSE, package.json
npm publish --access public --tag beta   # publish the beta to npm
```

`prepublishOnly` automatically runs `npm run build && npm test` before publish,
so a broken build or failing test blocks the release.

## License

Released under the [MIT License](./LICENSE). © 2026 Aldy Samuel.
