# AI Office

Panel en tiempo real para trabajar con agentes de IA: qué hace cada agente, qué rol tiene cada chat,
en qué fase está el proyecto y cuánto consume cada uno. El MVP observa sesiones de Claude Code.

> Estado: fase 2 (interfaz en vivo). Ver la hoja de ruta en `CLAUDE.md`.

## Requisitos

- Node.js 22 o superior
- pnpm 10 (`corepack enable`)

## Uso

```bash
pnpm install
pnpm dev        # servicio en http://127.0.0.1:4100 e interfaz en http://127.0.0.1:5173
```

| Comando          | Qué hace                                        |
| ---------------- | ----------------------------------------------- |
| `pnpm dev`       | Arranca servicio e interfaz con recarga en vivo |
| `pnpm test`      | Tests con Vitest                                |
| `pnpm lint`      | ESLint                                          |
| `pnpm typecheck` | Comprobación de tipos en todos los paquetes     |
| `pnpm format`    | Formatea con Prettier                           |
| `pnpm build`     | Compila servicio e interfaz                     |

## Conectar Claude Code

```bash
pnpm dev                                          # deja el servicio en marcha
pnpm --filter @ai-office/server setup install     # añade hooks y telemetría a ~/.claude/settings.json
```

El instalador hace una copia de seguridad de `settings.json`, no toca tus hooks ni tus variables, y
no redirige una telemetría de logs que ya apunte a otro sitio (usa `--force` para hacerlo). Prueba
antes con `--dry-run`. Para deshacerlo: `pnpm --filter @ai-office/server setup uninstall`.

Reinicia tus sesiones de Claude Code después de instalar y abre http://127.0.0.1:5173. Para ver
la interfaz sin Claude Code, abre http://127.0.0.1:5173/?demo, que reproduce una sesión de ejemplo.

Los datos se guardan en `~/.ai-office/` (token de acceso y base de datos SQLite). Si el servicio
está apagado, Claude Code sigue funcionando con normalidad.

### API local

| Ruta                           | Qué devuelve                               |
| ------------------------------ | ------------------------------------------ |
| `GET /api/sessions`            | Sesiones con tokens y coste acumulados     |
| `GET /api/sessions/:id/agents` | Agentes y subagentes de una sesión         |
| `GET /api/events`              | Últimos eventos (`?session=` y `?limit=`)  |
| `GET /api/snapshot`            | Estado inicial de la interfaz              |
| `GET /api/live` (WebSocket)    | Estado inicial y después cada evento nuevo |

## Estructura

```
apps/server      Servicio local (Fastify): recibe eventos, los guarda y los envía a la interfaz
apps/web         Interfaz (React + Vite)
packages/shared  Formato de evento común y generador de eventos de ejemplo
```
