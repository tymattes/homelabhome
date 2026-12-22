import type { View } from '../view';
import { HostIcon, SectionsIcon } from './icons';

/** Categories or Hosts: the same tiles, grouped by section or by the machine they run on. */
export function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div className="switch" role="group" aria-label="Group services by">
      <button type="button" aria-pressed={view === 'categories'} onClick={() => onChange('categories')}>
        <SectionsIcon />
        Categories
      </button>
      <button type="button" aria-pressed={view === 'hosts'} onClick={() => onChange('hosts')}>
        <HostIcon />
        Hosts
      </button>
    </div>
  );
}
