# AI Office V2 · Plan de producto e implementación

## Consolidación de la versión 0.2.0

| Objetivo                           | Cambio aplicado                                                                                                                     | Cómo comprobarlo                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Mantener una sola versión          | El servicio y el escritorio identifican la versión 0.2.0. El arranque comprueba la compatibilidad antes de reutilizar un servicio.  | Comparar `/health` con las propiedades del ejecutable.                               |
| Reducir la carga                   | El listado pide resúmenes. El editor y los mapas se cargan al abrirlos. Las consultas periódicas se suspenden al ocultar la página. | Abrir la lista y comprobar que la respuesta de `?view=summary` omite los resultados. |
| Retomar el trabajo                 | El borrador se mantiene en memoria al cambiar de sección. Se pueden reponer resultados correctos y fallidos tras reiniciar.         | Cambiar a Ajustes y regresar. Probar un flujo con una rama de fallo.                 |
| Localizar entregas y ver su avance | Hay filtros combinables y el progreso excluye los pasos omitidos.                                                                   | Buscar sin tildes y completar una entrega con una rama condicional.                  |

La [guía de uso](factoria.md) describe las funciones disponibles. La propuesta original que sigue recoge también mejoras futuras, como el aislamiento por agente y los subflujos.

## Propuesta de evolución

La prueba de éxito será poder abrir AI Office, describir una aplicación, decidir cómo construirla y terminar con una versión que se puede ejecutar, probar y revisar. El usuario podrá intervenir en cualquier paso y entender qué queda pendiente al volver al día siguiente.

## 1. La unidad de trabajo es una entrega

Un proyecto agrupa repositorios, decisiones, normas, tareas y entregas. Una entrega concreta un objetivo verificable, por ejemplo «Permitir que el cliente exporte sus facturas». Tiene criterios de aceptación, responsable, revisión base de Git y un flujo elegido. Puede requerir varias ejecuciones. Las sesiones pertenecen a los pasos de esas ejecuciones y pueden continuar entre intentos compatibles.

El diseño inicial partía de tres decisiones del producto.

| Punto de partida                                                                           | Evolución                                                                                                                                       |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Proyectos y conversaciones se descubren desde el historial de Claude Code.                 | Crear proyecto vacío, abrir carpeta o clonar un repositorio aunque nunca haya tenido sesiones. Vincular el historial existente bajo demanda.    |
| La vista Tareas refleja eventos de herramientas. El pipeline interpreta actividad y avisa. | Crear y priorizar tareas propias, asignar dependencias y lanzar trabajo. Una prueba fallida impide integrar aunque el agente declare éxito.     |
| El mapa explica la actividad y el control dirige sesiones de Claude.                       | Diseñar un flujo reutilizable y ver cada ejecución sobre el mismo grafo. Conservar actividad, consumo y conversación como detalle de cada paso. |

## 2. Recorrido de referencia

1. Pulso **Nueva aplicación**, elijo carpeta y describo una app de facturas. Puedo partir de una plantilla, de un flujo vacío o de una única sesión. AI Office propone alcance, preguntas y pruebas de aceptación. Edito lo propuesto antes de crear tareas.
2. Selecciono **Construir con revisión cruzada**. Asigno Claude al diseño, Codex a la implementación y un revisor independiente. Veo qué datos recibirá cada uno, los permisos, el origen de la facturación y el límite de intentos.
3. Apruebo el plan. El motor prepara una rama de trabajo y entrega al implementador la especificación aprobada. Puedo abrir la sesión, responder una pregunta, cambiar el siguiente agente o pausar.
4. AI Office ejecuta los comandos de comprobación definidos para el proyecto. El revisor examina el cambio y las pruebas sobre la misma revisión. Si detecta un fallo, devuelve al implementador un caso reproducible.
5. Abro **Revisión**, inicio la vista previa local y compruebo la exportación. Veo criterios, diferencias y resultados juntos. Puedo pedir cambios, conservar la rama o integrar tras confirmar. Publicar o desplegar requiere una acción separada.

### Flujo de ejemplo que debe poder editarse

