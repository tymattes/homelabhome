import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AppState } from '../../shared/types';
import { api } from '../api';
import { CloseIcon } from './icons';
import { Modal } from './Modal';

interface Props {
  name: string;
  onClose: () => void;
  onRenamed: (state: AppState) => void;
}

/** The longest name this window takes; the server says the same (store.ts, MAX_BOARD_NAME). */
const MAX = 60;

/** Rename the board (V1Rename): one field. Save writes name: in services.yaml. */
export function RenameWindow({ name, onClose, onRenamed }: Props) {
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), []);

  const blank = !value.trim();
  const unchanged = value.trim().replace(/\s+/g, ' ') === name;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (blank || saving) return;
    if (unchanged) return onClose();
    setSaving(true);
    setProblem(null);
    try {
      onRenamed(await api.rename(value));
      onClose();
    } catch (err) {
      setProblem((err as Error).message);
      setSaving(false);
    }
  };

  const error = blank ? 'A name is needed.' : problem;
  return (
    <Modal onClose={onClose}>
      <form className="window rename" role="dialog" aria-modal="true" aria-labelledby="rename-heading" onSubmit={save}>
        <div className="window-head">
          <h2 id="rename-heading">Rename the board</h2>
          <button type="button" className="close" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="window-body">
          <div className="field fields">
            <label htmlFor="rename-name">Name</label>
            <input
              id="rename-name"
              ref={inputRef}
              className="input"
              type="text"
              value={value}
              maxLength={MAX}
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby="rename-help"
              onChange={(e) => setValue(e.target.value)}
            />
            {error ? (
              <span id="rename-help" className="error" role="alert">
                {error}
              </span>
            ) : (
              <span id="rename-help" className="help">
                Shown in the top bar and the browser tab. It is the <span className="mono">name:</span> line in services.yaml.
              </span>
            )}
          </div>
        </div>
        <div className="window-foot">
          <div className="grow" />
          <button type="button" className="foot-btn foot-cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="foot-btn foot-save" disabled={blank || saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
