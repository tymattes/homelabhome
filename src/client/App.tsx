import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IntegrationDefinition } from '../shared/integration';
import { openable, withUnopened } from '../shared/pages';
import type { AppState, BoardView, ServiceView } from '../shared/types';
import { api } from './api';
import { ago, listen } from './connection';
import { openEnterTarget, useEnterTarget } from './enter';
import { Board, statusOf } from './components/Board';
import { DemoNote } from './components/DemoNote';
import { HostsBoard } from './components/HostsBoard';
import { HostsWindow, type HostsScreen } from './components/HostsWindow';
import { SettingsMenu } from './components/SettingsMenu';
import { BrandMark, HostIcon, LayoutIcon, PenIcon, PlusIcon, UndoIcon } from './components/icons';
import { RenameWindow } from './components/RenameWindow';
import { RestoreWindow } from './components/RestoreWindow';
import { SearchQuery } from './components/Marked';
import { SearchField } from './components/SearchField';
import { ServiceForm } from './components/ServiceForm';
import { ViewSwitch } from './components/ViewSwitch';
import { optimizeLayout } from './optimize';
import { optimizeHosts } from './optimizeHosts';
import { rebaseBoard, savedMoves, withSectionRenamed } from './reorder';
import { searchBoard } from './search';
import { spanOf } from './span';
import type { Room } from './useBoardRoom';
import { useNarrow } from './useNarrow';
import { currentTheme, setTheme, type Theme } from './theme';
import { savedView, saveView, VIEW_NOTE, type View } from './view';

type FormState = { mode: 'add' } | { mode: 'edit'; service: ServiceView; section: string } | { mode: 'restore' } | { mode: 'rename' } | { mode: 'rename-section'; name: string } | { mode: 'hosts'; start: HostsScreen } | null;

/** Pushed from the server: the board, every check result and any live data. */
function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  // When the server was last heard from, while it is out of touch.
  const [lost, setLost] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(
    () =>
      listen({
        onState: (s) => {
          setState(s);
          setLost(null);
        },
        onLost: (heard) => {
          setLost(heard);
          setNow(Date.now());
        },
      }),
    [],
  );
  // What the tiles say is then old, and is drawn so (styles.css), wherever it is on the page.
  useEffect(() => {
    document.documentElement.toggleAttribute('data-stale', lost !== null);
  }, [lost]);
  // How old it is goes on changing with nothing else to draw it again.
  useEffect(() => {
    if (lost === null) return;
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, [lost]);
  return { state, setState, lost: lost === null ? null : ago(now - lost) };
}

