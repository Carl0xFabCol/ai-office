# AI Office

Panel en tiempo real para observar agentes de IA (en el MVP, sesiones de Claude Code): rol de cada
chat, agentes y subagentes, pasos, tareas, fase del pipeline y consumo de tokens y coste.
Idioma del producto y de la documentación: español. Identificadores de código en inglés.

## Arquitectura

```
Claude Code ──hooks HTTP──▶ apps/server ──WebSocket──▶ apps/web
            ──OTLP http/json──▶   │
                                  └─ SQLite (solo resúmenes y números)
```

- `packages/shared`: formato de evento común (`AgentEvent`, esquema zod) y generador de eventos de
  ejemplo. Es la única dependencia compartida: servicio e interfaz solo conocen este formato.
- `apps/server`: Fastify. Escucha solo en `127.0.0.1` (puerto `AI_OFFICE_PORT`, 4100 por defecto).
  Cada fuente entra por un adaptador que traduce al formato común.
  - `src/adapters/claude-code/`: hooks (`hooks.ts`), OpenTelemetry (`otlp.ts`) y reglas de
    resumen (`summarize.ts`). Único código que conoce los nombres y campos de Claude Code.
  - `src/roles.ts`, `src/pipeline.ts` y `src/routes/office.ts`: roles (agentes con nombre que se
    escriben en `.claude/agents/<id>.md` del proyecto con `adapters/claude-code/agent-files.ts`) y
    fases del pipeline con condiciones de salida evaluadas a partir de eventos (reglas en
    `packages/shared/src/pipeline.ts`, compartidas con el modo `?demo`). En `SessionStart` el hook
    responde con el rol y la fase actual como `additionalContext`.
  - `src/adapters/claude-code/history.ts` + `src/routes/history.ts`: proyectos, sesiones pasadas y
    conversaciones leídos del historial de Claude Code (`~/.claude/projects/*/<sesión>.jsonl` y
    `~/.claude/sessions/*.json` para las abiertas). Solo lectura; el texto se lee al pedirlo y
    nunca se guarda en SQLite. La carpeta raíz de proyectos se guarda en la tabla `preferences`.
  - `src/adapters/claude-code/control.ts` + `src/routes/control.ts`: lanzar, reanudar, bifurcar,
    interrumpir y detener sesiones con el Claude Agent SDK (usa el Claude Code instalado y la
    cuenta del usuario) y reenviar sus peticiones de permiso al panel (`canUseTool`). Rutas
    `/api/control/*` con el token local; el panel lo pide en `GET /api/control/token`. El estado
    viaja por `/api/live` (`control`) y cada cambio de conversación avisa con `conversation`.
  - `src/store.ts` + `src/db/schema.ts`: SQLite con Drizzle. Tras cambiar el esquema,
    `pnpm --filter @ai-office/server db:generate` y commitear la migración de `drizzle/`.
  - `src/cli/`: instalador de hooks y telemetría en `~/.claude/settings.json` (`pnpm hooks:install` / `pnpm hooks:uninstall`).
  - Seguridad: `POST /hooks` y `/v1/*` exigen el token de `~/.ai-office/token`; todas las rutas
    rechazan cabeceras `Host` que no sean localhost (DNS rebinding).
- `apps/server/src/app.ts`: `GET /api/live` (WebSocket) envía un `snapshot` al conectar y después
  cada lote de eventos guardado. Además del `Host`, se rechaza cualquier `Origin` que no sea local
  (`LOCAL_ORIGIN`: localhost, 127.0.0.1, [::1] y los orígenes de Tauri `tauri.localhost`).
- `apps/web`: React + Vite. En desarrollo hace proxy de `/api` (con WebSocket) y `/health`.
  - `src/live/`: estado puro (`state.ts`, construido con eventos del formato común), conexión con
    reconexión (`useLive.ts`) y modo demostración (`?demo`, sin servicio).
  - `src/views/` (Proyectos, Orquestación, Sesiones, Consumo, Ajustes) y `src/components/` (mapa de agentes
    con React Flow, actividad, detalle, salida). Estilos en `src/app.css`, sin Tailwind.
