import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type WorkerPort = {
  onmessage?: (event: { data: Record<string, unknown> }) => void;
  postMessage(message: unknown): void;
  start?(): void;
};

function startWorker() {
  const source = readFileSync('public/assets/thanarah-session-worker.js', 'utf8');
  const workerScope: { onconnect?: (event: { ports: WorkerPort[] }) => void } = {};
  runInNewContext(source, {
    self: workerScope,
    atob,
    Date,
    JSON,
    Number,
  });

  const replies: Record<string, unknown>[] = [];
  const port: WorkerPort = {
    onmessage: undefined,
    postMessage(message) {
      replies.push(message as Record<string, unknown>);
    },
    start() {},
  };
  workerScope.onconnect?.({ ports: [port] });
  return {
    replies,
    send(data: Record<string, unknown>) {
      port.onmessage?.({ data });
    },
  };
}

function tokenWithExpiry(expiry: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: expiry })).toString('base64url');
  return `header.${payload}.signature`;
}

describe('Thanarah in-memory session worker', () => {
  it('shares a still-valid access token with the same tab and forgets it on request', () => {
    const worker = startWorker();
    const token = tokenWithExpiry(Math.floor(Date.now() / 1000) + 600);

    worker.send({ requestId: 'set-1', type: 'set', token });
    worker.send({ requestId: 'get-1', type: 'get' });
    worker.send({ requestId: 'clear-1', type: 'clear' });
    worker.send({ requestId: 'get-2', type: 'get' });

    expect(worker.replies).toEqual([
      { requestId: 'set-1', ok: true },
      { requestId: 'get-1', ok: true, accessToken: token },
      { requestId: 'clear-1', ok: true },
      { requestId: 'get-2', ok: true, accessToken: null },
    ]);
  });

  it('rejects expired or malformed tokens instead of reusing them', () => {
    const worker = startWorker();
    worker.send({
      requestId: 'expired',
      type: 'set',
      token: tokenWithExpiry(Math.floor(Date.now() / 1000) - 1),
    });
    worker.send({ requestId: 'expired-read', type: 'get' });
    worker.send({ requestId: 'malformed', type: 'set', token: 'not-a-jwt' });
    worker.send({ requestId: 'malformed-read', type: 'get' });

    expect(worker.replies).toEqual([
      { requestId: 'expired', ok: true },
      { requestId: 'expired-read', ok: true, accessToken: null },
      { requestId: 'malformed', ok: true },
      { requestId: 'malformed-read', ok: true, accessToken: null },
    ]);
  });
});
