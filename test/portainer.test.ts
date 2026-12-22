import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortainerContainer, PortainerData } from '../src/shared/integrations/portainer';
import type { Board } from '../src/shared/types';
import { AppDetector } from '../src/server/detect';
import { portainer, readContainer, secondsIn, shortName, type DockerContainer } from '../src/server/integrations/portainer';
import { contextFor, LiveRunner } from '../src/server/live';
import { changes, portainerSummary, portainerView, problems, stacksOf, tally } from '../src/client/integrations/portainer';
import { lengthAgo, lengthOf } from '../src/client/integrations/format';
import { fakeService, type FakeRequest, type FakeService } from './helpers/fake-service';

const TOKEN = 'ptr_made-up-token';
const HOUR = 3600;
const DAY = 86_400;
const secondsAgo = (s: number) => Math.floor(Date.now() / 1000) - s;

/** A line of Docker's list, with the labels a real one has. */
const docker = (name: string, stack: string, State: string, Status: string, madeAgo = 90 * DAY): DockerContainer & Record<string, unknown> => ({
  Id: `id-${name}`,
  Names: [`/${name}`],
  Image: 'example/image:latest',
  Labels: { ...(stack && { 'com.docker.compose.project': stack }), 'made.up.label': 'label-value' },
  Created: secondsAgo(madeAgo),
  State,
  Status,
});
const detail = (RestartCount: number, OOMKilled = false) => ({ RestartCount, State: { OOMKilled }, Config: { Env: ['DB_PASSWORD=env-value'], Labels: {} } });

let svc: FakeService;
const locked = (answer: unknown) => (req: FakeRequest) => (req.headers['x-api-key'] === TOKEN ? answer : { status: 401, body: { message: 'Invalid JWT token' } });
const status = { Version: '2.37.0', InstanceID: '00000000-0000-0000-0000-000000000000' };
const endpoint = (Id: number, Name: string, Type = 1) => ({ Id, Name, Type, Status: 1, EdgeKey: 'edge-value' });

beforeEach(async () => {
  svc = await fakeService({
    'GET /': { status: 200, body: Buffer.from('<html ng-app="portainer"><title>Portainer</title>'), type: 'text/html' },
    'GET /api/system/status': status,
    'GET /api/endpoints': locked([endpoint(1, 'docker-host'), endpoint(7, 'cluster', 5)]),
    'GET /api/endpoints/1/docker/info': locked({ Containers: 6 }),
    'GET /api/endpoints/1/docker/containers/json': locked([
      docker('media-jellyfin-1', 'media', 'running', 'Up 2 hours (healthy)', 2 * HOUR + 60),
      docker('node-red', 'home', 'restarting', 'Restarting (1) 5 seconds ago'),
      docker('immich-ml', 'photos', 'exited', 'Exited (137) 2 hours ago'),
      docker('backup', '', 'exited', 'Exited (1) 3 days ago'),
      docker('esphome', 'home', 'exited', 'Exited (143) 26 hours ago'),
      docker('paperless', 'documents', 'running', 'Up 3 weeks (unhealthy)'),
    ]),
    'GET /api/endpoints/1/docker/containers/id-node-red/json': locked(detail(14)),
    'GET /api/endpoints/1/docker/containers/id-immich-ml/json': locked(detail(0, true)),
    'GET /api/endpoints/1/docker/containers/id-backup/json': locked(detail(0)),
  });
});
afterEach(() => svc.close());

const context = (token = TOKEN, address = svc.url) => contextFor(address, { token }, portainer);
const run = (ctx = context()) => portainer.fetch.run(ctx) as Promise<PortainerData>;
const listOf = (...list: unknown[]) => svc.set('GET /api/endpoints/1/docker/containers/json', locked(list));

