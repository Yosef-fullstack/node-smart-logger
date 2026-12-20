import { describe, expect, it } from 'vitest';
import winston from 'winston';
import { JSON_FORMATS, LOG_FORMATS, LOG_LEVELS } from '../src/constants.js';
import {
  jsonFormatSchema,
  logFormatSchema,
  logLevelSchema,
  loggerContextSchema,
  loggerOptionsSchema,
  loggerTransportSchema,
  rateLimitConfigSchema,
  sanitizeOptionsSchema,
  serviceNameSchema,
  shutdownOptionsSchema,
} from '../src/validation/schemas.js';

describe('validation schemas', () => {
  it('accepts every declared enum value', () => {
    for (const level of LOG_LEVELS) expect(logLevelSchema.parse(level)).toBe(level);
    for (const format of LOG_FORMATS) expect(logFormatSchema.parse(format)).toBe(format);
    for (const format of JSON_FORMATS) expect(jsonFormatSchema.parse(format)).toBe(format);
    expect(logLevelSchema.safeParse('unknown').success).toBe(false);
    expect(jsonFormatSchema.safeParse('azure').success).toBe(false);
  });

  it('trims service names and rejects empty or oversized names', () => {
    expect(serviceNameSchema.parse(' service ')).toBe('service');
    for (const value of ['', ' ', 'a'.repeat(101), null, 123]) {
      expect(serviceNameSchema.safeParse(value).success).toBe(false);
    }
  });

  it('preserves custom context fields and accepts non-UUID trace IDs', () => {
    const context = { traceId: '0123456789abcdef0123456789abcdef', custom: { count: 2 } };
    expect(loggerContextSchema.parse(context)).toEqual(context);
    expect(loggerContextSchema.safeParse({ traceId: '' }).success).toBe(false);
    expect(loggerContextSchema.safeParse({ requestId: 12 }).success).toBe(false);
  });

  it('accepts disabled outputs and rate limiting as options', () => {
    const options = { console: false, files: false, rateLimit: false };
    expect(loggerOptionsSchema.parse(options)).toEqual(options);
  });

  it('rejects unknown option keys and conflicting formats', () => {
    expect(loggerOptionsSchema.safeParse({ consoleEnabled: true }).success).toBe(false);
    expect(loggerOptionsSchema.safeParse({ format: 'text', jsonFormat: 'gcp' }).success).toBe(false);
    expect(loggerOptionsSchema.safeParse({ format: 'json', jsonFormat: 'gcp' }).success).toBe(true);
  });

  it('validates limits and probability boundaries', () => {
    expect(rateLimitConfigSchema.safeParse({
      globalLimit: 1, windowMs: 1, perLevelLimits: { debug: 0 }, samplingRates: { info: 0, error: 1 },
    }).success).toBe(true);
    for (const options of [
      { globalLimit: 0 }, { windowMs: Infinity }, { globalLimit: 1.5 },
      { samplingRates: { info: NaN } }, { samplingRates: { info: -0.1 } },
      { perLevelLimits: { unknown: 1 } }, { unknown: true },
    ]) {
      expect(rateLimitConfigSchema.safeParse(options).success).toBe(false);
    }
  });

  it('validates sanitizer options', () => {
    expect(sanitizeOptionsSchema.safeParse({ maxDepth: 0, maxStringLength: 1, redactKeys: ['email'] }).success).toBe(true);
    expect(sanitizeOptionsSchema.safeParse({ redactKeys: [''] }).success).toBe(false);
    expect(sanitizeOptionsSchema.safeParse({ maxDepth: -1 }).success).toBe(false);
    expect(sanitizeOptionsSchema.safeParse({ maxStringLength: 0 }).success).toBe(false);
  });

  it('bounds timeout to the supported Node timer range', () => {
    expect(shutdownOptionsSchema.parse({ timeoutMs: 2_147_483_647 })).toEqual({ timeoutMs: 2_147_483_647 });
    for (const timeoutMs of [0, -1, 0.5, NaN, Infinity, 2_147_483_648]) {
      expect(shutdownOptionsSchema.safeParse({ timeoutMs }).success).toBe(false);
    }
  });

  it('checks transport structure without requiring a cloud SDK', () => {
    const transport = new winston.transports.Console();
    try {
      expect(loggerTransportSchema.parse(transport)).toBe(transport);
      for (const value of [
        null,
        {},
        { log: (): void => {} },
        { log: (): void => {}, on: (): void => {}, end: (): void => {} },
      ]) {
        expect(loggerTransportSchema.safeParse(value).success).toBe(false);
      }
    } finally {
      transport.destroy();
    }
  });
});
