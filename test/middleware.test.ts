import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import express from 'express';
import Fastify, { type FastifyInstance } from 'fastify';
import Koa from 'koa';
import winston from 'winston';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '../src/index.js';
import { expressErrorLogger, expressRequestLogger } from '../src/middleware/express.js';
import { fastifyLogger } from '../src/middleware/fastify.js';
import { koaRequestLogger } from '../src/middleware/koa.js';
import type { ExtendedLogger } from '../src/types.js';

const resources: { close: () => Promise<unknown> }[] = [];

function captureLogger(): { logger: ExtendedLogger; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback): void {
      lines.push(chunk.toString().trimEnd());
      callback();
    },
  });
  const logger = createLogger('adapter-test', {
    level: 'http',
    console: false,
    transports: [new winston.transports.Stream({ stream })],
  });
  resources.push({ close: (): Promise<unknown> => logger.shutdown() });
  return { logger, lines };
}

async function listen(server: Server): Promise<number> {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  resources.push({
    close: (): Promise<unknown> => new Promise((resolve) => {
      server.close(() => { resolve(undefined); });
    }),
  });
  return (server.address() as AddressInfo).port;
}

afterEach(async () => {
  while (resources.length > 0) {
    const resource = resources.pop();
    if (resource !== undefined) await resource.close();
  }
});