export function App() {
  const { state, setState, lost } = useAppState();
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

  const title = state?.board.name;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  // Edit mode's moves are kept here until Done writes them; Undo moves forgets them. `base` is
  // the saved board they were made on, so a change saved meanwhile can be told from a move.
  const [moves, setMoves] = useState<{ base: BoardView; board: BoardView } | null>(null);
  const [saving, setSaving] = useState(false);
  const arranged = useMemo<AppState | null>(
    () => (state && moves ? { ...state, board: rebaseBoard(moves.board, moves.base, state.board) } : state),
    [state, moves],
  );
  const toSave = useMemo(() => (state && moves ? savedMoves(state.board, arranged!.board) : null), [state, moves, arranged]);
  const unsaved = !!toSave;
  // What Optimize layout did, until something else is moved.
  const [notice, setNotice] = useState<string | null>(null);
  const move = (changed: Partial<BoardView>) => {
    setNotice(null);
    setMoves({ base: state!.board, board: { ...arranged!.board, ...changed } });
  };
  const room = useRef<Room | null>(null);
  const optimize = () => {
    if (!room.current) return;
    const { width, height } = room.current;
    const { board: now } = arranged!;
    let better: Partial<BoardView> | null;
    if (view === 'hosts') better = optimizeHosts(now, integrations, width, height);
    else {
      const sections = optimizeLayout(openable(now.sections), (v) => spanOf(v, integrations), width, height);
      better = sections && { sections: withUnopened(sections, now.sections) };
    }
    if (better) move(better);
    setProblem(null);
    setNotice(better ? 'Layout optimized for this window. Done saves it.' : 'No better layout found for this window.');
  };

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // Edit board and the buttons it brings take each other's place, so focus is handed over once
  // the other is drawn: to the name on the way in, and back to Edit board on the way out. Only
  // for the keyboard (a click with no detail): after a mouse the ring would look like a field
  // waiting to be typed in.
  const editButton = useRef<HTMLButtonElement>(null);
  const nameButton = useRef<HTMLButtonElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const handFocus = useRef(false);
  useEffect(() => {
    if (!handFocus.current) return;
    handFocus.current = false;
    (editing ? nameButton : editButton).current?.focus();
  }, [editing]);

  const startEditing = (e: MouseEvent) => {
    handFocus.current = e.detail === 0;
    setQuery('');
    setEditing(true);
  };

  const undoMoves = (e: MouseEvent) => {
    setMoves(null);
    setNotice(null);
    setProblem(null);
    // The button goes dim with nothing left to undo, which would drop the keyboard's place.
    if (e.detail === 0) doneButton.current?.focus();
  };

  const finishEditing = async (e: MouseEvent) => {
    const byKeyboard = e.detail === 0;
    if (toSave) {
      setSaving(true);
      setProblem(null);
      try {
        setState(await api.layout(toSave));
      } catch (err) {
        // Still in edit mode, with the moves kept, to try again or undo.
        setProblem(`Your moves aren't saved. ${(err as Error).message}`);
        return;
      } finally {
        setSaving(false);
      }
    }
    handFocus.current = byKeyboard;
    setMoves(null);
    setNotice(null);
    setProblem(null);
    setEditing(false);
  };

  // Never in edit mode: a move made on part of the board would be saved as the whole of it.
  const board = state?.board;
  // Apps leaves out what has no page to open.
  const apps = useMemo<AppState | null>(() => {
    const from = editing ? arranged : state;
    return from && { ...from, board: { ...from.board, sections: openable(from.board.sections, state?.board.sections) } };
  }, [editing, arranged, state]);
  const shown = view === 'hosts' ? board : apps?.board;
  const found = useMemo(() => (shown && !editing ? searchBoard(shown, query) : null), [shown, editing, query]);

  const enterOpens = useEnterTarget(found && !narrow ? query : null);

  const close = useCallback(() => setForm(null), []);

  if (!state) return <div className="topbar" />;

  const sections = state.board.sections.map((s) => s.name);
  const hosts = state.board.hosts ?? [];
  const total = shown!.sections.reduce((n, s) => n + s.services.length, 0);
  // Found nowhere in Apps, but there in Hosts.
  const inHosts = view !== 'hosts' && found?.size === 0 && !!searchBoard(state.board, query)?.size;
  let hint: string | null = null;
  if (problem) hint = problem;
  else if (editing && notice) hint = notice;
  else if (editing && view === 'hosts') hint = 'Drag to move, click to edit. Moving a tile to another host changes its Runs on.';
  else if (editing) hint = 'Drag to move, click to edit';

  const hintLine = lost !== null ? (
    <span className="hint" role="status">
      Lost touch with HomeLabHome. {/* not read out again each minute */}
      <span aria-hidden="true">Last updated {lost}. </span>
      Reconnecting…
    </span>
  ) : hint && (
    <span className={problem ? 'hint' : editing && notice ? 'hint edit-hint notice' : 'hint edit-hint'} role="status" title={hint}>
      {hint}
    </span>
  );

  const add = () => setForm({ mode: 'add' });
  const rename = () => setForm({ mode: 'rename' });
  const manageHosts = () => setForm({ mode: 'hosts', start: { mode: 'list' } });

  // Services, not the tiles their agents have in the Hosts view.
  const foundCount = found ? shown!.sections.reduce((n, s) => n + s.services.filter((v) => found.has(v.id)).length, 0) : total;

  const showView = (v: View) => {
    setNotice(null);
    setView(v);
    saveView(v);
  };
  const viewSwitch = <ViewSwitch view={view} onChange={showView} />;

  const search = !empty && !editing && <SearchField query={query} onChange={setQuery} found={foundCount} total={total} narrow={narrow} enterOpens={enterOpens} onEnter={openEnterTarget} />;

  return (
    <>
      <header className={`topbar${editing ? ' editing' : ''}`}>
        {/* The two ends share the room evenly, which keeps the search in the middle of the window. */}
        <div className="bar-start">
          <div className="brand">
            <BrandMark />
          </div>
          <h1>
            {editing ? (
              <button type="button" ref={nameButton} className="board-name" title="Rename the board" onClick={rename}>
                <span>{state.board.name}</span>
                <span className="visually-hidden">, rename the board</span>
                <PenIcon size={15} color="var(--primary)" />
              </button>
            ) : (
              state.board.name
            )}
          </h1>
          {/* What changes the board, beside its name. The windows save as they go; moves wait for Done. */}
          {editing && (
            <>
              <span className="bar-line" aria-hidden="true" />
              <button type="button" className="btn btn-add" title="Add a service" onClick={add}>
                <PlusIcon />
                <span className="btn-label">Add service</span>
              </button>
              <button type="button" className="btn btn-bar" title="Manage hosts" onClick={manageHosts}>
                <HostIcon />
                <span className="btn-label">Manage hosts</span>
              </button>
              {(view !== 'hosts' || hosts.length > 0) && (
                <button
                  type="button"
                  className="btn btn-bar"
                  disabled={saving}
                  title={`Optimize layout: rearranges the cards and tiles to fill this window with the least blank space. Every service stays ${view === 'hosts' ? 'on its host' : 'in its section'}.`}
                  onClick={optimize}
                >
                  <LayoutIcon />
                  <span className="btn-label">Optimize layout</span>
                </button>
              )}
              <div className="spacer" />
            </>
          )}
          {hintLine || (!editing && !narrow && !empty && <span className="hint">{VIEW_NOTE[view]}</span>)}
        </div>
        {!narrow && search}
        <div className="bar-end">
          <div className="spacer" />
          {!narrow && !empty && !editing && (
            <button type="button" ref={editButton} className="btn btn-bar" title="Edit board" onClick={startEditing}>
              <PenIcon />
              <span className="btn-label">Edit board</span>
            </button>
          )}
          {!narrow && viewSwitch}
          {/* The way out, at the far end. */}
          {editing && (
            <>
              <span className="bar-line" aria-hidden="true" />
              <button
                type="button"
                className="btn btn-bar"
                disabled={!unsaved || saving}
                title="Undo moves: puts moved tiles, sections and hosts back. Anything else is already saved, and stays."
                onClick={undoMoves}
              >
                <UndoIcon />
                <span className="btn-label">Undo moves</span>
              </button>
              <button type="button" ref={doneButton} className="btn btn-done" disabled={saving} onClick={finishEditing}>
                Done
              </button>
            </>
          )}
          {/* Gone while editing: it makes room, and keeps Restore away from moves not saved yet. */}
          {!editing && (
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
              board={narrow || empty ? { onAdd: add, onRename: rename, onHosts: manageHosts } : undefined}
              onRestore={() => setForm({ mode: 'restore' })}
            />
          )}
        </div>
      </header>

      {/* On a phone the switch and the search are the page's first rows, and scroll away with it. */}
      {narrow && (
        <div className="switch-row">
          {viewSwitch}
          {!empty && <p className="view-note">{VIEW_NOTE[view]}</p>}
          {search}
        </div>
      )}

      {/* Always there, if empty: the board measures its room by what stands above it (useBoardRoom.ts). */}
      <div>
        {state.demo && (
          <DemoNote
            onClear={async () => {
              const cleared = await api.clearDemo();
              setMoves(null);
              setNotice(null);
              setEditing(false);
              setQuery('');
              setState(cleared);
            }}
          />
        )}
      </div>

      <SearchQuery value={found ? query : ''}>
        {empty ? (
          <div className="empty">
            <h2>Nothing on the board yet</h2>
            <p>Add a service: a name and an address are enough. HomeLabHome finds its logo and checks whether it is up.</p>
            <button type="button" className="btn btn-add" onClick={add}>
              <PlusIcon />
              Add service
            </button>
          </div>
        ) : view === 'hosts' && !hosts.length && total === openable(state.board.sections).reduce((n, s) => n + s.services.length, 0) ? (
          <div className="no-hosts">
            <h2>No hosts yet</h2>
            <p>A host is a machine your services run on. Add one with its IP address, and the services at that address move into it.</p>
            <button type="button" className="foot-btn foot-save" onClick={() => setForm({ mode: 'hosts', start: { mode: 'add' } })}>
              Add a host
            </button>
          </div>
        ) : found?.size === 0 ? (
          <div className="no-hosts">
            <h2>
              Nothing {inHosts ? 'in Apps ' : ''}matches “{query.trim()}”
            </h2>
            <p>{inHosts ? "It has no page to open, so it's in Hosts." : 'Search looks at names, sections, hosts, IPs and addresses.'}</p>
            {inHosts && (
              <button type="button" className="foot-btn foot-save" onClick={() => showView('hosts')}>
                Show it in Hosts
              </button>
            )}
            <button type="button" className="btn-quiet" onClick={() => setQuery('')}>
              Clear search
            </button>
          </div>
        ) : view !== 'hosts' && !total ? (
          <div className="no-hosts">
            <h2>Nothing to open yet</h2>
            <p>Apps shows what has a page to open. Everything on this board so far is in Hosts.</p>
            <button type="button" className="foot-btn foot-save" onClick={() => showView('hosts')}>
              Show Hosts
            </button>
          </div>
        ) : view === 'hosts' ? (
          <HostsBoard
            state={editing ? arranged! : state}
            editing={editing}
            onMove={move}
            roomRef={room}
            found={found}
            integrations={integrations}
            onEdit={(service, section) => setForm({ mode: 'edit', service, section })}
            onEditHost={(name) => setForm({ mode: 'hosts', start: { mode: 'edit', name } })}
          />
        ) : (
          <Board
            state={apps!}
            editing={editing}
            found={found}
            integrations={integrations}
            onEdit={(service, section) => setForm({ mode: 'edit', service, section })}
            onRenameSection={(name) => setForm({ mode: 'rename-section', name })}
            onReorder={(sections) => move({ sections: withUnopened(sections, arranged!.board.sections) })}
            roomRef={room}
          />
        )}
      </SearchQuery>

      {form?.mode === 'restore' && (
        <RestoreWindow
          onClose={close}
          onRestored={(s) => {
            // Another board: moves made on the old one mean nothing on it.
            setMoves(null);
            setNotice(null);
            setEditing(false);
            setState(s);
          }}
        />
      )}

      {form?.mode === 'rename' && (
        <RenameWindow
          heading="Rename the board"
          name={state.board.name}
          help={
            <>
              Shown in the top bar and the browser tab. It is the <span className="mono">name:</span> line in services.yaml.
            </>
          }
          onClose={close}
          onSave={async (name) => setState(await api.rename(name))}
        />
      )}

      {form?.mode === 'rename-section' && (
        <RenameWindow
          heading="Rename the section"
          name={form.name}
          help="Its services stay in it."
          onClose={close}
          onSave={async (name) => {
            const saved = await api.renameSection(form.name, name);
            setState(saved);
            setMoves((m) => m && { base: withSectionRenamed(m.base, form.name, name), board: withSectionRenamed(m.board, form.name, name) });
          }}
        />
      )}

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
