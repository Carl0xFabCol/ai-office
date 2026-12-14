import {
  ArrowRight,
  BookOpen,
  Lightbulb,
  MonitorPlay,
  Palette,
  Plug,
  ShieldCheck,
  Workflow,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { ICON, NAV_BY_ID, type View } from '../nav.js';

interface Props {
  demo: boolean;
  onNavigate: (view: View) => void;
}

const STEPS: { title: string; body: ReactNode }[] = [
  {
    title: 'Prepara una entrega',
    body: (
      <>
        Abre Factoría y elige «Desde cero» para empezar sin cuentas externas. Indica una carpeta, el
        objetivo y los criterios de aceptación. Simula el flujo antes de crear la entrega.
      </>
    ),
  },
  {
    title: 'Elige cómo trabajar',
    body: (
      <>
        Puedes combinar decisiones humanas, pruebas locales, Git, Codex y Claude Code. En Ajustes
        encontrarás las conexiones y las claves de los proveedores por API.
      </>
    ),
  },
  {
    title: 'Avanza paso a paso',
    body: (
      <>
        Revisa el contexto antes de enviarlo. Si eliges «Automatizar», los resultados pueden pasar
        entre proveedores hasta que haga falta tu intervención.
      </>
    ),
  },
  {
    title: 'Mira el trabajo en vivo',
    body: (
      <>
        Abre Orquestación para ver la sesión más reciente. Para observar Claude Code, instala los
        hooks en Ajustes y abre una sesión nueva.
      </>
    ),
  },
];

const SECTIONS: { id: View; what: string; how: string }[] = [
  {
    id: 'factory',
    what: 'Diseña flujos de trabajo y sigue las entregas por proyecto y estado.',
    how: 'Usa «Nueva entrega» o duplica una existente. Puedes cambiar de sección sin perder el borrador mientras mantengas la ventana abierta y no la recargues.',
  },
  {
    id: 'projects',
    what: 'Tus entregas, carpetas y sesiones. En «Activar imagen» puedes elegir una entrega, las fases del pipeline o las tareas. Cada hito completado revela una parte de la imagen. También puedes activarla al crear una entrega.',
    how: 'Pulsa un proyecto para ver sus sesiones y una sesión para leer la conversación. «Nueva sesión» lanza Claude Code en el proyecto con un rol, un modelo y un modo de permisos. Escribe abajo para seguir una sesión: si está cerrada se reanuda, y si está abierta en otra ventana se escribe en una copia. Las herramientas que piden permiso aparecen en ámbar con Permitir y Denegar.',
  },
  {
    id: 'orchestration',
    what: 'El mapa de agentes de la sesión: el agente principal, los subagentes que lanza y quién lanzó a quién. Las conexiones animadas son agentes trabajando ahora.',
    how: 'Pulsa un agente en el mapa o en Actividad para ver su rol, sus tokens, su coste y sus últimos pasos. Abajo, Salida muestra los eventos en orden.',
  },
  {
    id: 'pipeline',
    what: 'Las fases del proyecto (por ejemplo Descubrimiento, Arquitectura, Implementación) con su objetivo y sus condiciones de salida.',
    how: 'Crea el pipeline por defecto o tus propias fases. Cuando una fase cumple sus condiciones y pide aprobación, aparece un aviso ámbar para que la apruebes.',
  },
  {
    id: 'tasks',
    what: 'Las tareas que los agentes crean con TaskCreate, con su agente, su rol y la fase en la que nacieron.',
    how: 'Filtra por abiertas o completadas, o desmarca «Solo …» para ver las de todos los proyectos.',
  },
  {
    id: 'roles',
    what: 'Roles reutilizables: nombre, descripción, herramientas, modelo e instrucciones.',
    how: 'Cada rol se escribe como agente en .claude/agents/<id>.md del proyecto. Lanza una sesión con ese rol usando claude --agent <id>.',
  },
  {
    id: 'sessions',
    what: 'Todas las sesiones recibidas, con su estado, sus agentes, el modelo, los tokens y el coste.',
    how: 'Pulsa el nombre de un proyecto para abrir esa sesión en Orquestación, o Conversación para leerla completa.',
  },
  {
    id: 'usage',
    what: 'El coste y los tokens de entrada, de salida y leídos de caché, en total, por agente y por sesión.',
    how: 'Los números llegan por OpenTelemetry con unos segundos de retraso respecto a la actividad.',
  },
  {
    id: 'settings',
    what: 'Configura conexiones, claves de API y el modelo para las imágenes de progreso. También puedes cambiar la carpeta de proyectos, el tema y el acceso a la demostración.',
    how: 'El tema también se cambia con el botón del sol o la luna de la barra superior.',
  },
];

const LEGEND: { className: string; label: string; meaning: string }[] = [
  {
    className: 'pill pill-ok',
    label: 'Verde',
    meaning: 'Un agente trabajando, una sesión activa o algo cumplido.',
  },
  {
    className: 'pill pill-warn',
    label: 'Ámbar',
    meaning: 'Algo espera tu aprobación: una herramienta en Claude Code o una fase.',
  },
  {
    className: 'pill pill-danger',
    label: 'Rojo',
    meaning: 'Un error, la conexión perdida o una acción que elimina datos.',
  },
  {
    className: 'pill pill-neutral',
    label: 'Gris',
    meaning: 'Todo lo demás: terminado, pendiente o solo informativo.',
  },
];

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: 'No aparece ninguna sesión',
    a: (
      <>
        Comprueba que el indicador de la barra superior dice «En vivo», que instalaste los hooks con{' '}
        <code>pnpm hooks:install</code> y que abriste la sesión de Claude Code después.
      </>
    ),
  },
  {
    q: 'Los tokens o el coste están a cero',
    a: 'Llegan por telemetría unos segundos después de cada turno. Si siguen a cero, reinstala los hooks: el instalador también activa la telemetría.',
  },
  {
    q: '¿La aprobación de fase detiene a los agentes?',
    a: 'No. Solo avisa. Los hooks nunca bloquean a Claude Code: si el servicio no responde, Claude Code sigue trabajando igual.',
  },
  {
    q: '¿Qué guarda AI Office?',
    a: 'En ~/.ai-office se guardan los resúmenes y el consumo en SQLite, las definiciones de entrega en deliveries y las imágenes en art. Los resultados de la Factoría y las claves de API se mantienen en memoria hasta cerrar el servicio.',
  },
];

