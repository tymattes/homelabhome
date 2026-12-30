import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CloseIcon } from './icons';
import { Modal } from './Modal';

interface Props {
  heading: string;
  name: string;
  /** The line under the field. */
  help: ReactNode;
  onClose: () => void;
  /** Save the new name, tidied. A rejection's message is shown under the field. */
  onSave: (name: string) => Promise<void>;
}

/** The longest name this window takes; the server says the same (store.ts, MAX_BOARD_NAME and MAX_SECTION_NAME). */
const MAX = 60;

/** Rename the board or a section (V1Rename): one field. Save writes its name: in services.yaml. */
export function RenameWindow({ heading, name, help, onClose, onSave }: Props) {
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), []);

  const blank = !value.trim();
  const tidied = value.trim().replace(/\s+/g, ' ');
  const unchanged = tidied === name;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (blank || saving) return;
    if (unchanged) return onClose();
    setSaving(true);
    setProblem(null);
    try {
      await onSave(tidied);
      onClose();
    } catch (err) {
      setProblem((err as Error).message);
      setSaving(false);
    }
  };

  const error = blank ? 'A name is needed.' : problem;
  return (
    <Modal onClose={onClose} changed={value !== name}>
      <form className="window rename" role="dialog" aria-modal="true" aria-labelledby="rename-heading" onSubmit={save}>
        <div className="window-head">
          <h2 id="rename-heading">{heading}</h2>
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
              onChange={(e) => {
                setValue(e.target.value);
                setProblem(null);
              }}
            />
            {error ? (
              <span id="rename-help" className="error" role="alert">
                {error}
              </span>
            ) : (
              <span id="rename-help" className="help">
                {help}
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