```mermaid
flowchart TD
  A[Objetivo y criterios] --> B[Claude · especificación]
  B --> C{Aprobación humana}
  C -->|Revisar| B
  C -->|Aceptar| D[Codex · implementación]
  D --> E[Pruebas del proyecto]
  D --> F[Revisión independiente de solo lectura]
  E --> G{Ambas comprobaciones terminadas}
  F --> G
  G -->|Conformes| H[Vista previa y decisión humana]
  G -->|Fallo corregible| I{Quedan intentos}
  I -->|Sí| D
  I -->|No| J[Solicitar intervención]
  H -->|Integrar| K[Entrega aceptada]
  H -->|Pedir cambios| D
```

Para esta plantilla propongo dos rondas automáticas de corrección. Un error de infraestructura o una sesión caducada pausa el paso. Cada cambio de código invalida las comprobaciones anteriores. La revisión humana permite cancelar en todo momento.

## 3. Interfaz de escritorio

**Inicio** responde a «¿qué necesita mi decisión?». Primero aparecen permisos, preguntas, conflictos y entregas listas para revisar. Después, trabajo activo y proyectos recientes. Siempre están disponibles **Nueva aplicación** y **Abrir proyecto**. Si no hay conexiones, se puede diseñar y simular un flujo.

**Dentro del proyecto** conservar el selector y el lenguaje visual actual. Agrupar la navegación por intención y mantener una acción principal por vista.

| Vista     | Zona central                                                                    | Acción principal               |
| --------- | ------------------------------------------------------------------------------- | ------------------------------ |
| Trabajo   | Objetivos, tablero o lista, dependencias, bloqueos y criterios                  | Crear entrega                  |
| Flujos    | Lienzo de React Flow, biblioteca de pasos e inspector lateral                   | Validar y simular              |
| Ejecución | Grafo activo, paso seleccionado, conversación y resultados en panel desplegable | Resolver la siguiente decisión |
| Revisión  | Diferencias por archivo, pruebas, vista previa y criterios pendientes           | Aprobar o pedir cambios        |
| Historial | Ejecuciones, sesiones externas, costes y decisiones filtrables                  | Reabrir una ejecución          |

Dejar **Agentes**, **Conexiones** y **Ajustes** como biblioteca global con ajustes por proyecto. Mostrar siempre proyecto, rama, estado y proveedor activo. Distinguir edición de plantilla y ejecución mediante títulos y acciones. En ventanas estrechas, convertir el inspector en panel superpuesto. Ofrecer vista de lista equivalente al grafo, navegación por teclado y estados con texto e icono. Al reconectar, recuperar selección, ejecución y decisiones pendientes.

## 4. Qué significa configurar un flujo

- **Agente**. Nombre, rol, instrucciones versionadas, conexión, modelo, herramientas, directorios, red, permisos y límites. El mismo rol se puede usar con distintos proveedores. La conexión declara las capacidades reales.
- **Pasos**. Agente, intervención humana, comando local, condición, ejecución paralela, unión, espera, iteración sobre tareas y subflujo. Cada paso declara entradas obligatorias, salida esperada, plazo, política de error y si abre o continúa una sesión.
- **Enlaces**. Elegir qué campos o archivos pasan al siguiente paso. Condiciones sobre resultados tipados, códigos de salida o decisiones. Uniones de todos, del primero válido o de un mínimo configurable. Definir qué hacer con las ramas restantes.
- **Control**. Ejecución manual, paso a paso o automática dentro de permisos. Límites de tiempo, concurrencia, iteraciones y gasto por ejecución. Los permisos efectivos son la intersección de las políticas de equipo, proyecto, ejecución y agente.
- **Reutilización**. Plantillas iniciales de sesión individual, diseño e implementación, revisión cruzada y equipos en paralelo. Duplicar, comparar versiones, importar y exportar JSON sin secretos. Editor visual y JSON comparten el mismo esquema. Para ampliar el catálogo, registrar nuevos tipos con entradas, salidas y permisos declarados.

Antes de ejecutar, detectar entradas sin origen, nodos inaccesibles, ciclos sin salida o sin límite, credenciales ausentes y capacidades incompatibles. La simulación recorre rutas con datos de ejemplo sin invocar proveedores ni ejecutar comandos. Una ejecución fija su versión. Editar el futuro de una ejecución pausada crea una revisión explícita y muestra qué resultados se invalidarán.

## 5. Conexiones y colaboración entre sesiones

