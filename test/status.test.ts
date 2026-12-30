import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CheckResult } from '../src/shared/types';
import { checkAddress, StatusMonitor } from '../src/server/status';

const servers: { close(): void }[] = [];
afterAll(() => servers.forEach((s) => s.close()));

function listen(server: Server | ReturnType<typeof createNetServer>): Promise<number> {
  servers.push(server);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

const replying = (status: number) => listen(createServer((_, res) => res.writeHead(status).end('x')));

describe('checkAddress: any HTTP reply is up', () => {
  it.each([200, 302, 401, 404, 500])('a %i is up', async (status) => {
    expect(await checkAddress(`http://127.0.0.1:${await replying(status)}/`)).toBe('up');
  });

  it.each([502, 503, 504])('a %i is a reply too, told apart as a gateway’s', async (status) => {
    expect(await checkAddress(`http://127.0.0.1:${await replying(status)}/`)).toBe('gateway');
  });

  it('accepts a self-signed certificate', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-tls-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
    const server = createHttpsServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (_, res) => res.end('ok'));
    expect(await checkAddress(`https://127.0.0.1:${await listen(server)}/`)).toBe('up');
  });

  it('a refused connection is no reply', async () => {
    const port = await replying(200);
    servers.pop()!.close();
    await new Promise((r) => setTimeout(r, 50));
    expect(await checkAddress(`http://127.0.0.1:${port}/`)).toBe('down');
  });

  it('a timeout is no reply', async () => {
    // Accepts the connection and never answers.
    const port = await listen(createNetServer(() => {}));
    expect(await checkAddress(`http://127.0.0.1:${port}/`, 300)).toBe('down');
  });

  it('a tcp address is up while its port accepts a connection, whatever speaks there', async () => {
    const port = await listen(createNetServer((socket) => socket.destroy()));
    expect(await checkAddress(`tcp://127.0.0.1:${port}`)).toBe('up');
    servers.pop()!.close();
    await new Promise((r) => setTimeout(r, 50));
    expect(await checkAddress(`tcp://127.0.0.1:${port}`)).toBe('down');
  });

  it('an unknown host is no reply', async () => {
    expect(await checkAddress('http://homelabhome-no-such-host.invalid/', 2000)).toBe('down');
  });
});

describe('StatusMonitor', () => {
  it('has no result for an address until its first check returns, then reports it', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const m = new StatusMonitor(60_000, async (url) => {
      await gate;
      return url.includes('up') ? 'up' : 'down';
    }, 0);
    m.setUrls(['http://up', 'http://down']);
    m.start();
    expect(m.snapshot()).toEqual({});
    release();
    await new Promise((r) => setTimeout(r, 10));
    expect(m.snapshot()).toEqual({ 'http://up': 'up', 'http://down': 'down' });
    m.setUrls(['http://up']);
    expect(m.snapshot()).toEqual({ 'http://up': 'up' });
    m.stop();
  });

  it('asks again before saying an address is down, and says up at once', async () => {
    const answers: CheckResult[] = ['up', 'down', 'up', 'down', 'down', 'down', 'up'];
    let asked = 0;
    const m = new StatusMonitor(60_000, async () => answers[asked++], 20);
    const seen: (CheckResult | undefined)[] = [];
    m.on('change', () => seen.push(m.results.get('a')));
    m.setUrls(['a']);
    await m.checkAll();
    await m.checkAll(); // a blip: down, then up
    expect(seen).toEqual(['up']);
    const outage = m.checkAll();
    await new Promise((r) => setTimeout(r, 5));
    expect(m.results.get('a')).toBe('up');
    await outage;
    expect(seen).toEqual(['up', 'down']);
    await m.checkAll(); // still down: nothing to make sure of
    expect(asked).toBe(6);
    await m.checkAll();
    expect(seen).toEqual(['up', 'down', 'up']);
  });
});