/** Guía de uso: primeros pasos, qué hay en cada sección y cómo leer los colores. */
export function Guide({ demo, onNavigate }: Props) {
  return (
    <div className="guide">
      <section className="panel guide-hero">
        <span className="guide-hero-icon" aria-hidden>
          <BookOpen size={22} strokeWidth={1.5} />
        </span>
        <div>
          <h1>Cómo se usa AI Office V2</h1>
          <p className="muted">
            Organiza entregas, revisa cambios y sigue el trabajo y el consumo de tus agentes. El
            servicio se ejecuta en tu ordenador. Los proveedores externos reciben el contexto de los
            pasos que autorices.
          </p>
        </div>
      </section>

      <section className="panel">
        <header className="panel-head">
          <Plug {...ICON} className="panel-icon" aria-hidden />
          <h2>Primeros pasos</h2>
        </header>
        <ol className="guide-steps">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <span className="step-index">{index + 1}</span>
              <div>
                <strong>{step.title}</strong>
                <p className="muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="callout">
          <MonitorPlay {...ICON} aria-hidden />
          <span>
            ¿Solo quieres echar un vistazo? La demostración usa datos de ejemplo y no necesita el
            servicio.
          </span>
          <span className="spacer" />
          <a className="button" href={demo ? '?' : '?demo'}>
            {demo ? 'Salir de la demostración' : 'Ver demostración'}
          </a>
        </div>
      </section>

      <section className="guide-block">
        <h2 className="guide-title">Las secciones</h2>
        <div className="guide-grid">
          {SECTIONS.map(({ id, what, how }) => {
            const { label, icon: Icon } = NAV_BY_ID[id];
            return (
              <article key={id} className="panel guide-card">
                <header className="panel-head">
                  <span className="icon-tile" aria-hidden>
                    <Icon {...ICON} />
                  </span>
                  <h2>{label}</h2>
                </header>
                <p>{what}</p>
                <p className="muted">{how}</p>
                <button
                  type="button"
                  className="button button-ghost"
                  onClick={() => onNavigate(id)}
                >
                  Abrir {label} <ArrowRight {...ICON} size={14} aria-hidden />
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <div className="guide-two">
        <section className="panel">
          <header className="panel-head">
            <Palette {...ICON} className="panel-icon" aria-hidden />
            <h2>Qué significan los colores</h2>
          </header>
          <p className="muted">
            La interfaz es en grises a propósito. El color solo aparece cuando algo merece tu
            atención.
          </p>
          <dl className="legend">
            {LEGEND.map((item) => (
              <div key={item.label}>
                <dt>
                  <span className={item.className}>
                    <span className="dot" /> {item.label}
                  </span>
                </dt>
                <dd>{item.meaning}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="panel">
          <header className="panel-head">
            <Workflow {...ICON} className="panel-icon" aria-hidden />
            <h2>Roles y pipeline, paso a paso</h2>
          </header>
          <ol className="guide-flow">
            <li>Define los roles del equipo en Roles y escríbelos en el proyecto.</li>
            <li>
              Crea las fases del proyecto en Pipeline, cada una con sus condiciones de salida.
            </li>
            <li>Al empezar una sesión, AI Office le dice a Claude Code su rol y la fase actual.</li>
            <li>
              La fase avanza cuando se cumplen sus condiciones: tareas completadas, pruebas en verde
              o tu aprobación.
            </li>
          </ol>
        </section>
      </div>

      <div className="guide-two">
        <section className="panel">
          <header className="panel-head">
            <ShieldCheck {...ICON} className="panel-icon" aria-hidden />
            <h2>Privacidad</h2>
          </header>
          <ul className="guide-list">
            <li>El servicio solo acepta conexiones de tu propio ordenador.</li>
            <li>Los eventos llevan un token local guardado en ~/.ai-office/token.</li>
            <li>El registro de eventos guarda resúmenes de los pasos y cifras de consumo.</li>
            <li>
              Las definiciones locales incluyen el objetivo, los criterios y las instrucciones.
            </li>
            <li>
              Las conversaciones de Proyectos se leen del historial de Claude Code al abrirlas y no
              se copian a la base de datos de AI Office.
            </li>
          </ul>
        </section>

        <section className="panel">
          <header className="panel-head">
            <Lightbulb {...ICON} className="panel-icon" aria-hidden />
            <h2>Preguntas frecuentes</h2>
          </header>
          <div className="faq">
            {FAQ.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p className="muted">{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