| Conexión                            | Experiencia propuesta                                                                                                                                                                                                    | Validación necesaria                                                                                                                                              |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex                               | Usar Codex App Server local y su inicio de sesión gestionado con ChatGPT. Crear, reanudar, bifurcar e interrumpir hilos, mostrar solicitudes de aprobación.                                                              | Probar negociación de versión, autenticación, recuperación del hilo y cierre con el cliente instalado en Windows.                                                 |
| Claude Code con cuenta personal     | Facilitar la apertura del cliente oficial sin modificar. El usuario inicia sesión allí. Asociar la sesión mediante los hooks e historial existentes. Ofrecer entrega asistida de contexto cuando haga falta interacción. | Verificar qué operaciones admite el cliente y qué modalidad de uso corresponde antes de habilitar automatización con suscripción.                                 |
| Claude por API                      | Adaptar el control existente del Agent SDK a credenciales autorizadas explícitas.                                                                                                                                        | Revisar la selección de credenciales del SDK actual y evitar que herede otra cuenta por accidente.                                                                |
| OpenAI, Anthropic y otros por clave | Perfiles separados por proveedor, servicio, modelo y proyecto. Probar conexión, cambiar clave y desconectar. Añadir después un perfil de endpoint compatible configurable.                                               | Comprobar capacidades por perfil. Un modelo que solo genera texto puede planificar o revisar. Editar archivos exige herramientas habilitadas y un ejecutor local. |

