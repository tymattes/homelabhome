import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { AppState, BoardCounts, RestoreCheck, RestoreSummary } from '../../shared/types';
import { api } from '../api';
import { CloseIcon, FileIcon } from './icons';
import { Modal } from './Modal';

interface Props {
  onClose: () => void;
  onRestored: (state: AppState) => void;
}

type Read =
  | { step: 'choose' }
  | { step: 'reading'; file: File }
  | { step: 'review'; file: File; text: string; summary: RestoreCheck }
  | { step: 'refused'; file: File; error: string };

const ROWS: [keyof BoardCounts, string][] = [
  ['sections', 'Sections'],
  ['services', 'Services'],
  ['uploads', 'Uploaded logos'],
  ['connected', 'Connected services'],
  ['hosts', 'Hosts'],
];

function describe(file: File, summary: RestoreSummary): string {
  const parts: string[] = [];
  if (summary.file.exportedAt) {
    const when = new Date(summary.file.exportedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    parts.push(`Exported ${when}`);
  }
  parts.push(summary.file.name);
  parts.push(file.size < 1024 ? `${file.size} bytes` : `${Math.round(file.size / 1024)} KB`);
  return parts.join(' · ');
}

/** Pick a backup, read what it holds, then replace the board. Nothing changes before Replace board. */
export function RestoreWindow({ onClose, onRestored }: Props) {
  const [read, setRead] = useState<Read>({ step: 'choose' });
  const [replacing, setReplacing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => chooseRef.current?.focus(), []);

  const choose = () => fileRef.current?.click();

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProblem(null);
    setRead({ step: 'reading', file });
    try {
      const text = await file.text();
      const summary = await api.checkBackup(text);
      setRead({ step: 'review', file, text, summary });
    } catch (err) {
      setRead({ step: 'refused', file, error: (err as Error).message });
    }
  };

  const replace = async () => {
    if (read.step !== 'review') return;
    setReplacing(true);
    setProblem(null);
    try {
      const { state } = await api.restore(read.text);
      onRestored(state);
      onClose();
    } catch (err) {
      setProblem((err as Error).message);
      setReplacing(false);
    }
  };

  const problems = read.step === 'review' ? read.summary.problems : [];

  return (
    <Modal onClose={onClose}>
      <div className="window narrow" role="dialog" aria-modal="true" aria-labelledby="restore-heading">
        <div className="window-head">
          <h2 id="restore-heading">Restore from backup</h2>
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        <div className="window-body stack">
          <p className="lede">Pick a file from Download backup. HomeLabHome reads it first and shows you what it holds; nothing changes until you replace the board.</p>
          <input ref={fileRef} type="file" accept=".json,application/json" className="visually-hidden" tabIndex={-1} aria-hidden="true" onChange={onFile} />

          {read.step === 'choose' && (
            <div className="drop">
              <FileIcon size={22} />
              <button type="button" ref={chooseRef} className="btn btn-add" onClick={choose}>
                Choose a backup file
              </button>
              <span className="mono">homelabhome-backup-YYYY-MM-DD.json</span>
            </div>
          )}

          {read.step === 'reading' && (
            <div className="file-chip" aria-live="polite">
              <FileIcon color="var(--primary)" />
              <span className="grow">
                <span className="mono">{read.file.name}</span>
                <span className="help">Reading…</span>
              </span>
            </div>
          )}

          {read.step === 'review' && (
            <>
              <div className="file-chip">
                <FileIcon color="var(--primary)" />
                <span className="grow">
                  <span className="mono">{read.file.name}</span>
                  <span className="help">{describe(read.file, read.summary)}</span>
                </span>
                <button type="button" className="link" onClick={choose}>
                  Choose another
                </button>
              </div>

              <table className="compare">
                <thead>
                  <tr>
                    <td />
                    <th scope="col">On the board now</th>
                    <th scope="col">In the file</th>
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map(([key, label]) => (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>{read.summary.now[key]}</td>
                      <td className={read.summary.now[key] === read.summary.file[key] ? undefined : 'differs'}>{read.summary.file[key]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {problems.length > 0 && (
                <div className="callout warn">
                  <span className="title">
                    {problems.length === 1 ? '1 thing' : `${problems.length} things`} in the file will be left out
                  </span>
                  <ul>
                    {problems.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              <span className="help">
                The board as it is now is kept first, in <span className="mono">{read.summary.backupDir}</span>, with the last 10 restores. Logos from dashboard-icons and the apps are found again.
              </span>
            </>
          )}

          {read.step === 'refused' && (
            <>
              <div className="callout bad" role="alert">
                <span className="title">{read.file.name} can't be restored</span>
                <span>{read.error} Nothing on the board was changed.</span>
              </div>
              <button type="button" className="btn btn-add align-start" onClick={choose}>
                Choose another file
              </button>
            </>
          )}
        </div>

        <div className="window-foot">
          {problem && <span className="problem">{problem}</span>}
          <div className="grow" />
          <button type="button" className="foot-btn foot-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="foot-btn foot-save" disabled={read.step !== 'review' || replacing} onClick={() => void replace()}>
            {replacing ? 'Replacing…' : 'Replace board'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
