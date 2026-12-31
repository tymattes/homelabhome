// A stand-in for a self-hosted app, for integration tests: a real HTTP server on
// loopback that answers the routes you give it and records every request. Use it so a
// module's test runs its real requests (paths, headers, JSON) without the real app.
//
//   const svc = await fakeService({ 'GET /System/Info': { Version: '10.11.5' } });
//   ... contextFor(svc.url, { apiKey: 'k' }, module) ...
//   expect(svc.requests[0].headers.authorization).toBe('...');
//   await svc.close();

import { createServer, type IncomingHttpHeaders, type RequestListener } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { certificate } from './fake-socket-service';

export interface FakeRequest {
  method: string;
  /** The path with its query. */
  url: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  body: string;
}

/** A JSON body, a status with an optional body, or a function of the request. */
export type FakeAnswer =
  | unknown
  | { status: number; body?: unknown; type?: string; location?: string }
  | ((req: FakeRequest) => unknown | Promise<unknown>);

export interface FakeService {
  url: string;
  requests: FakeRequest[];
  /** Change or add a route while the test runs. */
  set(route: string, answer: FakeAnswer): void;
  /** How many requests reached a path (query ignored). */
  count(path: string): number;
  close(): Promise<void>;
}

const isStatus = (a: unknown): a is { status: number; body?: unknown; type?: string; location?: string } =>
  !!a && typeof a === 'object' && 'status' in a && typeof (a as { status: unknown }).status === 'number';

/**
 * Routes are `"METHOD /path"`, matched on the path without its query. Anything else answers 404.
 * `https` is for a module with `secure`: it has a self-signed certificate.
 */
export async function fakeService(routes: Record<string, FakeAnswer>, { https = false } = {}): Promise<FakeService> {
  const table = new Map(Object.entries(routes));
  const requests: FakeRequest[] = [];
  const answerIt: RequestListener = async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://fake');
    let sent = '';
    for await (const chunk of req) sent += chunk;
    const r: FakeRequest = { method: req.method ?? 'GET', url: req.url ?? '/', path: u.pathname, query: u.searchParams, headers: req.headers, body: sent };
    requests.push(r);
    let answer = table.get(`${r.method} ${r.path}`);
    if (typeof answer === 'function') answer = await (answer as (q: FakeRequest) => unknown)(r);
    if (answer === undefined) answer = { status: 404 };
    const out: { status: number; body?: unknown; type?: string; location?: string } = isStatus(answer) ? answer : { status: 200, body: answer };
    const body = out.body === undefined ? '' : Buffer.isBuffer(out.body) ? out.body : JSON.stringify(out.body);
    res.writeHead(out.status, { 'content-type': out.type ?? (Buffer.isBuffer(out.body) ? 'application/octet-stream' : 'application/json'), ...(out.location ? { location: out.location } : {}) });
    res.end(body);
  };
  const server = https ? createSecureServer(certificate(), answerIt) : createServer(answerIt);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `${https ? 'https' : 'http'}://127.0.0.1:${port}`,
    requests,
    set: (route, answer) => void table.set(route, answer),
    count: (path) => requests.filter((q) => q.path === path).length,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
