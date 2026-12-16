# Factoría · AI Office V2

## Primera entrega sin cuentas

1. Abre **Factoría → Desde cero**. Elige **Nueva aplicación** y escribe la ruta completa de una carpeta nueva con un directorio padre existente. Se inicializará Git. Para trabajar en un directorio existente usa **Abrir carpeta**.
2. Describe el objetivo y los criterios. Conserva la decisión humana inicial. Añade un paso con **+ Paso**, selecciona **Prueba local** y elige `node --test`. Añade otra decisión humana para la aceptación. Sin archivos de prueba el comando puede finalizar correctamente con cero pruebas. Comprueba siempre la salida.
3. Observa la simulación y elige un fallo para revisar sus consecuencias. **Crear entrega** guarda la definición y prepara el proyecto.
4. Escribe la decisión, pulsa **Aprobar y entregar** y ejecuta el paso local. Revisa el resultado y acepta o rechaza. Si falla, selecciona el paso afectado y prepara un nuevo intento. Se invalidan los resultados dependientes.
5. Con **Duplicar** puedes crear otra entrega con cambios sobre el flujo original. Para trasladar una definición, copia el contenido de **JSON** y usa **Aplicar JSON** en el diseñador de destino. Revisa las instrucciones importadas y evita incluir secretos.

## Encontrar y continuar el trabajo

- En **Entregas** busca por objetivo, nombre de flujo, ruta o identificador. Puedes combinar la búsqueda con los filtros de proyecto y estado. El progreso excluye los pasos omitidos.
- El borrador se mantiene en memoria al ir a Ajustes o a otra sección. Desde la lista, pulsa **Continuar borrador**. Recargar la página o salir de la aplicación lo descarta. Para conservar una definición, crea la entrega.
- Tras reiniciar el servicio puedes reponer resultados correctos y fallidos desde el paso correspondiente. Reponer un fallo conserva su estado. Revisa el contexto antes de continuar. Las ramas omitidas no necesitan resultados.
- Factoría y Proyectos dejan de consultar el servicio cuando la página queda oculta. Recuperan los datos al volver a mostrarla.

## Colaboración

