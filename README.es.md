# AI Office V2

[English](README.md)

Aplicación de escritorio para dirigir entregas de software, configurar flujos de agentes
y observar sesiones de Claude Code. **Factoría** reúne el diseñador, la ejecución y la
revisión de cambios. Las cuentas y las claves se gestionan en **Ajustes → Conexiones**.

La única versión mantenida es **V2 (0.2.0)**. Para empezar sin cuentas externas, abre
**Factoría → Desde cero**. Consulta la [guía de uso](docs/factoria.md) y el
[plan de evolución](docs/plan-factoria.md).

## Abrir la distribución de Windows

Si tienes la carpeta de distribución, abre `dist/AI Office V2/AI Office V2.exe`. Para llevarla
a otro equipo, extrae el ZIP completo y conserva las carpetas `node`, `server` y `web` junto
al ejecutable. También puedes usar `AI Office V2 - Instalador.exe`. Los datos personales
permanecen en la carpeta de usuario. Los archivos de distribución se excluyen de Git.

## Requisitos de desarrollo

- Node.js 22 o superior
- pnpm 10 (`corepack enable`)

## Uso

```bash
pnpm install
pnpm dev        # servicio en http://127.0.0.1:4100 e interfaz en http://127.0.0.1:5173
```

| Comando              | Qué hace                                        |
| -------------------- | ----------------------------------------------- |
| `pnpm dev`           | Arranca servicio e interfaz con recarga en vivo |
| `pnpm test`          | Tests con Vitest                                |
| `pnpm lint`          | ESLint                                          |
| `pnpm typecheck`     | Comprobación de tipos en todos los paquetes     |
| `pnpm format`        | Formatea con Prettier                           |
| `pnpm build`         | Compila servicio e interfaz                     |
| `pnpm desktop:dev`   | Abre la app de escritorio en modo desarrollo    |
| `pnpm desktop:build` | Genera el instalador de Windows (NSIS)          |

## App de escritorio (Windows)

La app (Tauri 2) muestra el mismo panel en su propia ventana. Reutiliza el servicio del puerto
4100 si responde con la misma versión. Si el puerto está libre, arranca el servicio incluido
y lo cierra al salir. Si el puerto está ocupado por otra versión, sal de ella desde la bandeja
antes de abrir V2. Cerrar la ventana la deja en la bandeja del sistema
recibiendo eventos; para salir del todo, usa **Salir** en el icono de la bandeja. Solo se abre
una instancia.

Para compilarla hacen falta, además de Node y pnpm: Rust (`rustup`, toolchain MSVC), las Build
Tools de Visual Studio con C++ y WebView2 (viene con Windows 10/11).

```bash
pnpm desktop:build
```

El instalador queda en
`apps/desktop/src-tauri/target/release/bundle/nsis/AI Office_0.2.0_x64-setup.exe`. Se instala
para tu usuario, sin permisos de administrador. Lleva el servicio compilado, la interfaz y una
copia del Node.js con el que se compiló (para que `better-sqlite3` siempre cuadre). No incluye
Claude Code: para lanzar sesiones desde el panel usa el que tienes instalado
(`~/.local/bin/claude.exe` o el del `PATH`).

En **Ajustes** de la app puedes instalar o quitar los hooks de Claude Code, fijar límites de
presupuesto, importar el historial y activar el arranque con Windows. El registro del servicio
queda en `~/.ai-office/desktop-service.log`.

## Conectar Claude Code

```bash
pnpm dev                                          # deja el servicio en marcha
pnpm hooks:install                                # añade hooks y telemetría a ~/.claude/settings.json
```

El instalador hace una copia de seguridad de `settings.json`, no toca tus hooks ni tus variables, y
no redirige una telemetría de logs que ya apunte a otro sitio (usa `--force` para hacerlo). Prueba
antes con `pnpm hooks:install --dry-run`. Para deshacerlo: `pnpm hooks:uninstall`.

Reinicia tus sesiones de Claude Code después de instalar y abre http://127.0.0.1:5173. Para ver
la interfaz sin Claude Code, abre http://127.0.0.1:5173/?demo, que reproduce una sesión de ejemplo.

También puedes instalar o quitar los hooks desde **Ajustes** (con copia de seguridad igual).

Los datos se guardan en `~/.ai-office/` (token, base SQLite, definiciones e imágenes). Si el servicio
está apagado, Claude Code sigue funcionando con normalidad.

### Presupuesto e historial

- **Presupuesto:** en Ajustes fijas un límite diario y otro por sesión en USD. Al superarlos
  aparece un aviso ámbar y, en la app de escritorio, una notificación del sistema (una vez por
  límite). Solo avisa: nunca detiene a los agentes.
- **Importar historial:** en Ajustes, _Importar sesiones pasadas_ lee los transcripts de
  `~/.claude/projects/**/*.jsonl` y añade esas sesiones a Sesiones y Consumo. Solo guarda
  resúmenes por reglas fijas y números (tokens; coste solo si Claude Code lo registró, si no 0).
  Se puede repetir sin duplicar y salta las sesiones que ya llegaron por los hooks.

### API local

| Ruta                            | Qué devuelve                                           |
| ------------------------------- | ------------------------------------------------------ |
| `GET /health`                   | Estado y versión del servicio                          |
| `GET /api/factory?view=summary` | Resúmenes y detalle opcional con `&run=ID` (con token) |
| `GET /api/sessions`             | Sesiones con tokens y coste acumulados                 |
| `GET /api/sessions/:id/agents`  | Agentes y subagentes de una sesión                     |
| `GET /api/events`               | Últimos eventos (`?session=` y `?limit=`)              |
| `GET /api/snapshot`             | Estado inicial de la interfaz                          |
| `GET /api/live` (WebSocket)     | Estado inicial y después cada evento nuevo             |
| `GET /api/settings`             | Puerto, carpetas, hooks y presupuesto                  |
| `PUT /api/settings/budget`      | Cambia los límites de presupuesto                      |
| `POST /api/settings/hooks`      | Instala o quita los hooks (con token)                  |
| `POST /api/history/import`      | Importa el historial (con token)                       |

## Estructura

```
apps/server      Servicio local (Fastify): recibe eventos, los guarda y los envía a la interfaz
apps/web         Interfaz (React + Vite)
apps/desktop     App de escritorio (Tauri 2): ventana, bandeja y servicio acompañante
packages/shared  Eventos, contratos, validación de flujos y reglas de ejecución
```

## Licencia

[MIT](LICENSE)
