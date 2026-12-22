import { useCallback, useEffect, useMemo, useState } from 'react';
import type { IntegrationDefinition } from '../shared/integration';
import { namesDown } from '../shared/reach';
import type { AppState, SectionView, ServiceView } from '../shared/types';
import { api } from './api';
import { Board, statusOf } from './components/Board';
import { HostsBoard } from './components/HostsBoard';
import { HostsWindow, type HostsScreen } from './components/HostsWindow';
import { SettingsMenu } from './components/SettingsMenu';
import { BrandMark, PlusIcon } from './components/icons';
import { RenameWindow } from './components/RenameWindow';
import { RestoreWindow } from './components/RestoreWindow';
import { SearchQuery } from './components/Marked';
import { SearchField } from './components/SearchField';
import { ServiceForm } from './components/ServiceForm';
import { ViewSwitch } from './components/ViewSwitch';
import { layoutOf, rebase } from './reorder';
import { searchBoard } from './search';
import { useNarrow } from './useNarrow';
import { currentTheme, setTheme, type Theme } from './theme';
import { savedView, saveView, type View } from './view';

type FormState = { mode: 'add' } | { mode: 'edit'; service: ServiceView; section: string } | { mode: 'restore' } | { mode: 'rename' } | { mode: 'hosts'; start: HostsScreen } | null;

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
  const empty = !state || state.board.sections.every((s) => s.services.length === 0);
  const editing = editingWide && !narrow && !empty;
  const [view, setView] = useState<View>(savedView);
  const [theme, setThemeState] = useState<Theme>(currentTheme);
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<FormState>(null);
  const [integrations, setIntegrations] = useState<IntegrationDefinition[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    api.integrations().then(setIntegrations, () => setIntegrations([]));
  }, []);

  useEffect(() => {
    if (state) document.title = state.board.name;
  }, [state?.board.name]);

  // Edit mode's moves are kept here until Done writes them; Cancel forgets them. `base` is
  // the saved board they were made on, so a change saved meanwhile can be told from a move.
  const [moves, setMoves] = useState<{ base: SectionView[]; sections: SectionView[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const arranged = useMemo<AppState | null>(
    () => (state && moves ? { ...state, board: { ...state.board, sections: rebase(moves.sections, moves.base, state.board.sections) } } : state),
    [state, moves],
  );
  const unsaved = !!moves && JSON.stringify(layoutOf(arranged!.board.sections)) !== JSON.stringify(layoutOf(state!.board.sections));

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const stopEditing = () => {
    setMoves(null);
    setProblem(null);
    setEditing(false);
    document.getElementById('settings-button')?.focus();
  };

  const finishEditing = async () => {
    if (unsaved) {
      setSaving(true);
      setProblem(null);
      try {
        setState(await api.layout({ sections: layoutOf(arranged!.board.sections) }));
      } catch (e) {
        // Still in edit mode, with the moves kept, to try again or cancel.
        setProblem(`Your moves aren't saved. ${(e as Error).message}`);
        return;
      } finally {
        setSaving(false);
      }
    }
    stopEditing();
  };

  // Never in edit mode: a move made on part of the board would be saved as the whole of it.
  const found = useMemo(() => (state && !editing ? searchBoard(state.board, query) : null), [state?.board, editing, query]);

  const close = useCallback(() => setForm(null), []);

  if (!state) return <div className="topbar" />;

  const sections = state.board.sections.map((s) => s.name);
  const hosts = state.board.hosts ?? [];
  const total = state.board.sections.reduce((n, s) => n + s.services.length, 0);
  const viaCount = namesDown(
    state.board.sections.flatMap((s) => s.services),
    state.status,
  );
  let hint: string | null = null;
  if (!connected) hint = 'Lost touch with HomeLabHome. Reconnecting…';
  else if (problem) hint = problem;
  else if (editing && view === 'hosts') hint = 'Click a tile or a host to edit it. Drag tiles in Categories.';
  else if (editing) hint = 'Drag a tile, or a section by its header, to move it. Click a tile to edit it.';

  const hintLine = hint && (
    <span className={connected && !problem ? 'hint edit-hint' : 'hint'} title={hint}>
      {hint}
    </span>
  );

  const viewSwitch = (
    <ViewSwitch
      view={view}
      onChange={(v) => {
        setView(v);
        saveView(v);
      }}
    />
  );

  const search = !empty && !editing && <SearchField query={query} onChange={setQuery} found={found?.size ?? total} total={total} narrow={narrow} />;

  return (
    <>
      <header className={`topbar${editing ? ' editing' : ''}`}>
        {/* The two ends share the room evenly, which keeps the search in the middle of the window. */}
        <div className="bar-start">
          <div className="brand">
            <BrandMark />
          </div>
          <h1>{state.board.name}</h1>
          {!editing && hintLine}
        </div>
        {!narrow && search}
        <div className="bar-end">
          <div className="spacer" />
          {editing && hintLine}
          {/* Only in edit mode: otherwise both live in the gear's menu. */}
          {editing && (
            <>
              <button type="button" className="btn btn-add" onClick={() => setForm({ mode: 'add' })}>
                <PlusIcon />
                Add service
              </button>
              <button type="button" className="btn btn-cancel" disabled={saving} title="Leave edit mode and put moved tiles and sections back" onClick={stopEditing}>
                Cancel
              </button>
              <button type="button" className="btn btn-done" disabled={saving} onClick={finishEditing}>
                Done
              </button>
            </>
          )}
          {!narrow && viewSwitch}
          <SettingsMenu
            addresses={state.board.addresses ?? 'none'}
            onAddresses={(a) => {
              setProblem(null);
              api.showAddresses(a).then(setState, (e) => setProblem(e.message));
            }}
            theme={theme}
            onTheme={(t) => {
              setTheme(t);
              setThemeState(t);
            }}
            onAdd={() => setForm({ mode: 'add' })}
            onEditBoard={
              narrow || empty || editing
                ? undefined
                : () => {
                    setQuery('');
                    setEditing(true);
                  }
            }
            onRename={() => setForm({ mode: 'rename' })}
            onHosts={() => setForm({ mode: 'hosts', start: { mode: 'list' } })}
            onRestore={() => setForm({ mode: 'restore' })}
          />
        </div>
      </header>

      <div role="status">
        {viaCount > 0 && (
          <p className="names-down">
            <strong>Your reverse proxy or DNS looks down.</strong> {viaCount} services are up but not answering at their usual address, so their tiles open the direct one.
          </p>
        )}
      </div>

      {/* On a phone the switch and the search are the page's first rows, and scroll away with it. */}
      {narrow && (
        <div className="switch-row">
          {viewSwitch}
          {search}
        </div>
      )}

      <SearchQuery value={found ? query : ''}>
        {empty ? (
          <div className="empty">
            <h2>Nothing on the board yet</h2>
            <p>Add a service: a name and an address are enough. HomeLabHome finds its logo and checks whether it is up.</p>
            <button type="button" className="btn btn-add" onClick={() => setForm({ mode: 'add' })}>
              <PlusIcon />
              Add service
            </button>
          </div>
        ) : view === 'hosts' && !hosts.length ? (
          <div className="no-hosts">
            <h2>No hosts yet</h2>
            <p>A host is a machine your services run on. Add one with its IP address, and the services at that address move into it.</p>
            <button type="button" className="foot-btn foot-save" onClick={() => setForm({ mode: 'hosts', start: { mode: 'add' } })}>
              Add a host
            </button>
          </div>
        ) : found?.size === 0 ? (
          <div className="no-hosts">
            <h2>Nothing matches “{query.trim()}”</h2>
            <p>Search looks at names, sections, hosts, IPs and addresses.</p>
            <button type="button" className="btn-quiet" onClick={() => setQuery('')}>
              Clear search
            </button>
          </div>
        ) : view === 'hosts' ? (
          <HostsBoard
            state={state}
            editing={editing}
            found={found}
            integrations={integrations}
            onEdit={(service, section) => setForm({ mode: 'edit', service, section })}
            onEditHost={(name) => setForm({ mode: 'hosts', start: { mode: 'edit', name } })}
          />
        ) : (
          <Board state={editing ? arranged! : state} editing={editing} found={found} integrations={integrations} onEdit={(service, section) => setForm({ mode: 'edit', service, section })} onReorder={(sections) => setMoves({ base: state.board.sections, sections })} />
        )}
      </SearchQuery>

      {form?.mode === 'restore' && (
        <RestoreWindow
          onClose={close}
          onRestored={(s) => {
            // Another board: moves made on the old one mean nothing on it.
            setMoves(null);
            setEditing(false);
            setState(s);
          }}
        />
      )}

      {form?.mode === 'rename' && <RenameWindow name={state.board.name} onClose={close} onRenamed={setState} />}

      {form?.mode === 'hosts' && (
        <HostsWindow hosts={hosts} services={state.board.sections.flatMap((s) => s.services)} start={form.start} onClose={close} onChanged={setState} />
      )}

      {form && (form.mode === 'add' || form.mode === 'edit') && (
        <ServiceForm
          key={form.mode === 'edit' ? form.service.id : 'add'}
          service={form.mode === 'edit' ? form.service : undefined}
          section={form.mode === 'edit' ? form.section : undefined}
          sections={sections}
          hosts={hosts}
          integrations={integrations}
          status={form.mode === 'edit' ? statusOf(form.service, state.status) : 'checking'}
          onClose={close}
          onSaved={setState}
        />
      )}
    </>
  );
}
