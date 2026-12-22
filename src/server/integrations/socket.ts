import { WebSocket } from 'undici';
import { insecureAgent } from '../status.js';
import { joinPath } from './http.js';
import { IntegrationError, type JsonSocket } from './types.js';

/** What a request says when the connection ended under it. Worth one more try on a new one. */
export const CONNECTION_LOST = 'connection lost';

interface Waiting {
  isAnswer(message: never): boolean;
  resolve(message: never): void;
  reject(e: Error): void;
}

/**
 * Opens a WebSocket that carries JSON, with the timeout, the worded failures and the
 * self-signed certificates of `request` in http.ts. Why a connection could not be made
 * isn't told apart here: a module that asks something over HTTP first gets that in words.
 */
export async function openSocket(base: string, path: string, timeoutMs = 8000): Promise<JsonSocket> {
  const ws = new WebSocket(joinPath(base, path).replace(/^http/i, 'ws'), { dispatcher: insecureAgent });
  const waiting = new Set<Waiting>();
  const failAll = () => {
    for (const w of waiting) w.reject(new IntegrationError(CONNECTION_LOST, true));
    waiting.clear();
  };
  ws.addEventListener('message', (e) => {
    let message: unknown;
    try {
      message = JSON.parse(String(e.data));
    } catch {
      return;
    }
    for (const w of waiting) {
      if (!w.isAnswer(message as never)) continue;
      waiting.delete(w);
      w.resolve(message as never);
    }
  });
  ws.addEventListener('close', failAll);

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new IntegrationError('no reply', true));
      ws.close();
    }, timeoutMs);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    });
    // Stays on for the connection's life: an 'error' is always followed by a 'close'.
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new IntegrationError("can't open a connection", true));
    });
  });

  return {
    get open() {
      return ws.readyState === WebSocket.OPEN;
    },
    ask(message, isAnswer, askTimeoutMs = timeoutMs) {
      return new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) return reject(new IntegrationError(CONNECTION_LOST, true));
        const timer = setTimeout(() => {
          waiting.delete(entry);
          reject(new IntegrationError('no reply', true));
        }, askTimeoutMs);
        const entry: Waiting = {
          isAnswer,
          resolve: (m) => (clearTimeout(timer), resolve(m)),
          reject: (e) => (clearTimeout(timer), reject(e)),
        };
        waiting.add(entry);
        ws.send(JSON.stringify(message));
      });
    },
    close() {
      failAll();
      ws.close();
    },
  };
}
