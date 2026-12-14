# Fase 0 · Matriz de capacidades ACP

Comprobado el 14 de diciembre de 2026 en Windows 10 con Node 26.5.1. Cada agente se instaló
en una carpeta aislada y se sondeó con [`scripts/acp-probe.mjs`](../scripts/acp-probe.mjs),
que negocia `initialize` (versión 1 del protocolo) sin credenciales ni coste.

```powershell
node scripts/acp-probe.mjs node <ruta>\@google/gemini-cli/bundle/gemini.js --acp
```

Con `ACP_PROMPT="..."` la sonda abre una sesión y envía un turno. Solo informa de tipos de
evento, motivo de parada y consumo. Nunca imprime el texto de la respuesta.

## Resultado del handshake

| Capacidad                        | Gemini CLI 0.73.0 (`--acp` nativo)           | Claude · `claude-agent-acp` 0.117.1             | Codex · `codex-acp` 2.15.0       |
| -------------------------------- | -------------------------------------------- | ----------------------------------------------- | -------------------------------- |
| Arranque hasta `initialize`      | 4,6 s                                        | 3,1 s                                           | 3,3 s                            |
| Cargar sesión anterior           | Sí                                           | Sí                                              | Sí                               |
| Reanudar, bifurcar, listar       | No anunciado                                 | Sí                                              | Sí                               |
| Cerrar o borrar sesión           | Cerrar                                       | Cerrar y borrar                                 | Cerrar y borrar                  |
| Instrucciones de sistema propias | No anunciado                                 | Sí, sustitución completa                        | Sí                               |
| Directorios adicionales          | No anunciado                                 | Sí                                              | Sí                               |
| Entrada                          | Texto, imagen, audio, contexto embebido      | Texto, imagen, contexto embebido                | Texto, imagen, contexto embebido |
| Servidores MCP del cliente       | HTTP y SSE                                   | HTTP, SSE y ACP                                 | HTTP y ACP (sin SSE)             |
| Estado de cuenta y cuota         | No anunciado                                 | Sí                                              | Sí                               |
| Métodos de autenticación         | Google, clave de Gemini, Vertex AI, pasarela | Ninguno: usa el inicio de sesión de Claude Code | Clave de API o ChatGPT           |

## Consecuencias para la fase 1

- **Los tres agentes son viables con ACP en Windows.** El contrato `AgentSession` puede apoyarse
  en `session/new`, `session/prompt`, `session/update`, `session/request_permission` y
  `session/cancel`. Reanudar y bifurcar serán capacidades opcionales: Gemini no las anuncia.
- **MCP como bus.** Los tres aceptan servidores MCP por HTTP, así que el servidor MCP de AI Office
  de la fase 3 debe ofrecerse por HTTP en `127.0.0.1`, no solo por SSE (Codex no lo admite).
- **Claude con clave de API.** `claude-agent-acp` no ofrece métodos de autenticación y toma la
  sesión de Claude Code instalada. Para cumplir la decisión aprobada, el adaptador debe lanzarlo
  con `ANTHROPIC_API_KEY` en el entorno del proceso hijo y comprobar con el estado de cuenta que no
  usa la suscripción.
- **Gemini con clave.** Elegir `gemini-api-key` en `authenticate` y pasar la clave solo al proceso
  de Gemini. Nunca `oauth-personal`.
- **Codex.** Se puede seguir usando la cuenta de ChatGPT gestionada por el cliente oficial
  (`chat-gpt`) o una clave (`api-key`). El App Server nativo queda como respaldo.

## Turnos reales

| Agente | Cuenta                      | Resultado                                                                                                                                                                                                                                                                       |
| ------ | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex  | ChatGPT del cliente oficial | Correcto sin llamar a `authenticate`. Fin `end_turn`, 14 903 tokens (3 505 de entrada, 11 392 en caché, 6 de salida) informados en `usage_update`. Modos `read-only`, `workspace-write`, `agent` y `agent-full-access`. Modelos con esfuerzo, por ejemplo `gpt-6.3-astra[high]` |
| Claude | Clave de OpenRouter         | Pendiente. OpenRouter documenta `ANTHROPIC_BASE_URL=https://openrouter.ai/api`, la clave en `ANTHROPIC_AUTH_TOKEN` y `ANTHROPIC_API_KEY` vacía. Solo garantiza compatibilidad con Anthropic como proveedor                                                                      |
| Gemini | Clave de AI Studio          | Pendiente. Gemini CLI no admite OpenRouter oficialmente. La clave de Gemini ya se puede cargar en Ajustes → Conexiones                                                                                                                                                          |

## Claves cargadas (pasos de texto, 14 de diciembre)

| Clave      | Modelo                        | Resultado                                                                                             |
| ---------- | ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| OpenRouter | `anthropic/claude-haiku-5.5`  | Correcto                                                                                              |
| OpenRouter | `anthropic/claude-sonnet-5.5` | HTTP 402: sin `max_tokens`, OpenRouter reserva saldo para 128 000 tokens de salida. Ya se envía 4 096 |
| Gemini     | `gemini-3.5-flash-lite`       | Correcto                                                                                              |
| Gemini     | `gemini-4-neon`               | HTTP 429: cuota del nivel gratuito                                                                    |
| Gemini     | `gemini-4-hydrogen`           | HTTP 503 en tres intentos seguidos                                                                    |

Con el nivel gratuito de AI Studio, el rol de documentación debe empezar con un modelo Flash.
Los mensajes de error ahora explican los códigos 401, 402, 403, 404, 429 y 5xx.

## Pendiente de esta fase

Los turnos de Claude y Gemini se harán desde el servicio en la fase 1, con las claves cargadas en
Ajustes → Conexiones, que viven solo en su memoria. Anotar aquí:
eventos recibidos, consumo informado, cancelación a mitad de turno, peticiones de permiso y
reanudación tras cerrar el proceso.