describe('the Portainer module', () => {
  it('is recognised by its page and its status, without a key, and nothing else is', async () => {
    const found = async () => {
      const d = new AppDetector([portainer]);
      await d.look(svc.url);
      return d.appAt(svc.url);
    };
    expect(await found()).toBe('portainer');
    expect(svc.requests.some((r) => r.headers['x-api-key'])).toBe(false);
    svc.set('GET /api/system/status', { status: 'ok' });
    expect(await found()).toBeUndefined();
    svc.set('GET /api/system/status', status);
    svc.set('GET /', { status: 200, body: Buffer.from('<title>Another app</title>'), type: 'text/html' });
    expect(await found()).toBeUndefined();
  });

  it('tests the connection with the token in its header, and gives the version', async () => {
    expect(await portainer.test(context())).toEqual({ ok: true, version: '2.37.0' });
    expect(svc.requests.find((r) => r.path === '/api/endpoints')?.headers['x-api-key']).toBe(TOKEN);
  });

  it('refuses a wrong token, no token, and one that sees no Docker', async () => {
    await expect(portainer.test(context('wrong'))).rejects.toThrow(/^key refused$/);
    expect(await portainer.test(context(''))).toMatchObject({ ok: false });
    svc.set('GET /api/endpoints', locked([endpoint(7, 'cluster', 5)]));
    await expect(portainer.test(context())).rejects.toThrow('are not Docker');
  });

  it('names the user when the token sees no environment', async () => {
    svc.set('GET /api/endpoints', locked([]));
    await expect(portainer.test(context())).rejects.toThrow("this token's user has no access to an environment");
    svc.set('GET /api/users/me', locked({ Id: 4, Username: 'homelabhome', Role: 2 }));
    await expect(portainer.test(context())).rejects.toThrow('the user "homelabhome" has no access to an environment');
    svc.set('GET /api/users/me', locked({ Id: 1, Username: 'admin', Role: 1 }));
    await expect(portainer.test(context())).rejects.toThrow('Portainer has no environments yet');
  });

  it('does not connect to another app, nor send it the token', async () => {
    const other = await fakeService({ 'GET /api/system/status': { status: 'ok' }, 'GET /api/endpoints': [] });
    await expect(portainer.test(context(TOKEN, other.url))).rejects.toThrow("doesn't look like Portainer");
    expect(other.requests.some((r) => r.headers['x-api-key'])).toBe(false);
    await other.close();
  });

  it('reads the containers, with the reason for each in trouble', async () => {
    const d = await run();
    expect(d.version).toBe('2.37.0');
    expect(d.environments).toHaveLength(1);
    expect(d.environments[0]).toMatchObject({ name: 'docker-host', reachable: true, hidden: 0 });
    expect(d.environments[0].containers).toEqual([
      { name: 'jellyfin', stack: 'media', state: 'running', age: 2 * HOUR, made: true },
      { name: 'node-red', stack: 'home', state: 'restarting', age: 5, made: false, problem: { reason: 'restarted 14 times', tone: 'warn' } },
      { name: 'immich-ml', stack: 'photos', state: 'exited', age: 2 * HOUR, made: false, problem: { reason: 'out of memory', tone: 'bad' } },
      { name: 'backup', stack: '', state: 'exited', age: 3 * DAY, made: false, problem: { reason: 'exited, code 1', tone: 'bad' } },
      { name: 'esphome', stack: 'home', state: 'stopped', age: 26 * HOUR, made: false },
      { name: 'paperless', stack: 'documents', state: 'unhealthy', age: 21 * DAY, made: false, problem: { reason: 'failing health check', tone: 'warn' } },
    ]);
    expect(svc.requests.find((r) => r.path.endsWith('/containers/json'))?.query.get('all')).toBe('true');
  });

  it('only reads, and hands on no label, environment variable or key', async () => {
    const sent = JSON.stringify(await run());
    expect(svc.requests.every((r) => r.method === 'GET')).toBe(true);
    for (const secret of ['label-value', 'env-value', 'edge-value', 'example/image', TOKEN]) expect(sent).not.toContain(secret);
  });

  it('asks Docker only about the containers in trouble, and does without when it does not say', async () => {
    for (const id of ['node-red', 'immich-ml', 'backup']) svc.set(`GET /api/endpoints/1/docker/containers/id-${id}/json`, { status: 500 });
    svc.set('GET /api/endpoints/1/docker/info', { status: 500 });
    svc.set('GET /api/system/status', { status: 500 });
    const d = await run();
    expect(problems(d).map((p) => p.reason)).toEqual(['restarting', 'failing health check', 'exited, code 137', 'exited, code 1']);
    expect(svc.requests.filter((r) => /containers\/id-/.test(r.path))).toHaveLength(3);
    expect(d.version).toBe('');
  });

  it('sees a crash loop between two crashes, but not a container just started', async () => {
    listOf(docker('looping', '', 'running', 'Up 3 seconds'), docker('restarted', '', 'running', 'Up 4 seconds'), docker('new', '', 'running', 'Up 5 seconds', 6));
    svc.set('GET /api/endpoints/1/docker/containers/id-looping/json', locked(detail(9)));
    svc.set('GET /api/endpoints/1/docker/containers/id-restarted/json', locked(detail(0)));
    const [looping, restarted, fresh] = (await run()).environments[0].containers;
    expect(looping).toMatchObject({ state: 'restarting', problem: { reason: 'restarted 9 times' } });
    expect(restarted.problem).toBeUndefined();
    expect(fresh).toMatchObject({ state: 'running', made: true });
    expect(svc.count('/api/endpoints/1/docker/containers/id-new/json')).toBe(0);
  });

  it('keeps the others when one environment does not answer, and says so when none does', async () => {
    svc.set('GET /api/endpoints', locked([endpoint(1, 'docker-host'), endpoint(2, 'garage-pi', 2)]));
    svc.set('GET /api/endpoints/2/docker/containers/json', { status: 502 });
    const d = await run();
    expect(d.environments.map((e) => [e.name, e.reachable, e.containers.length])).toEqual([['docker-host', true, 6], ['garage-pi', false, 0]]);
    expect(portainerSummary(d)).toBe('garage-pi unreachable');
    expect(problems(d)[0]).toEqual({ name: 'garage-pi', detail: 'environment', reason: 'unreachable', tone: 'warn' });
    svc.set('GET /api/endpoints/1/docker/containers/json', { status: 502 });
    await expect(run()).rejects.toThrow("can't reach any environment");
  });

  it('counts what the token cannot see, and asks for that and the version only now and then', async () => {
    svc.set('GET /api/endpoints/1/docker/info', locked({ Containers: 10 }));
    const ctx = context();
    for (let i = 0; i < 3; i++) expect((await run(ctx)).environments[0].hidden).toBe(4);
    expect(svc.count('/api/endpoints/1/docker/info')).toBe(1);
    expect(svc.count('/api/system/status')).toBe(1);
    expect(svc.count('/api/endpoints/1/docker/containers/json')).toBe(3);
  });

  it('shows a refused token on the tile in words, without the token', async () => {
    const live = new LiveRunner([portainer]);
    live.sync({ name: 'b', sections: [{ name: 'Tools', services: [{ id: 'p', name: 'P', url: svc.url, kind: 'tracked', integration: { type: 'portainer', fields: { token: 'wrong' } } }] }] } as unknown as Board);
    await vi.waitFor(() => expect(live.snapshot().p).toMatchObject({ ok: false, error: "can't read Portainer: key refused" }));
    await live.stop();
  });
});

