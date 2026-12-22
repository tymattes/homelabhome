import { useCallback, useEffect, useState } from 'react';
import type { IntegrationDefinition } from '../shared/integration';
import { namesDown } from '../shared/reach';
import type { AppState, SectionView, ServiceView } from '../shared/types';
import { api } from './api';
import { Board, statusOf } from './components/Board';
import { SettingsMenu } from './components/SettingsMenu';
import { BrandMark, PenIcon, PlusIcon } from './components/icons';
import { RenameWindow } from './components/RenameWindow';
import { RestoreWindow } from './components/RestoreWindow';
import { ServiceForm } from './components/ServiceForm';
import { useNarrow } from './useNarrow';

type FormState = { mode: 'add' } | { mode: 'edit'; service: ServiceView; section: string } | { mode: 'restore' } | { mode: 'rename' } | null;

/** Pushed from the server: the board, every check result and any live data. */
function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [connected, setConnected] = useState(true);
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('state', (e) => {
      setState(JSON.parse((e as MessageEvent).data));
      setConnected(true);
    });
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, []);
  return { state, setState, connected };
}

export function App() {
  const { state, setState, connected } = useAppState();
  const [editingWide, setEditing] = useState(false);
  // No edit mode on a phone: arranging is by dragging, which is done on a wider screen.
  const narrow = useNarrow();
  const editing = editingWide && !narrow;
  const [form, setForm] = useState<FormState>(null);
  const [integrations, setIntegrations] = useState<IntegrationDefinition[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    api.integrations().then(setIntegrations, () => setIntegrations([]));
  }, []);

  useEffect(() => {
    if (state) document.title = state.board.name;
  }, [state?.board.name]);

  const reorder = useCallback(
    (sections: SectionView[]) => {
      setProblem(null);
      api.layout({ sections: sections.map((s) => ({ name: s.name, ids: s.services.map((v) => v.id), lane: s.lane })) }).then(setState, (e) => setProblem(e.message));
    },
    [setState],
  );

  const close = useCallback(() => setForm(null), []);

  if (!state) return <div className="topbar" />;

  const sections = state.board.sections.map((s) => s.name);
  const empty = state.board.sections.every((s) => s.services.length === 0);
  const viaCount = namesDown(
    state.board.sections.flatMap((s) => s.services),
    state.status,
  );
  let hint: string | null = null;
  if (!connected) hint = 'Lost touch with HomeLabHome. Reconnecting…';
  else if (problem) hint = problem;
  else if (editing) hint = 'Drag a tile, or a section by its header, to move it. Click a tile to edit it.';

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <BrandMark />
        </div>
        <h1>{state.board.name}</h1>
        <div className="spacer" />
        {hint && <span className="hint">{hint}</span>}
        {narrow ? (
          <button type="button" className="btn btn-add btn-icon" aria-label="Add service" title="Add service" onClick={() => setForm({ mode: 'add' })}>
            <PlusIcon />
          </button>
        ) : (
          <button type="button" className="btn btn-add" onClick={() => setForm({ mode: 'add' })}>
            <PlusIcon />
            Add service
          </button>
        )}
        {!empty && !narrow && (
          <button type="button" className="btn btn-edit" aria-pressed={editing} onClick={() => setEditing(!editing)}>
            <PenIcon />
            {editing ? 'Done' : 'Edit'}
          </button>
        )}
        <SettingsMenu
          addresses={state.board.addresses ?? 'none'}
          onAddresses={(a) => {
            setProblem(null);
            api.showAddresses(a).then(setState, (e) => setProblem(e.message));
          }}
          onRename={() => setForm({ mode: 'rename' })}
          onRestore={() => {
            setEditing(false);
            setForm({ mode: 'restore' });
          }}
        />
      </header>

      <div role="status">
        {viaCount > 0 && (
          <p className="names-down">
            <strong>Your reverse proxy or DNS looks down.</strong> {viaCount} services are up but not answering at their usual address, so their tiles open the direct one.
          </p>
        )}
      </div>

      {empty ? (
        <div className="empty">
          <h2>Nothing on the board yet</h2>
          <p>Add a service: a name and an address are enough. HomeLabHome finds its logo and checks whether it is up.</p>
          <button type="button" className="btn btn-add" onClick={() => setForm({ mode: 'add' })}>
            <PlusIcon />
            Add service
          </button>
        </div>
      ) : (
        <Board state={state} editing={editing} integrations={integrations} onEdit={(service, section) => setForm({ mode: 'edit', service, section })} onReorder={reorder} />
      )}

      {form?.mode === 'restore' && <RestoreWindow onClose={close} onRestored={setState} />}

      {form?.mode === 'rename' && <RenameWindow name={state.board.name} onClose={close} onRenamed={setState} />}

      {form && (form.mode === 'add' || form.mode === 'edit') && (
        <ServiceForm
          key={form.mode === 'edit' ? form.service.id : 'add'}
          service={form.mode === 'edit' ? form.service : undefined}
          section={form.mode === 'edit' ? form.section : undefined}
          sections={sections}
          integrations={integrations}
          status={form.mode === 'edit' ? statusOf(form.service, state.status) : 'checking'}
          onClose={close}
          onSaved={setState}
        />
      )}
    </>
  );
}
