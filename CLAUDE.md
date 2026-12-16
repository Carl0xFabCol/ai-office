# AI Office V2

Aplicación local para diseñar y ejecutar entregas con agentes, revisar cambios de Git
y observar sesiones, pasos, tareas y consumo. Solo se mantiene V2.
Idioma del producto y de la documentación: español. Identificadores de código en inglés.

## Arquitectura

```
Claude Code ──hooks HTTP──▶ apps/server ──WebSocket──▶ apps/web
            ──OTLP http/json──▶   │
                                  └─ SQLite (solo resúmenes y números)
```

- `packages/shared` define los eventos, los contratos, la validación y las reglas de ejecución de los flujos.
- `apps/server/src/routes/factory.ts` coordina entregas, intentos y revisiones Git. Los adaptadores
  `factory.ts`, `codex.ts` y `telemetry.ts` ejecutan pasos y registran el consumo. La ruta `art.ts`
  gestiona las imágenes de progreso. La interfaz principal está en `apps/web/src/views/Factory.tsx`.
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
  - `src/agents.ts`: biblioteca de agentes (tabla `agent_profiles`: ejecutor y modelo, sin
    claves) y asignación rol → agente (`roles.agent_id`). Los pasos `role` de la Factoría se
    resuelven al agente asignado en `routes/factory.ts`.
  - `src/bus.ts` + `mcp/bus.mjs`: bus de colaboración. Cada paso de agente (Codex o ACP) recibe
    el servidor MCP de AI Office por stdio con un permiso propio; `POST /api/bus` atiende
    `list_roles`, `ask_role` (consulta de solo lectura al agente del rol, máximo 5 por paso),
    `handoff` (traspaso estructurado) y el tablero de tareas de la entrega (`*_task`).
  - `src/isolation.ts`: copias aisladas (árboles de trabajo de Git desde una instantánea sin
    commit) para los agentes que escriben en paralelo; sus cambios se aplican con `git apply`.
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
  - `src/views/` contiene las secciones del panel. `src/components/` reúne el mapa de agentes
    con React Flow, la actividad, el detalle y la salida. Los estilos se escriben en CSS.
- `apps/server/src/routes/settings.ts`: ajustes (`/api/settings`), hooks desde la interfaz
  (token; escribe `settings.json` con copia, helpers en `src/cli/settings-file.ts`), límites de
  presupuesto (`src/budget.ts`, en `preferences`; mensaje `budget` del canal en vivo, solo avisa)
  e importación del historial (`adapters/claude-code/import.ts`, ids deterministas `evt_imp_*`,
  fuente `claude-code-import`, salta sesiones con eventos de hooks).
- `apps/server/src/static.ts`: el servicio sirve `apps/web/dist` (o `AI_OFFICE_WEB_DIR`) en `/`.
- `apps/desktop`: Tauri 2. La ventana abre `http://127.0.0.1:<puerto>/` servido por el servicio;
  `src-tauri/src/service.rs` reutiliza un servicio de la misma versión en `/health` o arranca el
  empaquetado (`scripts/prepare-resources.mjs`: `pnpm deploy` plano + interfaz + `node.exe`) y lo
  cierra al salir. Bandeja, una sola instancia, notificaciones y arranque con el sistema
  (plugins; la capacidad `remote` da permisos solo a `127.0.0.1`/`localhost`). La interfaz habla
  con Tauri por `window.__TAURI__` en `apps/web/src/live/desktop.ts`. Sin Claude Code del SDK:
  `AI_OFFICE_CLAUDE_PATH=auto` usa el instalado. El CI de Linux no compila Tauri.

## Reglas del proyecto

- **Privacidad**. Nunca se guarda el texto completo de prompts ni resultados en el registro
  de eventos. Los adaptadores generan un `summary` corto por reglas fijas y descartan el original.
  Las definiciones de Factoría se guardan en `AI_OFFICE_HOME/deliveries`. Los resultados solo viven en
  memoria; las claves de API, en memoria y en el llavero del sistema (`src/secrets.ts`), nunca en SQLite. La conversación se lee del historial local al pedirla.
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
La vigilancia se limita a `src` y `packages/shared/src` con `--watch-path`: en Windows, vigilar
`node_modules` reinicia el servicio (y borra las claves en memoria) cuando un agente lee archivos.

## Documentación de V2

Consulta [la guía de Factoría](docs/factoria.md) para el funcionamiento actual y
[el plan de evolución](docs/plan-factoria.md) para las mejoras pendientes.
