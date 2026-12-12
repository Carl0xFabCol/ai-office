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
    title: 'Arranca el servicio',
    body: (
      <>
        En la carpeta de AI Office ejecuta <code>pnpm dev</code>. El servicio solo escucha en tu
        ordenador (<code>127.0.0.1</code>) y la interfaz se reconecta sola si se reinicia.
      </>
    ),
  },
  {
    title: 'Conecta Claude Code una vez',
    body: (
      <>
        Ejecuta <code>pnpm hooks:install</code>. Añade los hooks y la telemetría a tu configuración
        de usuario de Claude Code y guarda antes una copia de seguridad. Para quitarlos:{' '}
        <code>pnpm hooks:uninstall</code>.
      </>
    ),
  },
  {
    title: 'Abre una sesión de Claude Code',
    body: (
      <>
        En cualquier proyecto. Las sesiones que ya estaban abiertas no envían eventos: hay que
        empezar una nueva después de instalar los hooks.
      </>
    ),
  },
  {
    title: 'Mira el trabajo en vivo',
    body: (
      <>
        La sesión con actividad más reciente aparece sola en Orquestación. Cambia de sesión con el
        selector de la barra superior.
      </>
    ),
  },
];

const SECTIONS: { id: View; what: string; how: string }[] = [
  {
    id: 'projects',
    what: 'Tus carpetas de proyecto: las que ya tienen sesiones de Claude Code y las subcarpetas de la carpeta de proyectos. Dentro de cada una, sus sesiones pasadas y abiertas, y la conversación completa de cada sesión.',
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
    what: 'La carpeta de proyectos, el tema claro u oscuro, los comandos para conectar Claude Code y el acceso a la demostración.',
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
    a: 'Resúmenes cortos de cada paso y los números de consumo, en una base SQLite de tu carpeta de usuario (~/.ai-office). Nunca el texto completo de prompts ni resultados.',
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
          <h1>Cómo se usa AI Office</h1>
          <p className="muted">
            AI Office muestra en tiempo real lo que hacen tus sesiones de Claude Code: qué agentes
            trabajan, quién lanzó a quién, en qué fase está el proyecto, qué tareas quedan y cuánto
            cuesta. Todo ocurre en tu ordenador.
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
            <li>De cada paso se guarda un resumen corto; el texto completo se descarta.</li>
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
