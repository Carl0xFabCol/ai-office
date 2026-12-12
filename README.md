# AI Office

Panel en tiempo real para trabajar con agentes de IA: qué hace cada agente, qué rol tiene cada chat,
en qué fase está el proyecto y cuánto consume cada uno. El MVP observa sesiones de Claude Code.

> Estado: fase 0 (base del repositorio). Ver la hoja de ruta en `CLAUDE.md`.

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

## Estructura

```
apps/server      Servicio local (Fastify): recibe eventos, los guarda y los envía a la interfaz
apps/web         Interfaz (React + Vite)
packages/shared  Formato de evento común y generador de eventos de ejemplo
```
