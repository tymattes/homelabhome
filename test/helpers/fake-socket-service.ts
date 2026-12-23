// A stand-in for an app that speaks JSON over a WebSocket, on HTTPS with a self-signed
// certificate, as fake-service.ts is for one with an HTTP API. The certificate is made with
// openssl for each run, so no key is kept in the repository.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';

export interface FakeSocket {
  send(message: unknown): void;
  /** Cut the connection without a goodbye, as a crash does. */
  cut(): void;
}

export interface FakeSocketService {
  url: string;
  /** Every HTTP request, WebSocket openings included, as "GET /path". */
  requests: string[];
  /** How many connections are open now. */
  open(): number;
  close(): Promise<void>;
}

/** One self-signed certificate a run. */
let made: { key: Buffer; cert: Buffer } | undefined;
export function certificate() {
  if (made) return made;
  const dir = mkdtempSync(join(tmpdir(), 'homelabhome-cert-'));
  try {
    const [key, cert] = [join(dir, 'key.pem'), join(dir, 'cert.pem')];
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    return (made = { key: readFileSync(key), cert: readFileSync(cert) });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function frame(opcode: number, payload: Buffer): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
  return Buffer.concat([head, payload]);
}

/** Reads whole frames off the front of `data`: only the short, masked ones a client sends here. */
function readFrames(data: Buffer, each: (opcode: number, payload: Buffer) => void): Buffer {
  for (;;) {
    if (data.length < 2) return data;
    let n = data[1] & 127;
    let at = 2;
    if (n === 126) {
      if (data.length < 4) return data;
      n = data.readUInt16BE(2);
      at = 4;
    }
    if (data.length < at + 4 + n) return data;
    const mask = data.subarray(at, at + 4);
    each(data[0] & 15, Buffer.from(data.subarray(at + 4, at + 4 + n).map((b, i) => b ^ mask[i % 4])));
    data = data.subarray(at + 4 + n);
  }
}

/**
 * `pages` are HTTP answers by path: an object is sent as JSON, a string as a page, anything else
 * is a 404. `sockets` are the paths a WebSocket opens at, each with what to do with a message.
 */
export async function fakeSocketService(pages: Record<string, unknown>, sockets: Record<string, (message: never, socket: FakeSocket) => void>): Promise<FakeSocketService> {
  const requests: string[] = [];
  const live = new Set<Duplex>();
  const server = createServer(certificate(), (req, res) => {
    requests.push(`${req.method} ${req.url}`);
    const page = pages[req.url ?? ''];
    res.writeHead(page === undefined ? 404 : 200, { 'content-type': typeof page === 'string' ? 'text/html' : 'application/json', connection: 'close' });
    res.end(page === undefined ? '' : typeof page === 'string' ? page : JSON.stringify(page));
  });
  server.on('upgrade', (req, stream: Duplex) => {
    requests.push(`${req.method} ${req.url}`);
    const answer = sockets[req.url ?? ''];
    if (!answer) return void stream.end('HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n');
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    stream.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);
    live.add(stream);
    stream.on('close', () => live.delete(stream));
    stream.on('error', () => {});
    const socket: FakeSocket = {
      send: (message) => void (stream.writable && stream.write(frame(1, Buffer.from(JSON.stringify(message))))),
      cut: () => void stream.destroy(),
    };
    let rest: Buffer = Buffer.alloc(0);
    stream.on('data', (chunk: Buffer) => {
      rest = readFrames(Buffer.concat([rest, chunk]), (opcode, payload) => {
        if (opcode === 1) answer(JSON.parse(payload.toString()) as never, socket);
        if (opcode === 8) stream.end(frame(8, payload));
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `https://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    open: () => live.size,
    close: () =>
      new Promise((resolve) => {
        live.forEach((s) => s.destroy());
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