async function waitForLines(lines: string[], count: number): Promise<void> {
  for (let attempt = 0; attempt < 50 && lines.length < count; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('Express adapter', () => {
  it('sets trace headers, scopes context and logs the response', async () => {
    const { logger, lines } = captureLogger();
    const app = express();
    app.use(expressRequestLogger(logger));
    app.get('/ok', (_req, res) => {
      res.json({ context: logger.getContext() });
    });
    const port = await listen(createServer(app));

    const response = await fetch(`http://127.0.0.1:${port}/ok`, {
      headers: { 'x-trace-id': 'trace-express', 'x-request-id': 'req-express' },
    });
    const body = await response.json() as { context: Record<string, unknown> };

    expect(response.headers.get('x-trace-id')).toBe('trace-express');
    expect(response.headers.get('x-request-id')).toBe('req-express');
    expect(body.context).toMatchObject({ traceId: 'trace-express', requestId: 'req-express' });
    await waitForLines(lines, 1);
    const record = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(record).toMatchObject({ level: 'http', service: 'adapter-test' });
    expect(record.request).toMatchObject({ method: 'GET', url: '/ok', statusCode: 200 });
    expect(logger.getContext()).toEqual({});
  });

  it('logs errors through expressErrorLogger', async () => {
    const { logger, lines } = captureLogger();
    const app = express();
    app.use(expressRequestLogger(logger));
    app.get('/fail', () => {
      throw new Error('express failure');
    });
    app.use(expressErrorLogger(logger));
    const port = await listen(createServer(app));

    const response = await fetch(`http://127.0.0.1:${port}/fail`);
    expect(response.status).toBe(500);
    await waitForLines(lines, 1);
    const errorRecord = lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((record) => record.level === 'error');
    expect(errorRecord?.error).toMatchObject({ name: 'Error', message: 'express failure' });
  });

  it('honors minStatusToLog', async () => {
    const { logger, lines } = captureLogger();
    const app = express();
    app.use(expressRequestLogger(logger, { minStatusToLog: 400 }));
    app.get('/ok', (_req, res) => { res.sendStatus(200); });
    const port = await listen(createServer(app));

    const response = await fetch(`http://127.0.0.1:${port}/ok`);
    expect(response.status).toBe(200);
    await waitForLines(lines, 1);
    expect(lines).toHaveLength(0);
  });

  it('supports skipLogging, user-agent, blank headers, and non-Error rejections', async () => {
    const { logger, lines } = captureLogger();
    const app = express();
    app.use(expressRequestLogger(logger, { skipLogging: true }));
    app.get('/ok', (_req, res) => { res.json({ traceId: logger.getContext().traceId }); });
    app.get('/non-error', (_req, _res, next) => { next('plain-error'); });
    app.use(expressErrorLogger(logger));
    const port = await listen(createServer(app));

    const okResponse = await fetch(`http://127.0.0.1:${port}/ok`, {
      headers: { 'x-trace-id': '   ', 'user-agent': 'vitest-agent' },
    });
    const okBody = await okResponse.json() as { traceId: string };
    expect(okBody.traceId).toMatch(/^[0-9a-f-]{36}$/);

    const errResponse = await fetch(`http://127.0.0.1:${port}/non-error`);
    expect(errResponse.status).toBe(500);
    await waitForLines(lines, 1);
    const errorRecord = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(errorRecord.error).toEqual({ message: 'plain-error' });
  });
});

describe('Fastify adapter', () => {
  async function start(logger: ExtendedLogger, options = {}): Promise<{ port: number; app: FastifyInstance }> {
    const app = Fastify();
    const hooks = fastifyLogger(logger, options);
    app.addHook('onRequest', hooks.onRequest);
    app.addHook('onResponse', hooks.onResponse);
    app.addHook('onError', hooks.onError);
    app.get('/ok', () => ({ context: logger.getContext() }));
    app.get('/fail', () => {
      throw new Error('fastify failure');
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    resources.push({ close: (): Promise<unknown> => app.close() });
    const address = app.server.address() as AddressInfo;
    return { port: address.port, app };
  }

  it('sets trace headers and logs the response', async () => {
    const { logger, lines } = captureLogger();
    const { port } = await start(logger);
    const response = await fetch(`http://127.0.0.1:${port}/ok`, {
      headers: { 'x-trace-id': 'trace-fastify' },
    });
    await response.json();

    expect(response.headers.get('x-trace-id')).toBe('trace-fastify');
    await waitForLines(lines, 1);
    const record = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(record.request).toMatchObject({ method: 'GET', url: '/ok', statusCode: 200 });
    expect(record.traceId).toBe('trace-fastify');
  });

  it('propagates setContext from async hooks and redacts relative URL query secrets', async () => {
    const { logger, lines } = captureLogger();
    const app = Fastify();
    const hooks = fastifyLogger(logger);
    app.addHook('onRequest', hooks.onRequest);
    app.addHook('onRequest', async () => {
      await Promise.resolve();
      logger.setContext({ userId: 'user-async' });
    });
    app.addHook('onResponse', hooks.onResponse);
    app.get('/ok', () => ({ context: logger.getContext() }));
    await app.listen({ port: 0, host: '127.0.0.1' });
    resources.push({ close: (): Promise<unknown> => app.close() });
    const { port } = app.server.address() as AddressInfo;

    const response = await fetch(`http://127.0.0.1:${port}/ok?token=topsecret&mode=read`);
    const body = await response.json() as { context: Record<string, unknown> };

    expect(body.context.userId).toBe('user-async');
    await waitForLines(lines, 1);
    const record = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(record.userId).toBe('user-async');
    expect(record.message).toBe('GET /ok?token=%5BREDACTED%5D&mode=read 200');
    expect(record.request).toMatchObject({ url: '/ok?token=%5BREDACTED%5D&mode=read' });
    expect(lines.join('')).not.toContain('topsecret');
  });

  it('logs errors via Fastify onError hook', async () => {
    const { logger, lines } = captureLogger();
    const { port } = await start(logger);

    const response = await fetch(`http://127.0.0.1:${port}/fail`);
    expect(response.status).toBe(500);
    await waitForLines(lines, 2);
    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records.some((record) => record.level === 'error')).toBe(true);
  });
});

describe('Koa adapter', () => {
  it('sets trace headers, logs errors and keeps request log in finally', async () => {
    const { logger, lines } = captureLogger();
    const app = new Koa();
    app.use(koaRequestLogger(logger));
    app.use((ctx) => {
      if (ctx.url === '/ok') {
        ctx.body = { context: logger.getContext() };
        return;
      }
      throw new Error('koa failure');
    });
    const port = await listen(createServer(app.callback()));

    const okResponse = await fetch(`http://127.0.0.1:${port}/ok`, {
      headers: { 'x-trace-id': 'trace-koa' },
    });
    const okBody = await okResponse.json() as { context: Record<string, unknown> };
    expect(okResponse.headers.get('x-trace-id')).toBe('trace-koa');
    expect(okBody.context.traceId).toBe('trace-koa');

    const failResponse = await fetch(`http://127.0.0.1:${port}/fail`);
    expect(failResponse.status).toBe(500);
    await waitForLines(lines, 2);

    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records.some((record) => record.level === 'error')).toBe(true);
    const failLog = records.find((record) => {
      const request = record.request as Record<string, unknown> | undefined;
      return request?.url === '/fail';
    });
    expect(failLog).toBeDefined();
  });
});
