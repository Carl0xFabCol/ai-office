# AI Office V2

[Español](README.es.md)

A desktop app to manage software deliveries, set up agent workflows and watch Claude Code
sessions. **Factoría** (Factory) brings together the designer, the execution and the review of
changes. Accounts and keys are managed in **Ajustes → Conexiones** (Settings → Connections).
The interface and the detailed documentation are in Spanish.

The only maintained version is **V2 (0.2.0)**. To start without external accounts, open
**Factoría → Desde cero** (Factory → From scratch). See the [user guide](docs/factoria.md) and the
[roadmap](docs/plan-factoria.md).

## Opening the Windows distribution

If you have the distribution folder, open `dist/AI Office V2/AI Office V2.exe`. To take it to
another computer, extract the whole ZIP and keep the `node`, `server` and `web` folders next to
the executable. You can also use `AI Office V2 - Instalador.exe`. Personal data stays in the user
folder. The distribution files are excluded from Git.

## Development requirements

- Node.js 22 or later
- pnpm 10 (`corepack enable`)

## Usage

```bash
pnpm install
pnpm dev        # service at http://127.0.0.1:4100 and interface at http://127.0.0.1:5173
```

| Command              | What it does                                      |
| -------------------- | ------------------------------------------------- |
| `pnpm dev`           | Starts the service and interface with live reload |
| `pnpm test`          | Tests with Vitest                                 |
| `pnpm lint`          | ESLint                                            |
| `pnpm typecheck`     | Type checking in every package                    |
| `pnpm format`        | Formats with Prettier                             |
| `pnpm build`         | Builds the service and interface                  |
| `pnpm desktop:dev`   | Opens the desktop app in development mode         |
| `pnpm desktop:build` | Generates the Windows installer (NSIS)            |

## Desktop app (Windows)

The app (Tauri 2) shows the same panel in its own window. It reuses the service on port 4100 if it
answers with the same version. If the port is free, it starts the bundled service and closes it on
exit. If another version is using the port, quit that one from the tray before opening V2. Closing
the window leaves the app in the system tray, still receiving events; to quit completely, use
**Salir** (Quit) on the tray icon. Only one instance can be open.

To build it you need, besides Node and pnpm: Rust (`rustup`, MSVC toolchain), the Visual Studio
Build Tools with C++, and WebView2 (included in Windows 10/11).

```bash
pnpm desktop:build
```

The installer is saved to
`apps/desktop/src-tauri/target/release/bundle/nsis/AI Office_0.2.0_x64-setup.exe`. It installs for
your user, without administrator rights. It includes the built service, the interface and a copy of
the Node.js it was built with (so that `better-sqlite3` always matches). It does not include Claude
Code: to launch sessions from the panel it uses the one you have installed
(`~/.local/bin/claude.exe` or the one in `PATH`).

In the app's **Ajustes** (Settings) you can install or remove the Claude Code hooks, set budget
limits, import the history and turn on start with Windows. The service log is
`~/.ai-office/desktop-service.log`.

## Connecting Claude Code

```bash
pnpm dev                                          # keep the service running
pnpm hooks:install                                # adds hooks and telemetry to ~/.claude/settings.json
```

The installer backs up `settings.json`, does not touch your own hooks or variables, and does not
redirect log telemetry that already points somewhere else (use `--force` to do so). Try it first
with `pnpm hooks:install --dry-run`. To undo it: `pnpm hooks:uninstall`.

Restart your Claude Code sessions after installing and open http://127.0.0.1:5173. To see the
interface without Claude Code, open http://127.0.0.1:5173/?demo, which replays a sample session.

You can also install or remove the hooks from **Ajustes** (with the same backup).

Data is stored in `~/.ai-office/` (token, SQLite database, definitions and images). If the service
is off, Claude Code keeps working as usual.

### Budget and history

- **Budget:** in Ajustes you set a daily limit and a per-session limit in USD. Going over them
  shows an amber notice and, in the desktop app, a system notification (once per limit). It only
  warns: it never stops the agents.
- **Importing the history:** in Ajustes, _Importar sesiones pasadas_ (Import past sessions) reads
  the transcripts in `~/.claude/projects/**/*.jsonl` and adds those sessions to Sesiones (Sessions)
  and Consumo (Usage). It only stores summaries made with fixed rules, and numbers (tokens; cost
  only if Claude Code recorded it, otherwise 0). You can repeat it without creating duplicates, and
  it skips the sessions that already arrived through the hooks.

### Local API

| Route                           | What it returns                                            |
| ------------------------------- | ---------------------------------------------------------- |
| `GET /health`                   | Status and version of the service                          |
| `GET /api/factory?view=summary` | Summaries, and optional detail with `&run=ID` (with token) |
| `GET /api/sessions`             | Sessions with accumulated tokens and cost                  |
| `GET /api/sessions/:id/agents`  | Agents and subagents of a session                          |
| `GET /api/events`               | Latest events (`?session=` and `?limit=`)                  |
| `GET /api/snapshot`             | Initial state of the interface                             |
| `GET /api/live` (WebSocket)     | Initial state, then each new event                         |
| `GET /api/settings`             | Port, folders, hooks and budget                            |
| `PUT /api/settings/budget`      | Changes the budget limits                                  |
| `POST /api/settings/hooks`      | Installs or removes the hooks (with token)                 |
| `POST /api/history/import`      | Imports the history (with token)                           |

## Structure

```
apps/server      Local service (Fastify): receives events, stores them and sends them to the interface
apps/web         Interface (React + Vite)
apps/desktop     Desktop app (Tauri 2): window, tray and companion service
packages/shared  Events, contracts, workflow validation and execution rules
```

## License

[MIT](LICENSE)
