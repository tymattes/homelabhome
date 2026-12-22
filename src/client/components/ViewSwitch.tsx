import type { View } from '../view';
import { HostIcon, SectionsIcon } from './icons';

/** Categories or Hosts: the same tiles, grouped by section or by the machine they run on. */
export function ViewSwitch({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <>
      {/* The group's own name says this to a screen reader. */}
      <span className="switch-label" aria-hidden="true">
        Group by
      </span>
      <div className="switch" role="group" aria-label="Group services by">
        <button type="button" title="Group tiles by category" aria-pressed={view === 'categories'} onClick={() => onChange('categories')}>
          <SectionsIcon />
          Categories
        </button>
        <button type="button" title="Group tiles by the machine they run on" aria-pressed={view === 'hosts'} onClick={() => onChange('hosts')}>
          <HostIcon />
          Hosts
        </button>
      </div>
    </>
  );
}