- **Codex** se busca en el PATH del servicio y en las ubicaciones habituales de Codex Desktop y la CLI. Si tienes otra instalación, define `AI_OFFICE_CODEX_PATH` con la ruta absoluta a `codex.exe` o `codex` y reinicia el servicio. En **Ajustes → Conexiones** comprueba la cuenta de ChatGPT o abre la dirección de inicio de sesión en el navegador. El cliente oficial gestiona las credenciales. La escritura se activa por paso. El adaptador rechaza solicitudes de permisos adicionales. Al repetir un paso de Codex se puede recuperar su hilo, que conserva su propio historial.
- **Claude · agente** y **Gemini CLI · agente** se lanzan con el [Agent Client Protocol](https://agentclientprotocol.com) en la carpeta del proyecto. Claude usa la clave de Anthropic o, si no hay, la de OpenRouter; nunca la suscripción de Claude Code. Arranca con su propia configuración en `AI_OFFICE_HOME/agents/claude`, sin los hooks ni la telemetría de tu Claude Code, así que su consumo se cuenta una sola vez. Gemini CLI usa la clave de Gemini. Cada proceso recibe solo la clave de su proveedor. Pueden leer y buscar libremente. Con la escritura activada pueden editar, mover y borrar archivos. Nunca ejecutan comandos ni acceden a la red por su cuenta: para eso hay pasos de **Prueba local**. Al repetir un paso se intenta recuperar la sesión anterior. El modelo es opcional; con OpenRouter, `claude-sonnet-5-5` se traduce solo a `anthropic/claude-sonnet-5.5`. Con el nivel gratuito de AI Studio, usa un modelo Flash.
- **Rol (agente asignado)** apunta a un rol en lugar de a un proveedor. Al ejecutarse usa el agente que tenga el rol en ese momento (ejecutor y modelo) y antepone las instrucciones del rol al texto del paso. Los agentes y su asignación se editan en **Roles**: la biblioteca de agentes guarda nombre, ejecutor y modelo, nunca claves. Cambiar el agente de un rol cambia el proveedor de todos los flujos que lo usan sin editarlos. Si el rol no tiene agente, o el paso pide escritura y el agente solo responde texto, el paso no arranca y explica qué falta.
- **Consultas entre roles.** Codex, Claude y Gemini reciben montado el servidor MCP de AI Office (`apps/server/mcp/bus.mjs`) con dos herramientas: `list_roles` y `ask_role`. Con `ask_role`, un agente pregunta a otro rol a mitad de su paso y espera la respuesta. El rol consultado responde con su agente asignado, en solo lectura y sin bus propio, así que no hay cadenas de consultas. Cada paso puede hacer hasta cinco consultas, de una en una, y su permiso caduca al terminar el paso. El detalle del paso muestra a quién consultó y si obtuvo respuesta, pero nunca el texto. Gemini solo monta el bus si el proyecto no tiene carpeta `.gemini`, porque para cargar servidores MCP necesita confiar en la carpeta, y con configuración propia del proyecto eso podría saltarse los permisos. Con OpenRouter, Claude limita su salida a 8192 tokens: OpenRouter reserva saldo para la salida máxima y, con poco crédito, rechaza el turno con un 402.
- **Claude Code asistido** usa el cliente oficial. Copia el contexto revisado al chat del proyecto. Después, busca las sesiones desde el paso y selecciona la última respuesta de texto de la conversación, o pégala manualmente. Puedes editarla antes de aprobar el envío al siguiente paso.
- **OpenAI, Anthropic, [Gemini](https://ai.google.dev/gemini-api/docs/openai), [OpenRouter](https://openrouter.ai/docs/quickstart) y [Groq](https://console.groq.com/docs/api-reference)** requieren una clave por proveedor en **Ajustes → Conexiones**. En cada paso selecciona el ejecutor e indica el identificador de un modelo de texto compatible con Chat Completions o Messages. En OpenRouter usa el formato `proveedor/modelo`. Estos pasos reciben texto y devuelven texto. No tienen acceso directo a la carpeta. Las claves se validan al ejecutar y se guardan en el llavero del sistema (Administrador de credenciales de Windows) hasta retirarlas, así que sobreviven a los reinicios. Con `AI_OFFICE_KEYRING=off` se conservan solo en memoria. No hay cambio automático de proveedor en los pasos.
- **Automatizar** autoriza los pasos disponibles con sus dependencias completas, incluso entre proveedores. No uses este modo si necesitas filtrar resultados sensibles. Las decisiones humanas y Claude asistido siguen siendo manuales. Cuando no puede seguir, se vuelve al modo manual. El permiso automático caduca al reiniciar. Pausar impide nuevos pasos, pero no interrumpe los iniciados. Tras cancelar comprueba los procesos externos y los archivos generados.

## Telemetría

Cada intento de Codex, de un agente, llamada a una API de texto o generación de imagen crea una sesión de Orquestación. El selector muestra el proyecto y el proveedor. En el mapa aparece también el modelo cuando está disponible. Se registra el inicio, la duración y el resultado sin copiar instrucciones, credenciales ni respuestas al registro de eventos.

Consumo y los avisos de presupuesto suman las cifras que comunica cada proveedor. Si falta el importe, la sesión aporta cero al total aunque el servicio pueda facturar la operación. Claude Code asistido usa sus propias sesiones y requiere configurar los hooks y OpenTelemetry para recibir la actividad y el consumo en vivo. Pegar una respuesta manualmente no genera un segundo cargo.

## Progreso visual

1. En **Ajustes → Conexiones** carga una clave de OpenAI u OpenRouter. En **Imágenes de progreso** puedes fijar proveedor y modelo. El modo automático usa una prioridad predefinida entre proveedores con clave. Primero elige GPT Image 2.5 Sunburst de OpenAI y después FLUX.2 Pro de OpenRouter. No comprueba permisos ni cuota antes de generar. La conexión de Codex con ChatGPT es independiente.
2. Marca **Generar imagen de progreso** al crear la entrega o abre **Proyectos → Activar imagen**. Elige la entrega, el pipeline o las tareas registradas y pulsa **Activar y generar**. Sin plan todavía, la imagen se reparte a medida que llegan tareas.
3. La generación puede tener coste. El proveedor recibe el nombre de la carpeta, el objetivo y los títulos de los hitos. La aplicación guarda la imagen y la selección en `AI_OFFICE_HOME/art`. Cada proyecto tiene una sola imagen activa. Cambiar de plan y generar otra la sustituye.
4. El panel comprueba el estado cada tres segundos. Los hitos se representan con franjas de abajo arriba. Pasa el puntero por un hito para localizarlo. Los pasos omitidos se excluyen y los reintentos vuelven a ocultar los pasos invalidados. El seguimiento por tareas usa las tareas recientes disponibles en la vista Tareas. Al cambiar el número de hitos se vuelve a repartir el espacio.
5. Desactivar y reactivar una imagen terminada conserva el dibujo sin consumir otra llamada. **Regenerar imagen** solicita un nuevo dibujo con los ajustes actuales.

## Git y datos

En un repositorio con commits, **Rama aislada** crea un árbol de trabajo hermano desde HEAD. Los cambios sin confirmar del origen quedan fuera. Para integrar, confirma primero los cambios deseados en la rama de trabajo y completa el flujo. **Revisar commits** permite ver las diferencias. La integración requiere confirmación, directorios limpios, una rama de destino sin avances y un avance directo de Git. No se publica nada. Si hay divergencia, resuélvela en Git y vuelve a comprobar el resultado.

Las definiciones de entrega, incluidos objetivo, criterios e instrucciones, son documentos locales en `AI_OFFICE_HOME/deliveries`. SQLite conserva estado, referencias a sesiones y revisiones. Los resultados se mantienen en memoria y pueden reponerse tras reiniciar. Los clientes externos pueden guardar sus propios historiales. Las pruebas ejecutan código del repositorio con los permisos del servicio. Usa proyectos de confianza.

## Alcance actual

El editor admite grafos sin ciclos, condiciones, dependencias múltiples, concurrencia y reintentos manuales limitados. Una prueba puede enviar su fallo al paso de escritura de Codex del que depende. En modo automático, vuelve a ejecutar los pasos afectados hasta agotar los intentos del implementador.

El aislamiento de escritura se configura por entrega. El plan completo contempla además subflujos, aislamiento por agente, pruebas asociadas a cada revisión, vista previa de la aplicación, perfiles adicionales, almacén de credenciales del sistema y límites de gasto compartidos.
