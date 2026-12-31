import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { automaticPlace, hostDrop, hostnameOf, hostRows, hostSub, moveHost, placeName, placeOf, stepHost, withAgents, withinHost, type HostDrop, type Place } from '../../shared/hosts';
import type { AppState, Host, HostInput, ServiceView } from '../../shared/types';
import { AGENT } from '../agents';
import { api } from '../api';
import { CloseIcon, GripIcon, PenIcon, PlusIcon } from './icons';
import { Modal } from './Modal';

/** Which of the window's screens is open: the list, or a host's form. */
export type HostsScreen = { mode: 'list' } | { mode: 'add' } | { mode: 'edit'; name: string };

interface Props {
  hosts: Host[];
  services: ServiceView[];
  /** Where to open. Opened on a form, saving or cancelling it closes the window. */
  start: HostsScreen;
  onClose: () => void;
  onChanged: (state: AppState) => void;
}

const count = (n: number) => `${n} ${n === 1 ? 'service' : 'services'}`;

/** The hosts (HostsWindow): list and reorder them, add, edit and remove them, and tick what runs on each. */
export function HostsWindow({ hosts, services, start, onClose, onChanged }: Props) {
  const [screen, setScreen] = useState<HostsScreen>(start);
  const [changed, setChanged] = useState(false);
  const editing = screen.mode === 'edit' ? hosts.find((h) => h.name === screen.name) : undefined;
  const done = useCallback(() => (start.mode === 'list' ? setScreen({ mode: 'list' }) : onClose()), [start.mode, onClose]);
  const heading = screen.mode === 'list' ? 'Hosts' : screen.mode === 'add' ? 'Add a host' : `Edit ${screen.name}`;

  return (
    <Modal onClose={onClose} changed={changed}>
      <div className="window hosts-window" role="dialog" aria-modal="true" aria-labelledby="hosts-heading">
        <div className="window-head">
          <h2 id="hosts-heading">{heading}</h2>
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        {screen.mode === 'list' ? (
          <HostList hosts={hosts} services={services} onOpen={(name) => setScreen({ mode: 'edit', name })} onAdd={() => setScreen({ mode: 'add' })} onClose={onClose} onChanged={onChanged} />
        ) : (
          <HostForm key={screen.mode === 'edit' ? screen.name : ''} host={editing} gone={screen.mode === 'edit' && !editing} hosts={hosts} services={services} onDone={done} onChanged={onChanged} onTyped={setChanged} />
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- the list

interface ListProps extends Omit<Props, 'start'> {
  onOpen: (name: string) => void;
  onAdd: () => void;
}

function HostList({ hosts: saved, services, onOpen, onAdd, onClose, onChanged }: ListProps) {
  // The new order shows at once; the saved one takes over when the last change is back.
  const [draft, setDraft] = useState<Host[] | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<HostDrop | null>(null);
  const [announce, setAnnounce] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const requests = useRef(0);
  const stopDrag = useRef<(() => void) | null>(null);
  const hosts = draft ?? saved;
  const rows = hostRows(hosts);

  useEffect(() => {
    addRef.current?.focus();
    return () => stopDrag.current?.();
  }, []);

  const reorder = (name: string, next: Host[]) => {
    if (next === hosts) return;
    setDraft(next);
    setProblem(null);
    const row = hostRows(next).find((r) => r.host.name === name)!;
    const beside = hostRows(next).filter((r) => r.parent === row.parent);
    setAnnounce(`${name} moved to ${beside.indexOf(beside.find((r) => r.host.name === name)!) + 1} of ${beside.length}${row.parent ? ` in ${row.parent}` : ''}.`);
    const request = ++requests.current;
    api
      .orderHosts(next.map((h) => h.name))
      .then(onChanged, (e) => setProblem((e as Error).message))
      .finally(() => request === requests.current && setDraft(null));
  };

  // Pointer events rather than HTML drag and drop, so the grip works under a finger too.
  const startDrag = (e: ReactPointerEvent, name: string) => {
    if (e.button !== 0) return;
    let landing: HostDrop | null = null;
    setDrag(name);
    const move = (ev: PointerEvent) => {
      const body = bodyRef.current?.getBoundingClientRect();
      if (body && ev.clientY < body.top + 36) bodyRef.current!.scrollTop -= 10;
      if (body && ev.clientY > body.bottom - 36) bodyRef.current!.scrollTop += 10;
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-host]');
      if (!row) return;
      const r = row.getBoundingClientRect();
      const next = hostDrop(hosts, name, row.dataset.host!, ev.clientY > r.top + r.height / 2);
      landing = next && moveHost(hosts, name, next) !== hosts ? next : null;
      setDrop(landing);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      stopDrag.current = null;
      setDrag(null);
      setDrop(null);
    };
    const up = () => {
      stop();
      if (landing) reorder(name, moveHost(hosts, name, landing));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    stopDrag.current = stop;
  };

  const onKey = (e: KeyboardEvent, name: string) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    reorder(name, stepHost(hosts, name, e.key === 'ArrowUp' ? -1 : 1));
  };

  // After a host with boxes means after the last of them, so the bar is drawn there.
  const mark = drop && (drop.after ? rows.filter((r) => r.path.includes(drop.target)).at(-1)!.host.name : drop.target);

  return (
    <>
      <div className="window-body stack" ref={bodyRef}>
        <p className="lede">
          {rows.length
            ? 'The machines your services run on, and the boxes inside them. Drag to reorder.'
            : 'A host is a machine your services run on. Add one with its IP address, and the services at that address move into it.'}
        </p>
        <p className="visually-hidden" aria-live="polite">
          {announce}
        </p>
        <span id="host-grip-help" hidden>
          Press the up or down arrow to move it.
        </span>
        {rows.length > 0 && (
          <ul className="host-list">
            {rows.map(({ host, depth, path }) => {
              const here = withAgents(services, hosts).filter((s) => placeName(placeOf(s, hosts)) === host.name && placeOf(s, hosts).at === 'host').length;
              const landing = mark === host.name ? ` drop-${drop!.after ? 'after' : 'before'}` : '';
              return (
                <li key={host.name} data-host={host.name} className={`host-item depth-${Math.min(depth, 2)}${drag && path.includes(drag) ? ' moving' : ''}${landing}`} style={{ marginLeft: depth * 26 }}>
                  <button
                    type="button"
                    className="host-grip"
                    aria-label={`Move ${host.name}`}
                    aria-describedby="host-grip-help"
                    title="Drag, or press the up or down arrow"
                    onPointerDown={(e) => startDrag(e, host.name)}
                    onKeyDown={(e) => onKey(e, host.name)}
                  >
                    <GripIcon />
                  </button>
                  <button type="button" className="host-open" aria-label={`Edit ${host.name}, ${count(here)}`} onClick={() => onOpen(host.name)}>
                    <span className="name">{host.name}</span>
                    <span className="mono sub">{hostSub(host)}</span>
                    <span className="runs">{count(here)}</span>
                    <PenIcon size={13} color="var(--primary)" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="window-foot">
        <button type="button" ref={addRef} className="foot-btn foot-another with-icon" onClick={onAdd}>
          <PlusIcon />
          Add a host
        </button>
        {problem && (
          <span className="problem" role="alert">
            {problem}
          </span>
        )}
        <div className="grow" />
        <button type="button" className="foot-btn foot-save" onClick={onClose}>
          Done
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- one host's form

interface FormProps extends Omit<Props, 'start' | 'onClose'> {
  /** The host being edited; absent to add one. */
  host?: Host;
  /** It was being edited, and has since been renamed or removed somewhere else. */
  gone: boolean;
  onDone: () => void;
  /** Told whether anything in it differs from what is saved. */
  onTyped: (changed: boolean) => void;
}

/** Stands for a host being added, among the names of the ones there are. */
const NEW_HOST = '\u0000new';

export interface Pick {
  /** Whether the box is ticked. */
  here: boolean;
  /** Where it is instead, or what unticking it does. */
  where: string;
  /** Unticked, but its address puts it straight back. */
  returns: boolean;
}

/**
 * One row of What runs here. `hosts` has this host as the form has it now, under its saved
 * name, so an address typed above ticks the services at it. `flip` is the box as clicked,
 * if it was.
 */
export function pickOf(svc: ServiceView, hosts: Host[], name: string, flip: boolean | undefined): Pick {
  const isHere = (p: Place) => p.at === 'host' && p.name === name;
  const place = placeOf(svc, hosts);
  const here = flip ?? isHere(place);
  if (here) return { here, where: '', returns: false };
  // Its agent here is the service form's to change; the tick is for the service itself.
  const agent = svc.also?.find((a) => a.host === name);
  if (!isHere(place)) return { here, where: agent ? `${placeName(place)}, ${agent.as ?? AGENT} here` : placeName(place), returns: false };
  const returns = isHere(automaticPlace(svc, hosts));
  return { here, where: returns ? '' : 'Automatic', returns };
}

function HostForm({ host, gone, hosts, services, onDone, onChanged, onTyped }: FormProps) {
  const [name, setName] = useState(host?.name ?? '');
  const [inside, setInside] = useState(host ? (hostRows(hosts).find((r) => r.host.name === host.name)?.parent ?? '') : '');
  const [address, setAddress] = useState(host?.address ?? '');
  const [detail, setDetail] = useState(host?.detail ?? '');
  const [flips, setFlips] = useState<Record<string, boolean>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [addressProblem, setAddressProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removeArmed, setRemoveArmed] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);

  const typed = JSON.stringify([name, inside, address, detail, flips]);
  const [opened] = useState(typed);
  useEffect(() => {
    onTyped(typed !== opened);
    return () => onTyped(false);
  }, [onTyped, typed, opened]);

  const self = host?.name ?? NEW_HOST;
  const draft: Host = { name: self, address: address.trim() || undefined };
  const placed = host ? hosts.map((h) => (h.name === self ? { ...h, address: draft.address } : h)) : [...hosts, draft];
  const cannotHold = host ? withinHost(hosts, host.name) : new Set<string>();
  const at = hostnameOf(address);
  const twin = at ? hosts.find((h) => h.name !== self && hostnameOf(h.address) === at) : undefined;

  // Saved like this it would be nowhere to be seen, so that is said before it is.
  const unseen = !host && !!name.trim() && !address.trim() && !services.some((svc) => pickOf(svc, placed, self, flips[svc.id]).here);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setProblem(null);
    setAddressProblem(null);
    if (!name.trim()) return setProblem('Give it a name.');
    const input: HostInput = { name, address, detail, in: inside || undefined, tick: [], untick: [] };
    for (const svc of services) {
      const flip = flips[svc.id];
      const isHere = pickOf(svc, placed, self, undefined).here;
      if (flip === true && !isHere) input.tick!.push(svc.id);
      if (flip === false && svc.host === self) input.untick!.push(svc.id);
    }
    setSaving(true);
    try {
      onChanged(host ? await api.updateHost(host.name, input) : await api.addHost(input));
      onDone();
    } catch (err) {
      const msg = (err as Error).message;
      if (/not an IP address/.test(msg)) setAddressProblem(msg);
      else setProblem(msg);
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removeArmed) return setRemoveArmed(true);
    setSaving(true);
    try {
      onChanged(await api.removeHost(host!.name));
      onDone();
    } catch (err) {
      setProblem((err as Error).message);
      setSaving(false);
    }
  };

  if (gone && !saving) {
    return (
      <>
        <div className="window-body stack">
          <p className="lede">This host is no longer there. It was renamed or removed somewhere else.</p>
        </div>
        <div className="window-foot">
          <div className="grow" />
          <button type="button" className="foot-btn foot-save" onClick={onDone}>
            OK
          </button>
        </div>
      </>
    );
  }

  return (
    <form className="host-form" onSubmit={save}>
      <div className="window-body stack">
        <div className="pair">
          <div className="field">
            <label htmlFor="h-name">Name</label>
            <input id="h-name" ref={nameRef} className="input" type="text" value={name} placeholder="NAS" maxLength={Math.max(60, host?.name.length ?? 0)} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            <span className="help">What you call it.</span>
          </div>
          <div className="field">
            <label htmlFor="h-address">IP address (optional)</label>
            <input
              id="h-address"
              className="input"
              type="text"
              inputMode="url"
              value={address}
              placeholder="192.0.2.10"
              autoComplete="off"
              autoCapitalize="none"
              aria-invalid={!!addressProblem}
              aria-describedby="h-address-help"
              onChange={(e) => setAddress(e.target.value)}
            />
            <span id="h-address-help" className={addressProblem ? 'error' : 'help'}>
              {addressProblem ?? (twin ? `${twin.name} has this address too. Services at it go to whichever is higher in the list.` : 'Services at this address go here by themselves.')}
            </span>
          </div>
        </div>
        <div className="pair">
          <div className="field">
            <label htmlFor="h-in">Inside</label>
            <select id="h-in" className="input" value={inside} onChange={(e) => setInside(e.target.value)}>
              <option value="">Nothing, it is a machine</option>
              {hostRows(hosts)
                .filter((r) => !cannotHold.has(r.host.name))
                .map((r) => (
                  <option key={r.host.name} value={r.host.name}>
                    {r.host.name}
                  </option>
                ))}
            </select>
            <span className="help">Pick a host to draw this as a box within it.</span>
          </div>
          <div className="field">
            <label htmlFor="h-detail">Detail (optional)</label>
            <input id="h-detail" className="input" type="text" value={detail} placeholder="Raspberry Pi 4B" autoComplete="off" onChange={(e) => setDetail(e.target.value)} />
            <span className="help">Shown beside the address.</span>
          </div>
        </div>
        {services.length > 0 && (
          <fieldset className="picks">
            <legend>What runs here</legend>
            <div>
              {services.map((svc) => {
                const p = pickOf(svc, placed, self, flips[svc.id]);
                return (
                  <label key={svc.id} className={p.here ? 'here' : undefined}>
                    <input type="checkbox" checked={p.here} onChange={() => setFlips({ ...flips, [svc.id]: !p.here })} />
                    <span className="name">{svc.name}</span>
                    {p.where && <span className="where">{p.where}</span>}
                    {p.returns && <span className="returns">Its address puts it back here</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        {unseen && <p className="unseen">Hosts only shows a machine once something runs on it. Give this one its IP address, or tick what runs here.</p>}
      </div>
      <div className="window-foot">
        {host && (
          <>
            <button type="button" className="foot-btn foot-remove" onClick={remove} disabled={saving} onBlur={() => setRemoveArmed(false)}>
              {removeArmed ? 'Click again to remove' : 'Remove host'}
            </button>
            {!problem && <span className="foot-note">Its services stay on the board.</span>}
          </>
        )}
        {problem && (
          <span className="problem" role="alert">
            {problem}
          </span>
        )}
        <div className="grow" />
        <button type="button" className="foot-btn foot-cancel" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="foot-btn foot-save" disabled={saving}>
          Save
        </button>
      </div>
    </form>
  );
}
