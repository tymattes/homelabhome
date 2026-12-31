import { useEffect, useRef, useState, type FormEvent } from 'react';
import { automaticPlace, hostRows, placeName, placeOf } from '../../shared/hosts';
import type { IntegrationDefinition, TestResult } from '../../shared/integration';
import { hostOf, isLoopback, liveAddress, savedAt } from '../../shared/reach';
import type { AlsoOn, AppState, Host, ResolvedLogo, ServiceInput, ServiceKind, ServiceView, Status } from '../../shared/types';
import { api } from '../api';
import { AlsoRunsOn } from './AlsoRunsOn';
import { BoltIcon, CloseIcon } from './icons';
import { LogoPicker } from './LogoPicker';
import { Modal } from './Modal';
import { NO_PAGE, Tile } from './Tile';

interface Props {
  /** The service being edited; absent to add one. */
  service?: ServiceView;
  section?: string;
  sections: string[];
  hosts?: Host[];
  integrations: IntegrationDefinition[];
  status: Status;
  onClose: () => void;
  onSaved: (state: AppState) => void;
}

const NEW_SECTION = '\u0000new';

/** The form's choice of what a service is, in the order it offers them. */
export const KIND_CHOICES: { kind: ServiceKind; title: string; help: string }[] = [
  { kind: 'tracked', title: 'Tracked', help: 'HomeLabHome requests the address once a minute. Any reply counts as up.' },
  { kind: 'shut-down', title: 'Stopped', help: "On your network but off on purpose. It isn't checked, and the tile says it is stopped." },
  { kind: 'external', title: 'External', help: "Lives off your network: a cloud service or a website. It isn't checked, and the tile says it is external." },
];

/**
 * What the form's tile preview shows. A tracked service being edited keeps its own result
 * while its addresses are unchanged; a new or re-addressed one is up once the app there has replied
 * to the form, and until then still to be checked.
 */
