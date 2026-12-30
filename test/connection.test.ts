// The page's connection to the server: it comes back by itself, whatever ended it.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ago, listen, QUIET_MS, RETRY_MS } from '../src/client/connection';
import { createApp } from '../src/server/app';
import { LiveRunner } from '../src/server/live';
import { LogoResolver } from '../src/server/logos';
import { StatusMonitor } from '../src/server/status';
import { Store } from '../src/server/store';

class FakeSource extends EventTarget {
  closed = false;
  onerror: (() => void) | null = null;
  close() {
    this.closed = true;
  }
  say(type: string, data = '{}') {
    this.dispatchEvent(new MessageEvent(type, { data }));
  }
}

describe('listen', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => void vi.useRealTimers());

  function setup() {
    const made: FakeSource[] = [];
    const lost: (number | null)[] = [];
    let states = 0;
    const stop = listen({ onState: () => states++, onLost: (at) => lost.push(at) }, () => {
      made.push(new FakeSource());
      return made.at(-1) as unknown as EventSource;
    });
    return { made, lost, states: () => states, stop };
  }

  it('tries again for as long as it takes, and says when it last heard', () => {
    const c = setup();
    c.made[0].say('state');
    for (let i = 0; i < 5; i++) {
      c.made[i].onerror!();
      expect(c.made[i].closed).toBe(true);
      vi.advanceTimersByTime(RETRY_MS);
      expect(c.made).toHaveLength(i + 2);
    }
    expect(c.lost).toEqual(Array(5).fill(1_000_000));
    c.made[5].say('state');
    expect(c.states()).toBe(2);
    c.stop();
  });

  it('gives up on a connection that has gone quiet, but not while there are pings', () => {
    const c = setup();
    c.made[0].say('state');
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(25_000);
      c.made[0].say('ping', 'ping');
    }
    expect(c.lost).toEqual([]);
    vi.advanceTimersByTime(QUIET_MS + RETRY_MS);
    expect(c.lost).toEqual([1_150_000]);
    expect(c.made).toHaveLength(2);
    c.stop();
  });

  it('stops when told to', () => {
    const c = setup();
    c.stop();
    vi.advanceTimersByTime(QUIET_MS * 3);
    expect(c.made).toHaveLength(1);
    expect(c.made[0].closed).toBe(true);
  });
});

it('the server’s ping has data in it, as a browser never hands over an event without', async () => {
  vi.useFakeTimers();
  try {
    const dir = mkdtempSync(join(tmpdir(), 'hlh-events-'));
    writeFileSync(join(dir, 'services.yaml'), 'name: Lab\nsections: []\n');
    const app = createApp({ store: new Store(join(dir, 'services.yaml')), monitor: new StatusMonitor(), logos: new LogoResolver(dir), live: new LiveRunner([]), modules: [] });
    const reader = (await app.request('/api/events')).body!.getReader();
    let said = '';
    const reading = (async () => {
      while (!said.includes('event: ping')) said += new TextDecoder().decode((await reader.read()).value);
    })();
    await vi.advanceTimersByTimeAsync(25_000);
    await reading;
    expect(said).toMatch(/event: ping\ndata: \S+/);
    void reader.cancel();
  } finally {
    vi.useRealTimers();
  }
});

it('says how long ago in a few words', () => {
  expect([5_000, 60_000, 59 * 60_000, 3 * 3_600_000, 50 * 3_600_000].map(ago)).toEqual(['under a minute ago', '1 min ago', '59 min ago', '3 h ago', '2 days ago']);
});