describe("reading Docker's words", () => {
  const read = (state: string, words: string, madeAgo?: number) => readContainer(docker('x', '', state, words, madeAgo));

  it('takes 0 and 143 as stopped on purpose, and every other code as a problem', () => {
    for (const code of [0, 143]) expect(read('exited', `Exited (${code}) 2 days ago`)).toMatchObject({ state: 'stopped', age: 2 * DAY });
    for (const code of [1, 137, 139, 255]) expect(read('exited', `Exited (${code}) 2 days ago`).problem?.reason).toBe(`exited, code ${code}`);
    expect(read('created', 'Created', HOUR)).toMatchObject({ state: 'created', made: true });
    expect(read('paused', 'Up 2 hours (Paused)').problem).toBeUndefined();
    expect(read('dead', 'Dead').problem?.reason).toBe('dead');
  });

  it('tells a new container from one started again', () => {
    expect(read('running', 'Up 2 hours', 2 * HOUR + 100).made).toBe(true);
    expect(read('running', 'Up 2 hours', 5 * DAY).made).toBe(false);
    expect(read('running', 'Up 3 weeks', 23 * DAY).made).toBe(true);
    expect(read('running', 'Up 5 days', 40 * DAY).made).toBe(false);
  });

  it('reads its lengths of time', () => {
    expect(secondsIn('Up Less than a second')).toBe(0);
    expect(secondsIn('Up About a minute')).toBe(60);
    expect(secondsIn('Up About an hour (healthy)')).toBe(HOUR);
    expect(secondsIn('Exited (0) 1 second ago')).toBe(1);
    expect(secondsIn('Exited (137) 47 hours ago')).toBe(47 * HOUR);
    expect(secondsIn('Up 13 months')).toBe(390 * DAY);
    expect(secondsIn('Created')).toBeNull();
  });

  it("drops the stack's name from a container's", () => {
    expect(shortName('media-sonarr-1', 'media')).toBe('sonarr');
    expect(shortName('media_sonarr_2', 'media')).toBe('sonarr_2');
    expect(shortName('sonarr', 'media')).toBe('sonarr');
    expect(shortName('media', 'media')).toBe('media');
  });
});