El [App Server de Codex](https://developers.openai.com/codex/app-server/) documenta autenticación, hilos y turnos. Las [condiciones de Claude Code](https://code.claude.com/docs/en/legal-and-compliance) distinguen el cliente oficial del acceso de terceros. La [guía del Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) limita el uso del inicio de sesión de Claude.ai en productos de terceros salvo autorización. No ofrecer un formulario propio para capturar credenciales de suscripción. Nunca pasar de una suscripción a una API de pago automáticamente.

### Cómo se transfiere el trabajo

Cada sesión conserva su identidad de proveedor y cuenta. Para continuar en otra, AI Office prepara un paquete que se puede inspeccionar y editar. Incluye objetivo, criterios, decisiones, referencias a archivos permitidos, revisión Git, pruebas y preguntas abiertas. El receptor devuelve un resultado estructurado con evidencias. Una respuesta de texto libre que no cumple el contrato queda pendiente de revisión.

Ejemplo de vuelta a Claude tras la implementación de Codex:

```json
{
  "task": "FAC-12",
  "from": "implementacion",
  "to": "revision",
  "revision": "b73d18a",
  "acceptance": ["CSV en UTF-8", "Excluir facturas de otros clientes"],
  "files": ["src/export.ts", "tests/export.test.ts"],
  "checks": [{ "name": "export", "exitCode": 0 }],
  "question": "¿Qué ocurre con los importes que usan coma decimal?"
}
```

El paquete se construye en memoria a partir de referencias autorizadas. Antes de cruzar proveedores, mostrar destinatario y contenido, excluir secretos y pedir autorización según la política del proyecto. Conservar solo metadatos de la transferencia. Si el destino carece de acceso al repositorio, ofrecer adjuntar un fragmento seleccionado o detener el paso. Poder enviar una consulta puntual a otra sesión y devolver la respuesta al hilo original sin cambiar el flujo completo.

## 6. Arquitectura y recuperación

Mantener Tauri, React, React Flow, Fastify, WebSocket y SQLite. Separar la ejecución dirigida de la observación de sesiones externas. Los hooks siguen respondiendo sin esperar decisiones y los eventos importados nunca lanzan trabajo.

| Lugar                      | Cambio propuesto                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/src`      | Esquemas Zod de proyecto, entrega, agente, conexión, grafo, ejecución, intento, decisión y referencia a resultado. Mantener `AgentEvent` para telemetría.                                                     |
| `apps/server/src/adapters` | Contrato común de capacidades, estado de conexión, inicio, continuación, cancelación, permisos y eventos. Encapsular el control de Claude existente y añadir Codex, API y simulador.                          |
| `apps/server/src`          | Motor de ejecución persistente, cola, validación, coordinación de Git y comandos. Rutas para validar, lanzar, pausar, responder, reintentar y cancelar. Publicar cambios incrementales por el canal en vivo.  |
| `apps/server/src/db`       | Migraciones aditivas con Drizzle. Proyectos explícitos, versiones, ejecuciones, intentos, vínculos de sesión, decisiones y referencias. Mantener el historial actual y probar migración con datos anteriores. |
| `apps/web/src`             | Reorganizar `nav.ts` y `App.tsx`. Reutilizar conversación, permisos, consumo y mapa. Separar el editor del mapa de actividad observado. Extender el modo demo con escenarios reproducibles.                   |
| `apps/desktop`             | Ciclo de vida de procesos, integración con almacén seguro del sistema y notificaciones que abren la decisión concreta.                                                                                        |

**Estado de un paso**. Pendiente → listo → en ejecución → completado, fallido, cancelado o en espera. Pausar detiene nuevos lanzamientos e indica qué procesos siguen activos. Cancelar solicita interrupción y confirma el resultado por proveedor. Al reiniciar, reconciliar sesiones y procesos antes de programar más trabajo. Si se desconoce el resultado de una operación con efectos externos, pedir verificación antes de repetirla. Identificar decisiones e intentos para ignorar respuestas duplicadas.

**Código y pruebas**. Detectar cambios locales antes de empezar. Usar un árbol de trabajo Git por rama de escritura concurrente y una base común identificada. Sin Git, ofrecer inicializarlo o limitar a un escritor. Integrar en orden explícito, resolver conflictos con el usuario y volver a probar el conjunto. Conservar cambios tras fallos o cancelaciones. Nunca sobrescribir trabajo previo.

**Privacidad y gasto**. Guardar definiciones y criterios escritos por el usuario como documentos explícitos del proyecto. Mantener fuera de SQLite los prompts completos, respuestas, claves y transcripciones. Guardar solo referencias de credenciales del sistema. Aplicar autenticación a operaciones de control, revisar el acceso local al token antes de ampliar permisos y evitar secretos en registros y procesos secundarios. Mostrar consumo medido, estimado o desconocido. Reservar presupuesto antes de lanzar ramas paralelas y detener nuevos pasos al agotarlo. Si no hay medición fiable, imponer límites de turnos, tiempo y concurrencia sin prometer un tope monetario exacto.

## 7. Orden de construcción

| Hito                          | Alcance                                                                                                                                                                | Prueba de salida                                                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 · Viabilidad                | Contrato común, simulador y pruebas aisladas de las conexiones reales en Windows.                                                                                      | Documentar por perfil inicio, permisos, interrupción, reanudación, facturación y operaciones manuales. Probar sin credenciales que el modo demo funciona.                         |
| 1 · Primera entrega completa  | Crear proyecto y entrega. Plantilla lineal editable con planificación, aprobación, implementación, pruebas y revisión. Incorporar Codex y Claude por una vía admitida. | Partir de carpeta vacía, transferir el plan entre proveedores, recuperar el trabajo tras cerrar la app y revisar un cambio ejecutable. Identificar cualquier intervención manual. |
| 2 · Diseñador                 | Lienzo, inspector, contratos, versiones, condiciones, bucles acotados, simulación y biblioteca.                                                                        | Construir la plantilla del ejemplo sin tocar código, exportarla e importarla. Forzar un fallo y comprobar que el bucle se detiene.                                                |
| 3 · Trabajo en paralelo       | Subflujos, dependencias, ramas aisladas, límites compartidos, integración y vista previa.                                                                              | Dos agentes modifican el mismo archivo en ramas distintas. Se conserva cada versión y se exige resolver el conflicto y repetir las pruebas.                                       |
| 4 · Ampliación y distribución | Más perfiles API, herramientas, accesibilidad, migración, diagnóstico y empaquetado.                                                                                   | Cambiar proveedor sin rehacer el flujo, denegar un permiso, revocar una clave y actualizar una instalación anterior sin perder historial.                                         |

En cada hito ejecutar formato, lint, tipos y pruebas del monorepo. Añadir pruebas deterministas del motor con adaptadores simulados, pruebas de integración de SQLite y WebSocket y una prueba de escritorio empaquetado en Windows. Las pruebas reales con coste se ejecutan por separado y con autorización. Medir tiempo hasta la primera entrega verificable, intervenciones manuales, recuperaciones tras fallo y coste conocido por entrega.

**Primera decisión de alcance**. Priorizar una entrega real con dos proveedores antes de completar el editor universal. Así se comprueba pronto si el usuario puede dirigir el desarrollo desde AI Office y se descubren las restricciones reales de cada conexión antes de diseñar todas sus opciones.
