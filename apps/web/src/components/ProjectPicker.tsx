import { useId, useState } from 'react';

interface Props {
  project: string | null;
  projects: string[];
  onChange: (project: string) => void;
}

/** Elige un proyecto conocido o escribe la ruta de otra carpeta. */
export function ProjectPicker(props: Props) {
  // La clave reinicia el borrador cuando el proyecto cambia desde fuera.
  return <PickerForm key={props.project ?? ''} {...props} />;
}

function PickerForm({ project, projects, onChange }: Props) {
  const listId = useId();
  const [draft, setDraft] = useState(project ?? '');
  return (
    <form
      className="project-picker"
      onSubmit={(e) => {
        e.preventDefault();
        const value = draft.trim();
        if (value) onChange(value);
      }}
    >
      <label>
        <span className="muted">Proyecto</span>
        <input
          list={listId}
          value={draft}
          placeholder="Ruta de la carpeta del proyecto"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            const value = draft.trim();
            if (value && value !== project) onChange(value);
          }}
        />
      </label>
      <datalist id={listId}>
        {projects.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </form>
  );
}
