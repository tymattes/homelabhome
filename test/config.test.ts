import { describe, expect, it } from 'vitest';
import { allowedHostsFrom, checkSecondsFrom, MIN_CHECK_SECONDS, portFrom } from '../src/server/config';

describe('CHECK_INTERVAL_SECONDS', () => {
  it('is 60 when it is not set or empty', () => {
    expect([undefined, '', '  '].map((v) => checkSecondsFrom(v))).toEqual([60, 60, 60]);
    expect(checkSecondsFrom('300')).toBe(300);
  });

  it.each(['60s', '0', '-5', 'often', 'NaN', 'Infinity', '1e9', '99999999'])('refuses %s, naming the setting', (raw) => {
    expect(() => checkSecondsFrom(raw)).toThrow(/^CHECK_INTERVAL_SECONDS is ".*", but/);
  });

  it('is raised to the minimum, and says so', () => {
    const said: string[] = [];
    expect(checkSecondsFrom('1', (m) => said.push(m))).toBe(MIN_CHECK_SECONDS);
    expect(said).toHaveLength(1);
  });
});

describe('PORT', () => {
  it('is 7171 when it is not set or empty', () => {
    expect([undefined, '', '8080'].map(portFrom)).toEqual([7171, 7171, 8080]);
  });

  it.each(['0', '65536', '80a', '-1', '80.5', ' '])('refuses "%s"', (raw) => {
    expect(() => portFrom(raw)).toThrow(/^PORT is/);
  });
});

describe('ALLOWED_HOSTS', () => {
  it('is a list of names, however they were pasted', () => {
    expect(allowedHostsFrom(undefined)).toEqual([]);
    expect(allowedHostsFrom(' ')).toEqual([]);
    expect(allowedHostsFrom('Home.example.com, https://b.example.com:8443/x\n*.example.org *')).toEqual(['home.example.com', 'b.example.com', '*.example.org', '*']);
  });

  it.each(['ho me!', 'a..b', '*foo.com', 'a.*.com'])('refuses "%s"', (raw) => {
    expect(() => allowedHostsFrom(raw)).toThrow(/^ALLOWED_HOSTS has/);
  });
});