export function previewStatusFor(kind: ServiceKind, saved: { url: string; direct?: string } | undefined, url: string, status: Status, direct = '', replied = false): Status {
  if (kind !== 'tracked') return kind;
  return saved && url === saved.url && direct === (saved.direct ?? '') ? status : replied ? 'up' : 'checking';
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function ServiceForm({ service, section, sections, hosts = [], integrations, status, onClose, onSaved }: Props) {
  const isEdit = !!service;
  const [name, setName] = useState(service?.name ?? '');
  const [url, setUrl] = useState(service?.url ?? '');
  const [direct, setDirect] = useState(service?.direct ?? '');
  const [icon, setIcon] = useState(service?.icon ?? '');
  const [iconTouched, setIconTouched] = useState(isEdit);
  const [logo, setLogo] = useState(service?.logo ?? '');
  const [kind, setKind] = useState<ServiceKind>(service?.kind ?? 'tracked');
  const [noPage, setNoPage] = useState(service?.page === false);
  const [sectionName, setSectionName] = useState(section ?? sections[0] ?? NEW_SECTION);
  // On an empty board there is none to pick, so one is offered: a name and an address are enough.
  const [newSection, setNewSection] = useState(sections.length ? '' : 'Services');
  const [host, setHost] = useState(service?.host ?? '');
  const [also, setAlso] = useState<AlsoOn[]>(service?.also ?? []);
  const [resolved, setResolved] = useState<ResolvedLogo | null>(service?.resolvedLogo ?? null);
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [urlProblem, setUrlProblem] = useState<string | null>(null);
  const [directProblem, setDirectProblem] = useState<string | null>(null);
  const [sectionProblem, setSectionProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [more, setMore] = useState(kind !== 'tracked' || noPage || also.length > 0);
  const [removeArmed, setRemoveArmed] = useState(false);
  const [uploadProblem, setUploadProblem] = useState<string | null>(null);

  // Live data is offered for the app that answers at the address (server/detect.ts), whatever
  // the service is called. `manual` is the way round for an app that can't be recognised: null
  // until it is asked for, then the app picked. The server checks either one on save.
  const saved = service?.integration;
  const [disconnected, setDisconnected] = useState(false);
  const [manual, setManual] = useState<string | null>(null);
  const [detected, setDetected] = useState<{ address: string; id: string | null; replied: boolean } | null>(null);
  // The address live data is read from, worked out as the server does.
  const liveAt = liveAddress({ url, direct });
  const askAt = useDebounced(liveAt, 500);
  const answer = detected?.address === liveAt ? detected : null;
  const remembered = service && liveAt === liveAddress(service) ? service.app : undefined;
  const type = saved && !disconnected ? saved.type : (answer?.id ?? remembered ?? manual ?? '');
  const integ = integrations.find((m) => m.id === type);
  const isSaved = !!integ && !disconnected && saved?.type === integ.id;
  // The server sends a saved key only to an address the service already has.
  const keyStays = isSaved && savedAt(service!, liveAt);
  // Kept with the app they were typed for, so one app's key is never handed to another.
  const [typed, setTyped] = useState<{ type: string; fields: Record<string, string> }>({ type: saved?.type ?? '', fields: saved?.fields ?? {} });
  const fields = typed.type === type ? typed.fields : {};
  // An app with no fields has nothing to type that would say yes to live data, so it is ticked, for that app.
  const [wanted, setWanted] = useState('');
  const [test, setTest] = useState<TestResult | 'testing' | null>(null);

  // What was typed or picked, not what was found for them: against the form as it was opened.
  const form = JSON.stringify([name, url, direct, iconTouched && icon, logo, kind, noPage, sectionName, newSection, host, also, fields, wanted, manual, disconnected]);
  const opened = useRef<string | null>(null);
  opened.current ??= form;

  const nameRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);

  // A result, or a save refused over one, is about one app at one address with these fields.
  useEffect(() => {
    setTest(null);
    setProblem(null);
  }, [type, liveAt, typed]);

  // Ask the app at the address what it is. A stopped service has nothing to ask.
  useEffect(() => {
    if (!askAt || kind === 'shut-down') return;
    let live = true;
    api
      .detectIntegration(askAt)
      .then((a) => live && setDetected({ address: askAt, ...a }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [askAt, kind]);

  // The logo name fills itself in from the name until it is typed over.
  const debouncedName = useDebounced(name, 250);
  useEffect(() => {
    if (iconTouched) return;
    let live = true;
    api.guessIcon(debouncedName).then((g) => live && setIcon(g ?? ''));
    return () => {
      live = false;
    };
  }, [debouncedName, iconTouched]);

  // What the preview tile shows. Looking it up here also caches it for the save.
  // As text, so that it only changes when what is typed does.
  const lookup = useDebounced(JSON.stringify({ name, icon, url }), 400);
  useEffect(() => {
    if (logo) return;
    let live = true;
    setLooking(true);
    api
      .resolveLogo(JSON.parse(lookup))
      .then((r) => live && setResolved(r))
      .catch(() => live && setResolved({ src: null, source: 'monogram' }))
      .finally(() => live && setLooking(false));
    return () => {
      live = false;
    };
  }, [lookup, logo]);

  const shown: ResolvedLogo = logo ? { src: `/logos/${logo}`, source: 'upload' } : (resolved ?? { src: null, source: 'monogram' });

  let logoHint: string;
  if (logo) logoHint = 'Your uploaded image. Remove it to go back to the logo found for you.';
  else if (looking && !resolved) logoHint = 'Looking for a logo…';
  else if (shown.source === 'dashboard-icons' && iconTouched) logoHint = `${shown.icon ?? icon}, from the dashboard-icons set.`;
  else if (shown.source === 'dashboard-icons') logoHint = `Found for you: ${shown.icon ?? icon} from the dashboard-icons set, matched on the name. Change it only if it picked the wrong one.`;
  else if (shown.source === 'app') logoHint = `Found for you: the icon ${hostOf(url)} serves itself. Type a dashboard-icons name to use one of those instead.`;
  else logoHint = 'No logo found yet, so the tile shows its initials. Type a dashboard-icons name, or upload an image.';

  const upload = async (file: File) => {
    setUploadProblem(null);
    try {
      const r = await api.upload(file);
      setLogo(r.logo);
    } catch (e) {
      setUploadProblem((e as Error).message);
    }
  };

  const runTest = async () => {
    if (!integ) return;
    setTest('testing');
    try {
      setTest(await api.testIntegration(integ.id, { url: liveAt, fields, serviceId: service?.id }));
    } catch (e) {
      setTest({ ok: false, error: (e as Error).message });
    }
  };

  const input = (): ServiceInput => {
    const sectionValue = sectionName === NEW_SECTION ? newSection.trim() : sectionName;
    const out: ServiceInput = { name: name.trim(), url: url.trim(), direct: direct.trim() || undefined, icon: icon.trim() || undefined, logo: logo || undefined, kind, page: !noPage, section: sectionValue, host: host || undefined, also };
    // Leaving the fields empty, or the box unticked, keeps a plain tile.
    if (integ && !(saved && disconnected)) {
      const filled = !integ.fields.length ? isSaved || wanted === type : integ.fields.some((f) => fields[f.id]?.trim() || (isSaved && saved?.saved.includes(f.id)));
      if (filled) out.integration = { type: integ.id, fields };
    }
    return out;
  };

  const save = async (another: boolean) => {
    setProblem(null);
    setUrlProblem(null);
    setDirectProblem(null);
    setSectionProblem(null);
    if (!name.trim()) return setProblem('Give it a name.');
    if (!url.trim() && !noPage) return setUrlProblem('An address is needed: it is what the tile opens.');
    if (sectionName === NEW_SECTION && !newSection.trim() && !noPage) {
      setSectionProblem('Name the new section.');
      return sectionRef.current?.focus();
    }
    if (also.some((a) => !a.host)) {
      setMore(true);
      return setProblem('Pick the other host it runs on, or remove that line.');
    }
    setSaving(true);
    try {
      const body = input();
      const state = isEdit ? await api.updateService(service!.id, body) : await api.addService(body);
      onSaved(state);
      if (another) {
        setName('');
        setUrl('');
        setDirect('');
        setIcon('');
        setIconTouched(false);
        setLogo('');
        setKind('tracked');
        setNoPage(false);
        setHost('');
        setAlso([]);
        setMore(false);
        setResolved(null);
        setTyped({ type: '', fields: {} });
        setWanted('');
        setManual(null);
        setDetected(null);
        if (sectionName === NEW_SECTION) {
          setSectionName(body.section || 'Services');
          setNewSection('');
        }
        opened.current = null;
        nameRef.current?.focus();
      } else onClose();
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.startsWith('Not saved.')) setProblem(msg);
      else if (/secondary address/i.test(msg)) setDirectProblem(msg);
      else if (/address/i.test(msg)) setUrlProblem(msg);
      else setProblem(msg);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removeArmed) return setRemoveArmed(true);
    setSaving(true);
    try {
      onSaved(await api.removeService(service!.id));
      onClose();
    } catch (e) {
      setProblem((e as Error).message);
      setSaving(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save(false);
  };

  const nothingToCheck = noPage && kind === 'tracked' && !url.trim() && !direct.trim();
  const previewStatus = nothingToCheck ? 'unchecked' : previewStatusFor(kind, service, url, status, direct, !!answer?.replied);
  // Said under the address itself, where it can still be put right. Neither stops a save.
  const silent = !!answer && !answer.replied && !integ && manual === null && kind === 'tracked';
  const warningAt = (address: string): string | null => {
    if (isLoopback(address)) return `With “${hostOf(address)}”, HomeLabHome looks inside its own container, not on your server. Use the server's IP address, such as http://192.0.2.10:8096.`;
    return silent && address.trim() === liveAt ? 'Nothing answers at this address yet. You can save it anyway: HomeLabHome keeps checking.' : null;
  };
  const shownName = name.trim() || 'This service';
  const automatic = placeName(automaticPlace({ kind, url, direct }, hosts));
  const sectionOptions = [...new Set([...sections, ...(section ? [section] : [])])];

  return (
    <Modal onClose={onClose} changed={form !== opened.current}>
      <form className="window" role="dialog" aria-modal="true" aria-labelledby="form-heading" onSubmit={onSubmit}>
        <div className="window-head">
          <h2 id="form-heading">{isEdit ? `Edit ${service!.name}` : 'Add a service'}</h2>
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="window-body">
          <div className="fields">
            <div className="field">
              <label htmlFor="f-name">Name</label>
              <input id="f-name" ref={nameRef} className="input" type="text" value={name} placeholder="What you call it" onChange={(e) => setName(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="f-url">{noPage ? 'Address (optional)' : 'Address'}</label>
              <input
                id="f-url"
                className="input mono"
                type="text"
                inputMode="url"
                value={url}
                placeholder="http://192.0.2.10:8096"
                aria-invalid={!!urlProblem}
                aria-describedby="f-url-help"
                onChange={(e) => setUrl(e.target.value)}
              />
              {urlProblem ? <span id="f-url-help" className="error">{urlProblem}</span> : warningAt(url) ? <span id="f-url-help" className="warn">{warningAt(url)}</span> : <span id="f-url-help" className="help">{!noPage ? 'Clicking the tile opens this.' : kind === 'tracked' ? 'HomeLabHome checks this: a web address, or a port as tcp://192.0.2.10:9000. Left empty, its tile says “not checked”.' : 'Nothing opens this, or checks it.'}</span>}
            </div>

            <div className="field">
              <label htmlFor="f-direct">Secondary address (optional)</label>
              <input
                id="f-direct"
                className="input mono"
                type="text"
                inputMode="url"
                value={direct}
                placeholder="http://192.0.2.10:8096"
                aria-invalid={!!directProblem}
                aria-describedby="f-direct-help"
                onChange={(e) => setDirect(e.target.value)}
              />
              <span id="f-direct-help" className={directProblem ? 'error' : warningAt(direct) ? 'warn' : 'help'}>
                {directProblem ?? warningAt(direct) ?? `Another way to reach the same app, such as its IP and port. ${noPage ? 'It is up if either answers.' : "The tile opens it when the address above doesn't answer."}`}
              </span>
            </div>

            {/* Live data, for an app with an integration. Its fields come from the module's own definition. Beside the address it was found at: at the end of the form nobody saw it. */}
            {saved && disconnected ? (
              <p className="live-line">
                Live data is disconnected when you save.{' '}
                <button type="button" className="link" onClick={() => setDisconnected(false)}>
                  Keep it
                </button>
              </p>
            ) : integ || manual !== null ? (
              <div className="live">
                <div className="live-head">
                  <BoltIcon />
                  <span className="title">{integ && type !== manual ? `Live data from ${integ.name}` : 'Live data'}</span>
                  {type === manual && (
                    <>
                      <label htmlFor="f-type">App</label>
                      <select id="f-type" value={manual} onChange={(e) => setManual(e.target.value)}>
                        <option value="">Pick the app…</option>
                        {integrations.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
                {integ ? (
                  <>
                    <p>
                      {!isSaved && type !== manual && `Found ${integ.name} at this address. `}
                      {isSaved ? 'Connected.' : integ.pitch} The tile {isSaved ? 'is' : 'becomes'} two columns wide{integ.tile.size === 'large' ? ' and two rows tall' : ''}.
                      {type === manual && ` It only connects if the app accepts this and says it is ${integ.name}.`}
                    </p>
                    {integ.fields.map((f) => {
                      const has = isSaved && saved!.saved.includes(f.id);
                      const kept = has && keyStays;
                      return (
                        <div className="field" key={f.id}>
                          <label htmlFor={`f-int-${f.id}`}>{f.label}</label>
                          <input
                            id={`f-int-${f.id}`}
                            className="input mono"
                            type={f.kind === 'secret' ? 'password' : f.kind === 'number' ? 'number' : 'text'}
                            value={fields[f.id] ?? ''}
                            placeholder={kept ? 'Saved' : (f.placeholder ?? '')}
                            autoComplete="off"
                            onChange={(e) => setTyped({ type, fields: { ...fields, [f.id]: e.target.value } })}
                          />
                          <span className="help">{kept ? 'Saved. Leave it empty to keep it.' : has ? `The address is new, so enter this again. ${f.hint}` : f.hint}</span>
                        </div>
                      );
                    })}
                    {!integ.fields.length && !isSaved && (
                      <label className="check">
                        <input type="checkbox" checked={wanted === type} onChange={(e) => setWanted(e.target.checked ? type : '')} />
                        <span>
                          <span className="title">Show live data on this tile</span>
                          <span className="help">{integ.name} needs no key.</span>
                        </span>
                      </label>
                    )}
                    <div className="live-actions">
                      <button type="button" className="btn-test" onClick={runTest} disabled={test === 'testing'}>
                        {test === 'testing' ? 'Testing…' : 'Test connection'}
                      </button>
                      {test && test !== 'testing' && (
                        <span className={`result ${test.ok ? 'ok' : 'bad'}`}>{test.ok ? `Connected · ${integ.name} ${test.version}` : test.error}</span>
                      )}
                      <span className="grow" />
                      {isSaved ? (
                        <button type="button" className="link" onClick={() => setDisconnected(true)}>
                          Disconnect
                        </button>
                      ) : type === manual ? (
                        <button type="button" className="link" onClick={() => setManual(null)}>
                          Never mind
                        </button>
                      ) : test ? null : (
                        <span className="skip">Leave it {integ.fields.length ? 'empty' : 'unticked'} for a plain tile</span>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="live-actions">
                    <span className="skip">If it isn't in the list, HomeLabHome can't show live data for it yet.</span>
                    <span className="grow" />
                    <button type="button" className="link" onClick={() => setManual(null)}>
                      Never mind
                    </button>
                  </div>
                )}
              </div>
            ) : (
              answer &&
              kind !== 'shut-down' &&
              integrations.length > 0 &&
              answer.replied && (
                <p className="live-line">
                  No live data: this isn't an app HomeLabHome recognises.{' '}
                  <button type="button" className="link" onClick={() => setManual('')}>
                    Connect it anyway
                  </button>
                </p>
              )
            )}

            <div className="field">
              <label htmlFor="f-icon">Logo</label>
              <div className="row">
                <LogoPicker
                  id="f-icon"
                  value={icon}
                  disabled={!!logo}
                  onChange={(v) => {
                    setIcon(v);
                    setIconTouched(true);
                  }}
                />
                {logo ? (
                  <button type="button" className="btn-quiet" onClick={() => setLogo('')}>
                    Remove image
                  </button>
                ) : (
                  <button type="button" className="btn-quiet" onClick={() => fileRef.current?.click()}>
                    Upload image
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/svg+xml,image/jpeg,image/webp,image/gif,image/x-icon"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = '';
                  }}
                />
              </div>
              {uploadProblem ? <span className="error">{uploadProblem}</span> : <span className="help">{logoHint}</span>}
            </div>

            <div className="pair">
              {/* Sections are how Apps is arranged. It keeps the one it has, for when it gets a page. */}
              <div className="field" hidden={noPage}>
                <label htmlFor="f-section">Section</label>
                <select id="f-section" className="input" value={sectionName} onChange={(e) => setSectionName(e.target.value)}>
                  {sectionOptions.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  <option value={NEW_SECTION}>New section…</option>
                </select>
                {sectionName === NEW_SECTION && (
                  <input className="input" type="text" ref={sectionRef} aria-label="New section name" aria-invalid={!!sectionProblem} aria-describedby={sectionProblem ? 'f-section-error' : undefined} value={newSection} placeholder="Media" onChange={(e) => {
                    setNewSection(e.target.value);
                    setSectionProblem(null);
                  }} />
                )}
                {sectionName === NEW_SECTION && sectionProblem && <span id="f-section-error" className="error" role="alert">{sectionProblem}</span>}
              </div>
              {/* Where it runs, for the Hosts view. With no hosts there is nothing to pick. */}
              {(hosts.length > 0 || host) && (
                <div className="field">
                  <label htmlFor="f-host">Runs on</label>
                  <select id="f-host" className="input" value={host} aria-describedby="f-host-help" onChange={(e) => setHost(e.target.value)}>
                    <option value="">Automatic: {automatic}</option>
                    {hostRows(hosts).map((r) => (
                      <option key={r.host.name} value={r.host.name}>
                        {r.path.join(' › ')}
                      </option>
                    ))}
                    {host && !hosts.some((h) => h.name === host) && <option value={host}>{host} (no such host)</option>}
                  </select>
                  <span id="f-host-help" className="help">
                    Automatic goes by its IP address.
                  </span>
                </div>
              )}
            </div>

            {/* What few services need, folded away so that the rest fits. Open when one of them is in use. */}
            <details className="more" open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
              <summary>
                More options<span className="help">No page, {hosts.length > 0 || also.length > 0 ? 'other hosts, ' : ''}stopped or external</span>
              </summary>
              <div className="more-fields">
                <label className="check">
                  <input type="checkbox" checked={noPage} onChange={(e) => setNoPage(e.target.checked)} />
                  <span>
                    <span className="title">No page to open</span>
                    <span className="help">
                      <b>Its tile is in Hosts only.</b> For something that works in the background, such as a reverse proxy or an updater. Apps shows only what you can open.
                    </span>
                  </span>
                </label>

                {(hosts.length > 0 || also.length > 0) && <AlsoRunsOn also={also} onChange={setAlso} hosts={hosts} own={placeOf({ kind, url, direct, host }, hosts)} opens={!noPage} />}

                <fieldset className="kinds">
                  <legend>What it is</legend>
                  {KIND_CHOICES.map((c) => (
                    <label key={c.kind} className={`check${kind === c.kind ? ' chosen' : ''}`}>
                      <input type="radio" name="kind" value={c.kind} checked={kind === c.kind} onChange={() => setKind(c.kind)} />
                      <span>
                        <span className="title">{c.title}</span>
                        <span className="help">{c.help}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </div>
            </details>
          </div>

          <div className="aside">
            <span className="label">{noPage ? 'In Hosts' : 'On the board'}</span>
            <div className="preview">
              <Tile name={shownName} note={noPage ? NO_PAGE : undefined} url={noPage ? undefined : url || '#'} logo={shown} status={previewStatus} />
            </div>
          </div>
        </div>

        <div className="window-foot">
          {isEdit && (
            <button type="button" className="foot-btn foot-remove" onClick={remove} disabled={saving} onBlur={() => setRemoveArmed(false)}>
              {removeArmed ? 'Click again to remove' : 'Remove from board'}
            </button>
          )}
          {problem && <span className="problem">{problem}</span>}
          <div className="grow" />
          <button type="button" className="foot-btn foot-cancel" onClick={onClose}>
            Cancel
          </button>
          {!isEdit && (
            <button type="button" className="foot-btn foot-another" onClick={() => void save(true)} disabled={saving}>
              Save and add another
            </button>
          )}
          <button type="submit" className="foot-btn foot-save" disabled={saving}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}
