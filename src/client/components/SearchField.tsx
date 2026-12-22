import { useEffect, useRef } from 'react';
import { CloseIcon, SearchIcon } from './icons';

interface Props {
  query: string;
  onChange: (query: string) => void;
  /** How many services match, and how many there are. */
  found: number;
  total: number;
  /** A phone has no "/" key to offer, and Enter puts its keyboard away. */
  narrow: boolean;
}

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

/** Filters the board as it is typed in. "/" goes to it, Escape clears it. */
export function SearchField({ query, onChange, found, total, narrow }: Props) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      // A window, panel or menu over the board has the keyboard.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      input.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const searching = !!query.trim();
  return (
    <div className="search" role="search">
      <SearchIcon />
      <input
        ref={input}
        type="search"
        aria-label="Search services, hosts and addresses"
        placeholder="Search"
        title="A name, a host, an IP or an address"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onChange('');
            e.currentTarget.blur();
          } else if (e.key === 'Enter' && narrow) e.currentTarget.blur();
        }}
      />
      {searching && (
        <span className="mono search-count" aria-hidden="true">
          {found} of {total}
        </span>
      )}
      <span className="visually-hidden" role="status">
        {searching ? `${found} of ${total} services match` : ''}
      </span>
      {query ? (
        <button
          type="button"
          className="search-clear"
          aria-label="Clear search"
          title="Clear search (Esc)"
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}
        >
          <CloseIcon />
        </button>
      ) : (
        !narrow && (
          <kbd className="mono" aria-hidden="true" title="Press / to search">
            /
          </kbd>
        )
      )}
    </div>
  );
}
