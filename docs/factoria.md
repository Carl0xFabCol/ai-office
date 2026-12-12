# Factoría · guía de la rama v2

## Primera entrega sin cuentas

1. Abre **Factoría → Desde cero**. Elige **Nueva aplicación** y escribe la ruta completa de una carpeta nueva con un directorio padre existente. Se inicializará Git. Para trabajar en un directorio existente usa **Abrir carpeta**.
2. Describe el objetivo y los criterios. Conserva la decisión humana inicial. Añade un paso con **+ Paso**, selecciona **Prueba local** y elige `node --test`. Añade otra decisión humana para la aceptación. Sin archivos de prueba el comando puede finalizar correctamente con cero pruebas. Comprueba siempre la salida.
3. Observa la simulación y elige un fallo para revisar sus consecuencias. **Crear entrega** guarda la definición y prepara el proyecto.
4. Escribe la decisión, pulsa **Aprobar y entregar** y ejecuta el paso local. Revisa el resultado y acepta o rechaza. Si falla, selecciona el paso afectado y prepara un nuevo intento. Se invalidan los resultados dependientes.
5. Con **Duplicar** puedes crear otra entrega con cambios sobre el flujo original. Para trasladar una definición, copia el contenido de **JSON** y usa **Aplicar JSON** en el diseñador de destino. Revisa las instrucciones importadas y evita incluir secretos.

## Colaboración

- **Codex** requiere el ejecutable `codex` en el PATH del servicio. En **Conexiones** comprueba la cuenta de ChatGPT o abre la dirección de inicio de sesión en el navegador. El cliente oficial gestiona las credenciales. La escritura se activa por paso. El adaptador rechaza solicitudes de permisos adicionales. Al repetir un paso de Codex se puede recuperar su hilo, que conserva su propio historial.
- **Claude Code asistido** usa el cliente oficial. Copia el contexto revisado al chat del proyecto. Después, busca las sesiones desde el paso y selecciona la última respuesta de texto de la conversación, o pégala manualmente. Puedes editarla antes de aprobar el envío al siguiente paso.
- **OpenAI y Anthropic por API** requieren una clave propia y un identificador de modelo compatible con Chat Completions o Messages. Estos pasos reciben texto y devuelven texto. No tienen acceso directo a la carpeta. La clave se conserva en memoria del servicio y se puede retirar desde Conexiones. No hay cambio automático de proveedor.
- **Automatizar** autoriza los pasos disponibles con sus dependencias completas, incluso entre proveedores. No uses este modo si necesitas filtrar resultados sensibles. Las decisiones humanas y Claude asistido siguen siendo manuales. Cuando no puede seguir, se vuelve al modo manual. El permiso automático caduca al reiniciar. Pausar impide nuevos pasos, pero no interrumpe los iniciados. Tras cancelar comprueba los procesos externos y los archivos generados.

## Git y datos

En un repositorio con commits, **Rama aislada** crea un árbol de trabajo hermano desde HEAD. Los cambios sin confirmar del origen quedan fuera. Para integrar, confirma primero los cambios deseados en la rama de trabajo y completa el flujo. **Revisar commits** permite ver las diferencias. La integración requiere confirmación, directorios limpios, una rama de destino sin avances y un avance directo de Git. No se publica nada. Si hay divergencia, resuélvela en Git y vuelve a comprobar el resultado.

Las definiciones de entrega, incluidos objetivo, criterios e instrucciones, son documentos locales en `AI_OFFICE_HOME/deliveries`. SQLite conserva estado, referencias a sesiones y revisiones. Los resultados se mantienen en memoria y pueden reponerse tras reiniciar. Los clientes externos pueden guardar sus propios historiales. Las pruebas ejecutan código del repositorio con los permisos del servicio. Usa proyectos de confianza.

## Alcance actual

El editor admite grafos sin ciclos, condiciones, dependencias múltiples, concurrencia y reintentos manuales limitados. Una prueba puede enviar su fallo al paso de escritura de Codex del que depende. En modo automático, vuelve a ejecutar los pasos afectados hasta agotar los intentos del implementador.

El aislamiento de escritura se configura por entrega. El plan completo contempla además subflujos, aislamiento por agente, pruebas asociadas a cada revisión, vista previa de la aplicación, perfiles adicionales, almacén de credenciales del sistema y límites de gasto compartidos. El consumo histórico de Claude no representa el gasto total de la factoría.