- `apps/server/src/routes/settings.ts`: ajustes (`/api/settings`), hooks desde la interfaz
  (token; escribe `settings.json` con copia, helpers en `src/cli/settings-file.ts`), límites de
  presupuesto (`src/budget.ts`, en `preferences`; mensaje `budget` del canal en vivo, solo avisa)
  e importación del historial (`adapters/claude-code/import.ts`, ids deterministas `evt_imp_*`,
  fuente `claude-code-import`, salta sesiones con eventos de hooks).
- `apps/server/src/static.ts`: el servicio sirve `apps/web/dist` (o `AI_OFFICE_WEB_DIR`) en `/`.
- `apps/desktop`: Tauri 2. La ventana abre `http://127.0.0.1:<puerto>/` servido por el servicio;
  `src-tauri/src/service.rs` reutiliza un servicio que ya responda en `/health` o arranca el
  empaquetado (`scripts/prepare-resources.mjs`: `pnpm deploy` plano + interfaz + `node.exe`) y lo
  cierra al salir. Bandeja, una sola instancia, notificaciones y arranque con el sistema
  (plugins; la capacidad `remote` da permisos solo a `127.0.0.1`/`localhost`). La interfaz habla
  con Tauri por `window.__TAURI__` en `apps/web/src/live/desktop.ts`. Sin Claude Code del SDK:
  `AI_OFFICE_CLAUDE_PATH=auto` usa el instalado. El CI de Linux no compila Tauri.

## Reglas del proyecto

- **Privacidad:** nunca se guarda el texto completo de prompts ni resultados. Los adaptadores
  generan un `summary` corto por reglas fijas (sin IA) y descartan el original antes de guardar.
  La vista de conversación lee el historial de Claude Code del disco al pedirla, sin copiarlo.
- **Sin dependencias directas de Claude Code** fuera de su adaptador.
- **Los hooks nunca bloquean a Claude Code:** responder rápido y configurarlos con
  `onFailure: "continue"`. Las aprobaciones de fase solo avisan. Solo las sesiones lanzadas
  desde el panel esperan tu permiso en él (Permitir o Denegar).
- **Temas:** claro y oscuro, grises neutros. El color se reserva para datos que deben llamar la
  atención (verde trabajando o cumplido, ámbar aprobación pendiente, rojo error o eliminar).
  Variables en `apps/web/src/theme.css`.
- Toda tabla nueva lleva `workspace_id`, aunque de momento solo haya un espacio de trabajo.

## Comandos

`pnpm dev`, `pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm format`, `pnpm build`,
`pnpm desktop:dev`, `pnpm desktop:build` (instalador NSIS en
`apps/desktop/src-tauri/target/release/bundle/nsis/`).
Antes de cada commit deben pasar `format:check`, `lint`, `typecheck` y `test` (los ejecuta el CI).
El servidor se arranca en desarrollo con `node --watch --import tsx`, no con `tsx watch`: en
Windows, `tsx watch` lee la entrada de la terminal y, junto a vite en `pnpm dev`, deja el proceso
del servidor bloqueado antes de escuchar (la web da `ECONNREFUSED 127.0.0.1:4100`).

## Hoja de ruta del MVP

0. Base del repositorio (monorepo, CI, formato de evento, eventos de ejemplo).
1. Recepción de eventos: receptor de hooks, receptor OTLP, adaptador de Claude Code, SQLite con
   Drizzle, comando que instala hooks y variables de OpenTelemetry en `~/.claude/settings.json`.
2. Interfaz en vivo: WebSocket, mapa de agentes (React Flow), actividad, sesiones, consumo.
3. Roles y pipeline: roles como agentes en `.claude/agents/`, rol inyectado en `SessionStart`,
   fases con condiciones de salida, avisos de aprobación, vista de tareas.
   3.5. Panel central: explorar proyectos, sesiones pasadas y conversaciones; lanzar sesiones y
   escribir en ellas con el Claude Agent SDK; permisos de herramientas desde el panel (hecho).
4. App de escritorio con Tauri, ajustes, alertas de presupuesto, importación de historial (hecho).

Fuera del MVP: modo Ejecutar con claves API de terceros (lanzar Claude Code con la cuenta del
usuario sí entra, en la fase 3.5), resúmenes con IA, aprobaciones
que bloquean herramientas, versión pública.
