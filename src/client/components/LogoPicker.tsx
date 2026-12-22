import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../api';
import { filterIcons, MAX_SHOWN } from '../iconFilter';
import { markDarkOnly } from '../logoPlate';

let iconList: Promise<string[]> | null = null;
/** The dashboard-icons names, fetched once per page. */
function loadIcons(): Promise<string[]> {
  iconList ??= api.icons().catch(() => {
    iconList = null;
    return [];
  });
  return iconList;
}

interface Props {
  id: string;
  value: string;
  disabled?: boolean;
  onChange: (icon: string) => void;
}

/**
 * The Logo field: type a dashboard-icons name, or pick one from the list. Free text is
 * still allowed, since a name the list does not have falls back to the app's own icon.
 */
export function LogoPicker({ id, value, disabled, onChange }: Props) {
  const [all, setAll] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadIcons().then(setAll);
  }, []);

  const shown = useMemo(() => filterIcons(all, query), [all, query]);

  useEffect(() => setActive(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  // Close when focus or a click goes anywhere outside the field and its list.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const pick = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  const inputRef = useRef<HTMLInputElement>(null);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setQuery('');
        setOpen(true);
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(shown.length - 1, a + step)));
    } else if (e.key === 'Enter' && open && shown[active]) {
      e.preventDefault();
      pick(shown[active]);
    } else if (e.key === 'Escape' && open) {
      // Close the list, not the whole window.
      e.nativeEvent.stopPropagation();
      setOpen(false);
    }
  };

  return (
    // Keys are handled here, not on the input, so Escape closes the list wherever focus is in it.
    <div className="picker" ref={wrapRef} onKeyDown={onKeyDown}>
      <input
        id={id}
        ref={inputRef}
        className="input mono"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder="jellyfin"
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value);
          setQuery(e.target.value);
          setOpen(true);
        }}
      />
      <button
        type="button"
        className="picker-toggle"
        aria-label="Show the logos HomeLabHome knows"
        tabIndex={-1}
        disabled={disabled}
        onClick={() => {
          setQuery('');
          setOpen(!open);
          inputRef.current?.focus();
        }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul className="picker-list" id={listId} role="listbox" ref={listRef}>
          {shown.map((name, i) => (
            <li
              key={name}
              id={`${listId}-${i}`}
              data-index={i}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(name);
              }}
            >
              <img src={`/api/logos/thumb/${encodeURIComponent(name)}`} alt="" loading="lazy" onLoad={markDarkOnly} />
              <span className="mono">{name}</span>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="picker-empty" role="option" aria-selected="false" aria-disabled="true">
              {all.length ? 'No logo by that name. The app’s own icon will be used instead.' : 'The logo list could not be loaded.'}
            </li>
          )}
          {shown.length === MAX_SHOWN && <li className="picker-empty" role="option" aria-selected="false" aria-disabled="true">Type to narrow the list.</li>}
        </ul>
      )}
    </div>
  );
}
