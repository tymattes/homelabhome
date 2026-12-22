import { useEffect, useRef, useState, type FormEvent } from 'react';
import { automaticPlace, hostRows, placeName } from '../../shared/hosts';
import { matchIntegration, type IntegrationDefinition, type TestResult } from '../../shared/integration';
import { hostOf } from '../../shared/reach';
import type { AppState, Host, ResolvedLogo, ServiceInput, ServiceKind, ServiceView, Status } from '../../shared/types';
import { api } from '../api';
import { BoltIcon, CloseIcon } from './icons';
import { LogoPicker } from './LogoPicker';
import { Modal } from './Modal';
import { Tile } from './Tile';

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
 * while its addresses are unchanged; a new or re-addressed one is still to be checked.
 */
export function previewStatusFor(kind: ServiceKind, saved: { url: string; direct?: string } | undefined, url: string, status: Status, direct = ''): Status {
  if (kind !== 'tracked') return kind;
  return saved && url === saved.url && direct === (saved.direct ?? '') ? status : 'checking';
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
  const [sectionName, setSectionName] = useState(section ?? sections[0] ?? NEW_SECTION);
  const [newSection, setNewSection] = useState('');
  const [host, setHost] = useState(service?.host ?? '');
  const [resolved, setResolved] = useState<ResolvedLogo | null>(service?.resolvedLogo ?? null);
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [urlProblem, setUrlProblem] = useState<string | null>(null);
  const [directProblem, setDirectProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removeArmed, setRemoveArmed] = useState(false);
  const [uploadProblem, setUploadProblem] = useState<string | null>(null);

  // Live data: offered only when an integration matches the name.
  const matched = matchIntegration(name, integrations);
  const [type, setType] = useState(service?.integration?.type ?? '');
  const [typeTouched, setTypeTouched] = useState(!!service?.integration);
  const [fields, setFields] = useState<Record<string, string>>(service?.integration?.fields ?? {});
  const [test, setTest] = useState<TestResult | 'testing' | null>(null);
  const integ = integrations.find((m) => m.id === type);
  const showLive = !!matched || !!service?.integration;

  const nameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => nameRef.current?.focus(), []);

  useEffect(() => {
    if (!typeTouched) setType(matched?.id ?? '');
  }, [matched?.id, typeTouched]);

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
  const lookup = useDebounced({ name, icon, url }, 400);
  useEffect(() => {
    if (logo) return;
    let live = true;
    setLooking(true);
    api
      .resolveLogo(lookup)
      .then((r) => live && setResolved(r))
      .catch(() => live && setResolved({ src: null, source: 'monogram' }))
      .finally(() => live && setLooking(false));
    return () => {
      live = false;
    };
  }, [lookup.name, lookup.icon, lookup.url, logo]);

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
      setTest(await api.testIntegration(integ.id, { url: direct.trim() || url, fields, serviceId: service?.id }));
    } catch (e) {
      setTest({ ok: false, error: (e as Error).message });
    }
  };

  const input = (): ServiceInput => {
    const sectionValue = sectionName === NEW_SECTION ? newSection.trim() : sectionName;
    const out: ServiceInput = { name: name.trim(), url: url.trim(), direct: direct.trim() || undefined, icon: icon.trim() || undefined, logo: logo || undefined, kind, section: sectionValue, host: host || undefined };
    // Leaving the fields empty keeps a plain tile.
    if (integ) {
      const filled = integ.fields.some((f) => fields[f.id]?.trim() || service?.integration?.saved.includes(f.id));
      if (filled) out.integration = { type: integ.id, fields };
    }
    return out;
  };

  const save = async (another: boolean) => {
    setProblem(null);
    setUrlProblem(null);
    setDirectProblem(null);
    if (!name.trim()) return setProblem('Give it a name.');
    if (!url.trim()) return setUrlProblem('An address is needed: it is what the tile opens.');
    if (sectionName === NEW_SECTION && !newSection.trim()) return setProblem('Name the new section.');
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
        setHost('');
        setResolved(null);
        setFields({});
        setType('');
        setTypeTouched(false);
        setTest(null);
        if (sectionName === NEW_SECTION) setSectionName(body.section);
        nameRef.current?.focus();
      } else onClose();
    } catch (e) {
      const msg = (e as Error).message;
      if (/direct address/i.test(msg)) setDirectProblem(msg);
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

  const previewStatus = previewStatusFor(kind, service, url, status, direct);
  const shownName = name.trim() || 'This service';
  const automatic = placeName(automaticPlace({ kind, url, direct }, hosts));
  const sectionOptions = [...new Set([...sections, ...(section ? [section] : [])])];

  return (
    <Modal onClose={onClose}>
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
              <label htmlFor="f-url">Address</label>
              <input
                id="f-url"
                className="input mono"
                type="text"
                inputMode="url"
                value={url}
                placeholder="http://192.0.2.10:8096"
                aria-invalid={!!urlProblem}
                onChange={(e) => setUrl(e.target.value)}
              />
              {urlProblem ? <span className="error">{urlProblem}</span> : <span className="help">Clicking the tile opens this.</span>}
            </div>

            <div className="field">
              <label htmlFor="f-direct">Direct address (optional)</label>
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
              <span id="f-direct-help" className={directProblem ? 'error' : 'help'}>
                {directProblem ?? "The app's own IP and port, if the address above goes through a reverse proxy. It decides whether the app is up, and the tile opens it when the address above doesn't answer."}
              </span>
            </div>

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
              <div className="field">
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
                  <input className="input" type="text" aria-label="New section name" value={newSection} placeholder="Media" onChange={(e) => setNewSection(e.target.value)} />
                )}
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

            {/* Only when an integration matches the name. Its fields come from the module's own definition. */}
            {showLive && (
              <div className="live">
                <div className="live-head">
                  <BoltIcon />
                  <span className="title">Live data</span>
                  <label htmlFor="f-type">Type</label>
                  <select
                    id="f-type"
                    value={type}
                    onChange={(e) => {
                      setType(e.target.value);
                      setTypeTouched(true);
                      setTest(null);
                    }}
                  >
                    <option value="">Generic, no live data</option>
                    {integrations.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                {integ && (
                  <>
                    <p>{integ.pitch}</p>
                    {integ.fields.map((f) => {
                      const saved = service?.integration?.type === integ.id && service.integration.saved.includes(f.id);
                      return (
                        <div className="field" key={f.id}>
                          <label htmlFor={`f-int-${f.id}`}>{f.label}</label>
                          <input
                            id={`f-int-${f.id}`}
                            className="input mono"
                            type={f.kind === 'secret' ? 'password' : f.kind === 'number' ? 'number' : 'text'}
                            value={fields[f.id] ?? ''}
                            placeholder={saved ? 'Saved' : (f.placeholder ?? '')}
                            autoComplete="off"
                            onChange={(e) => setFields({ ...fields, [f.id]: e.target.value })}
                          />
                          <span className="help">{saved ? 'Saved. Leave it empty to keep it.' : f.hint}</span>
                        </div>
                      );
                    })}
                    <div className="live-actions">
                      <button type="button" className="btn-test" onClick={runTest} disabled={test === 'testing'}>
                        {test === 'testing' ? 'Testing…' : 'Test connection'}
                      </button>
                      {test && test !== 'testing' && (
                        <span className={`result ${test.ok ? 'ok' : 'bad'}`}>{test.ok ? `Connected · ${integ.name} ${test.version}` : test.error}</span>
                      )}
                      <span className="grow" />
                      <span className="skip">{service?.integration ? 'Set Type to Generic to disconnect' : 'Leave it empty for a plain tile'}</span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="aside">
            <span className="label">On the board</span>
            <div className="preview">
              <Tile name={shownName} url={url || '#'} logo={shown} status={previewStatus} />
            </div>
            <div className="note">
              {integ ? (
                <>
                  <span className="label">Its tile</span>
                  <span className="help">
                    Connected, this becomes the {integ.tile.size} {integ.name} tile: two columns by {integ.tile.size === 'large' ? 'two rows' : 'one row'}. Not connected, it stays
                    the plain tile above.
                  </span>
                </>
              ) : (
                <>
                  <span className="label">Live data</span>
                  <span className="help">
                    {matched
                      ? `Type is Generic, so ${shownName} stays a plain tile.`
                      : `None yet for ${name.trim() || 'this service'}, so it is a plain tile. When ${name.trim() || 'it'} gets an integration, this form will offer it here.`}
                  </span>
                </>
              )}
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
