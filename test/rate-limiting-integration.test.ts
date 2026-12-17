import { Writable } from 'node:stream';
import winston from 'winston';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../src/index.js';

describe('Rate limiting integration', () => {
  it.each(['info', 'log', 'object'] as const)(
    'isolates logger limits and resets when using %s calls',
    async (method) => {
      const messages: string[] = [];
      const stream = new Writable({
        write(chunk: Buffer, _encoding, callback): void {
          messages.push(chunk.toString());
          callback();
        },
      });
      const loggers = ['first', 'second'].map((service) => createLogger(service, {
        console: false,
        transports: [new winston.transports.Stream({ stream })],
        rateLimit: { globalLimit: 1 },
      }));
      const [first, second] = loggers;
      if (first === undefined || second === undefined) throw new Error('Missing test logger');
      const emit = (logger: typeof first, message: string): void => {
        if (method === 'info') logger.info(message);
        else if (method === 'log') logger.log('info', message);
        else logger.log({ level: 'info', message });
      };
      try {
        emit(first, 'first-accepted');
        emit(first, 'first-dropped');
        emit(second, 'second-accepted');
        expect(first.getRateLimitMetrics()).toMatchObject({ totalLogs: 2, droppedLogs: 1 });
        expect(second.getRateLimitMetrics()).toMatchObject({ totalLogs: 1, droppedLogs: 0 });
        first.resetRateLimit();
        emit(first, 'first-after-reset');
        emit(second, 'second-dropped');
        expect(first.getRateLimitMetrics()).toMatchObject({ totalLogs: 1, droppedLogs: 0 });
        expect(second.getRateLimitMetrics()).toMatchObject({ totalLogs: 2, droppedLogs: 1 });
      } finally {
        await Promise.all(loggers.map((logger) => logger.shutdown()));
      }
      expect(messages).toHaveLength(3);
      const output = messages.join('');
      for (const accepted of ['first-accepted', 'second-accepted', 'first-after-reset']) {
        expect(output).toContain(accepted);
      }
      expect(output).not.toContain('dropped');
    },
  );
});
