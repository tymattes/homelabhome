import { useState } from 'react';

/** Says that the board is the demo, which otherwise looks like a broken one, and takes it off. */
export function DemoNote({ onClear }: { onClear: () => Promise<void> }) {
  const [armed, setArmed] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const clear = async () => {
    if (!armed) return setArmed(true);
    setClearing(true);
    setProblem(null);
    try {
      await onClear();
    } catch (e) {
      setProblem((e as Error).message);
      setClearing(false);
      setArmed(false);
    }
  };

  return (
    <div className="demo-note" role="region" aria-label="Demo board">
      <p>
        <b>This is a demo board.</b> Its addresses are made up, so its tiles say “no reply”. Clearing it keeps anything you added or changed.
      </p>
      {problem && (
        <span className="error" role="alert">
          {problem}
        </span>
      )}
      <button type="button" className="foot-btn foot-save" onClick={clear} disabled={clearing} onBlur={() => setArmed(false)}>
        {armed ? 'Click again to clear' : 'Clear the demo'}
      </button>
    </div>
  );
}
