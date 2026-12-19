// Keeps real network details out of the repository. Every file git tracks, or would add
// (new files that .gitignore doesn't cover), is searched for private and LAN addresses.
// Examples must use the documentation ranges (RFC 5737: 192.0.2.0/24, 198.51.100.0/24,
// 203.0.113.0/24), loopback, or names under example.lan / example.com.
//
// Your own board belongs in local/ or data/, which are gitignored, never in a tracked file.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

/** Private, shared and link-local IPv4: 10/8, 172.16/12, 192.168/16, 100.64/10 (CGNAT, Tailscale), 169.254/16. */
const PRIVATE_V4 =
  /(?<![\d.])(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3})(?![\d])/g;
/** Unique-local and link-local IPv6. */
const PRIVATE_V6 = /(?<![\w:])(f[cd][0-9a-f]{2}|fe80):[0-9a-f:]*:[0-9a-f]+/gi;
/** A LAN host name in an address (http://nas.lan, //printer.local, …), other than the example names. */
const LAN_HOST = /\/\/(?![\w.-]*\bexample\.)[\w.-]+\.(lan|local|localdomain|home\.arpa|internal|home|intranet|corp)\b/gi;
/** Tailnet names. */
const TAILNET = /\b[\w-]+\.ts\.net\b/gi;

function files(): string[] | null {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
    return out.split('\0').filter(Boolean);
  } catch {
    return null; // not a git checkout (e.g. a source tarball): nothing to guard
  }
}

describe('the repository', () => {
  const list = files();

  it.skipIf(!list)('holds no private or LAN addresses', () => {
    const found: string[] = [];
    for (const file of list!) {
      // This file names the patterns, and binary files hold no text worth searching.
      if (file === 'test/no-private-addresses.test.ts') continue;
      let text: string;
      try {
        const bytes = readFileSync(join(root, file));
        if (bytes.includes(0)) continue;
        text = bytes.toString('utf8');
      } catch {
        continue; // listed by git but deleted in the working tree
      }
      text.split('\n').forEach((line, i) => {
        for (const re of [PRIVATE_V4, PRIVATE_V6, LAN_HOST, TAILNET]) {
          for (const m of line.matchAll(re)) found.push(`${file}:${i + 1}: ${m[0]}`);
        }
      });
    }
    expect(found, 'Use 192.0.2.x or *.example.lan in examples; keep real boards in local/ (gitignored)').toEqual([]);
  });
});