describe('the Portainer tile', () => {
  const c = (name: string, stack = '', more: Partial<PortainerContainer> = {}): PortainerContainer => ({ name, stack, state: 'running', age: 10 * DAY, made: false, ...more });
  const data = (...containers: PortainerContainer[]): PortainerData => ({ version: '2.37.0', environments: [{ name: 'docker-host', reachable: true, containers, hidden: 0 }] });
  const failed = (name: string, age: number) => c(name, '', { state: 'exited', age, problem: { reason: 'exited, code 1', tone: 'bad' } });

  it('says how many want a look, in orange, or that all is well', () => {
    expect(portainerSummary(data(c('a')))).toBe('all well');
    expect(portainerView.warn!(data(c('a')))).toBe(false);
    expect(portainerSummary(data(failed('a', 1)))).toBe('1 wants a look');
    expect(portainerSummary(data(failed('a', 1), failed('b', 2)))).toBe('2 want a look');
    expect(portainerView.warn!(data(failed('a', 1)))).toBe(true);
    expect(portainerView.more).toBeUndefined();
    expect(portainerView.Expanded).toBeDefined();
  });

  it('does not say all is well over containers the token cannot see', () => {
    const hiding = (d: PortainerData, hidden: number): PortainerData => ({ ...d, environments: d.environments.map((e) => ({ ...e, hidden })) });
    const some = hiding(data(c('a')), 12);
    expect(portainerSummary(some)).toBe('12 hidden');
    expect(portainerView.warn!(some)).toBe(false);
    expect(portainerSummary(hiding(data(failed('a', 1)), 12))).toBe('1 wants a look');
    const none = hiding(data(), 23);
    expect(portainerSummary(none)).toBe('23 hidden');
    expect(portainerView.warn!(none)).toBe(true);
  });

  it('puts what is still going wrong first, then the latest', () => {
    const loop = c('loop', 'home', { state: 'restarting', age: 4000, problem: { reason: 'restarted 3 times', tone: 'warn' } });
    expect(problems(data(failed('old', 9 * DAY), failed('new', 2 * HOUR), loop)).map((p) => [p.name, p.detail])).toEqual([['loop', 'home'], ['new', '2 h ago'], ['old', '9 days ago']]);
  });

  it('lists the latest changes, a stack that changed together as one, and no problem twice', () => {
    const d = data(
      failed('broken', 60),
      c('grafana', 'monitoring', { age: 9 * HOUR }),
      c('prometheus', 'monitoring', { age: 9 * HOUR }),
      c('jellyfin', 'media', { age: 2 * HOUR, made: true }),
      c('esphome', 'home', { age: 30 * HOUR, state: 'stopped' }),
      c('gitea', 'gitea', { age: 3 * DAY }),
      c('lone', '', { age: 3 * DAY }),
    );
    expect(changes(d)).toEqual([
      { name: 'jellyfin', detail: 'media', when: 'created 2 h ago' },
      { name: 'monitoring', detail: '2 containers', when: 'started 9 h ago' },
      { name: 'esphome', detail: 'home', when: 'stopped yesterday' },
      { name: 'gitea', detail: '', when: 'started 3 days ago' },
      { name: 'lone', detail: '', when: 'started 3 days ago' },
    ]);
  });

  it('names the environment when there are several', () => {
    const d = data(c('a', 'home'));
    d.environments.push({ name: 'garage-pi', reachable: true, containers: [failed('b', HOUR)], hidden: 0 });
    expect(changes(d)[0].detail).toBe('docker-host · home');
    expect(problems(d)[0].detail).toBe('garage-pi · 1 h ago');
  });

  it('groups by stack, trouble first, stacks of one at the end, and counts each container once', () => {
    const all = [c('b', 'media'), c('a', 'media'), c('x', 'zoo'), failed('y', 1), c('lone', 'lone'), { ...failed('bad', 1), stack: 'zoo' }, c('off', 'media', { state: 'stopped' })];
    expect(stacksOf(data(...all).environments[0]).map((g) => [g.name, g.containers.map((x) => x.name)])).toEqual([
      ['zoo', ['bad', 'x']],
      ['media', ['a', 'b', 'off']],
      ['Single containers', ['y', 'lone']],
    ]);
    expect(tally(all)).toEqual({ running: 4, stopped: 1, problem: 2 });
  });

  it('writes lengths of time in one unit', () => {
    expect([30, 120, 7300, 30 * HOUR, 5 * DAY, 21 * DAY, 61 * DAY, 800 * DAY].map(lengthOf)).toEqual(['<1 min', '2 min', '2 h', '1 day', '5 days', '3 weeks', '2 months', '2 years']);
    expect([30, 7300, 30 * HOUR, 5 * DAY].map(lengthAgo)).toEqual(['just now', '2 h ago', 'yesterday', '5 days ago']);
  });
});
