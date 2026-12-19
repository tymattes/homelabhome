import type { IntegrationDefinition, TestResult } from '../../shared/integration.js';

/** What a module is handed: the service's own address, and the values of its fields. */
export interface IntegrationContext {
  address: string;
  fields: Record<string, string>;
  /** fetch that accepts self-signed certificates, as the address check does. */
  fetch: typeof globalThis.fetch;
}

/**
 * The server half of an integration module. Secrets reach it here and nowhere else:
 * the browser never calls a service's API, and gets back only what `fetch` returns
 * for the tile to draw.
 */
export interface IntegrationModule extends IntegrationDefinition {
  /** Fetch: how to get the data, and how often. */
  fetch: {
    intervalSeconds: number;
    run(ctx: IntegrationContext): Promise<unknown>;
  };
  /** Test connection: the app's version on success, words on failure. */
  test(ctx: IntegrationContext): Promise<TestResult>;
}

/** The part of a module that is safe to send to the page. */
export function definitionOf(m: IntegrationModule): IntegrationDefinition {
  return { id: m.id, name: m.name, logo: m.logo, matches: m.matches, pitch: m.pitch, fields: m.fields, tile: m.tile };
}
