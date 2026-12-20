import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import winston from 'winston';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger, createStreamTransport } from '../src/index.js';
import type { ExtendedLogger, LoggerOptions } from '../src/types.js';

const active: ExtendedLogger[] = [];

function capture(options: LoggerOptions = {}): { logger: ExtendedLogger; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback): void {
      lines.push(chunk.toString().trimEnd());
      callback();
    },
  });
  const logger = createLogger('test-service', {
    console: false,
    transports: [new winston.transports.Stream({ stream })],
    ...options,
  });
  active.push(logger);
  return { logger, lines };
}

function parse(line: string | undefined): Record<string, unknown> {
  if (line === undefined) throw new Error('Expected captured output');
  return JSON.parse(line) as Record<string, unknown>;
}

afterEach(async () => {
  await Promise.all(active.splice(0).map((logger) => logger.shutdown()));
});

describe('createLogger', () => {
  it('emits structured JSON with service and timestamp', async () => {
    const { logger, lines } = capture();
    logger.info('hello', { count: 2 });
    await logger.shutdown();
    expect(parse(lines[0])).toMatchObject({
      level: 'info', message: 'hello', service: 'test-service', count: 2,
      timestamp: expect.any(String),
    });
  });

  it('redacts nested metadata and preserves source objects', async () => {
    const { logger, lines } = capture();
    const metadata = { nested: { password: 'private-password' } };
    logger.info('hello', metadata);
    await logger.shutdown();
    expect(parse(lines[0]).nested).toEqual({ password: '[REDACTED]' });
    expect(lines.join('')).not.toContain('private-password');
    expect(metadata.nested.password).toBe('private-password');
  });

  it('enriches scoped logs without leaking context to subsequent messages', async () => {
    const { logger, lines } = capture();
    await logger.withOperationContext({ requestId: 'request' }, async () => {
      await Promise.resolve();
      logger.info('scoped');
    });
    logger.info('outside');
    await logger.shutdown();
    expect(parse(lines[0])).toMatchObject({ requestId: 'request', operationId: expect.any(String) });
    expect(parse(lines[1])).not.toHaveProperty('requestId');
    expect(parse(lines[1])).not.toHaveProperty('operationId');
  });

  it('maps GCP severity, stack and trace fields', async () => {
    const { logger, lines } = capture({ jsonFormat: 'gcp' });
    logger.withOperationContext({ traceId: 'projects/demo/traces/0123456789abcdef0123456789abcdef' }, () => {
      logger.error(new Error('failure'));
    });
    await logger.shutdown();
    const record = parse(lines[0]);
    expect(record).toMatchObject({ severity: 'ERROR', message: 'failure', stack_trace: expect.any(String) });
    expect(record['logging.googleapis.com/trace']).toBe('projects/demo/traces/0123456789abcdef0123456789abcdef');
    expect(record).not.toHaveProperty('level');
    expect(record).not.toHaveProperty('stack');
    expect(record).not.toHaveProperty('traceId');
  });

  it('formats text and escapes injected newlines', async () => {
    const { logger, lines } = capture({ format: 'text' });
    logger.info('hello\nworld');
    await logger.shutdown();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('info hello\\u000aworld');
  });

  it('filters messages by configured level', async () => {
    const { logger, lines } = capture({ level: 'warn' });
    logger.info('hidden');
    logger.error('visible');
    await logger.shutdown();
    expect(lines).toHaveLength(1);
    expect(parse(lines[0]).message).toBe('visible');
  });

  it('applies rate limiting without replacing logging methods', async () => {
    const { logger, lines } = capture({ rateLimit: { globalLimit: 1 } });
    logger.info('accepted');
    logger.info('dropped');
    await logger.shutdown();
    expect(lines).toHaveLength(1);
    expect(logger.getRateLimitMetrics()).toMatchObject({ totalLogs: 2, droppedLogs: 1 });
  });

  it('marks sampled overflow', async () => {
    const { logger, lines } = capture({ rateLimit: { globalLimit: 1, samplingRates: { info: 1 } } });
    logger.info('normal');
    logger.info('sampled');
    await logger.shutdown();
    expect(parse(lines[1])).toMatchObject({ message: 'sampled', sampled: true });
  });

  it('can disable rate limiting', async () => {
    const { logger, lines } = capture({ rateLimit: false });
    for (let index = 0; index < 1001; index++) logger.info('message');
    await logger.shutdown();
    expect(lines).toHaveLength(1001);
  });

  it('returns the same shutdown Promise', async () => {
    const { logger } = capture();
    const first = logger.shutdown();
    expect(logger.shutdown()).toBe(first);
    expect(await first).toEqual({ timedOut: false, errors: [] });
  });

  it('rejects missing outputs and incompatible format options', () => {
    expect(() => createLogger('service', { console: false })).toThrow('At least one');
    expect(() => createLogger('service', { format: 'text', jsonFormat: 'gcp' })).toThrow();
    expect(() => createLogger('')).toThrow();
  });

  it('supports silent mode without outputs and shuts down cleanly', async () => {
    const logger = createLogger('silent-service', { console: false, files: false, silent: true });
    logger.info('ignored');
    expect(await logger.shutdown()).toEqual({ timedOut: false, errors: [] });
  });

  it('captures logs via createStreamTransport without direct winston imports', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback): void {
        lines.push(chunk.toString().trimEnd());
        callback();
      },
    });
    const logger = createLogger('stream-service', {
      console: false,
      transports: [createStreamTransport(stream)],
    });
    logger.info('via-helper', { ok: true });
    expect(await logger.shutdown()).toEqual({ timedOut: false, errors: [] });
    expect(parse(lines[0])).toMatchObject({ service: 'stream-service', message: 'via-helper', ok: true });
  });

  it('resets rate limit counters and supports file and stderr outputs', async () => {
    const { logger, lines } = capture({ rateLimit: { globalLimit: 1 } });
    logger.info('first');
    logger.info('dropped');
    logger.resetRateLimit();
    logger.info('after-reset');
    await logger.shutdown();
    expect(lines).toHaveLength(2);
    expect(parse(lines[1]).message).toBe('after-reset');

    const stderrLogger = createLogger('stderr-service', { console: 'stderr' });
    expect(await stderrLogger.shutdown()).toEqual({ timedOut: false, errors: [] });

    const directory = mkdtempSync(path.join(tmpdir(), 'smart-logger-'));
    try {
      const fileLogger = createLogger('file-service', {
        console: false,
        files: true,
        logDir: directory,
      });
      fileLogger.info('persisted');
      expect(await fileLogger.shutdown()).toEqual({ timedOut: false, errors: [] });
      const content = readFileSync(path.join(directory, 'application.log'), 'utf8');
      expect(content).toContain('persisted');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
