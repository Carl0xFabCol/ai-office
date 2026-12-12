export function EmptyState({ offline }: { offline: boolean }) {
  return (
    <section className="panel empty">
      <h2>{offline ? 'El servicio no responde' : 'Todavía no hay sesiones'}</h2>
      {offline ? (
        <p>
          Arranca el servicio con <code>pnpm dev</code> en la carpeta del proyecto. La interfaz se
          reconecta sola.
        </p>
      ) : (
        <>
          <p>Conecta Claude Code una sola vez y abre una sesión nueva:</p>
          <pre>pnpm --filter @ai-office/server setup install</pre>
          <p>Las sesiones aparecerán aquí en cuanto Claude Code envíe el primer evento.</p>
        </>
      )}
      <p>
        <a href="?demo">Ver una demostración con datos de ejemplo</a>
      </p>
    </section>
  );
}
