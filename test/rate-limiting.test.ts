import { performance } from 'node:perf_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RateLimiter } from '../src/rate-limiting.js';

describe('RateLimiter', () => {
  let now: number;

  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => { vi.restoreAllMocks(); });

  it('enforces the global limit across levels', () => {
    const limiter = new RateLimiter({ globalLimit: 2 });
    expect(limiter.checkRateLimit('info')).toEqual({ allowed: true, sampled: false });
    expect(limiter.checkRateLimit('error').allowed).toBe(true);
    expect(limiter.checkRateLimit('warn')).toEqual({
      allowed: false, sampled: false, reason: 'global-limit',
    });
  });

  it('isolates instance state and configuration', () => {
    const first = new RateLimiter({ globalLimit: 1 });
    const second = new RateLimiter({ globalLimit: 2 });
    first.checkRateLimit('info');
    expect(first.checkRateLimit('info').allowed).toBe(false);
    expect(second.checkRateLimit('info').allowed).toBe(true);
    expect(second.getRateLimitMetrics().totalLogs).toBe(1);
  });

  it('resets at the exact window boundary', () => {
    const limiter = new RateLimiter({ globalLimit: 1, windowMs: 100 });
    limiter.checkRateLimit('info');
    now = 99;
    expect(limiter.checkRateLimit('info').allowed).toBe(false);
    now = 100;
    expect(limiter.checkRateLimit('info').allowed).toBe(true);
    now = 10000;
    expect(limiter.checkRateLimit('info').allowed).toBe(true);
  });

  it('enforces per-level limits without blocking unrelated levels', () => {
    const limiter = new RateLimiter({ perLevelLimits: { info: 1, debug: 0 } });
    expect(limiter.checkRateLimit('debug')).toEqual({
      allowed: false, sampled: false, reason: 'level-limit',
    });
    expect(limiter.checkRateLimit('info').allowed).toBe(true);
    expect(limiter.checkRateLimit('info').reason).toBe('level-limit');
    expect(limiter.checkRateLimit('error').allowed).toBe(true);
  });

  it('never samples when the configured rate is zero', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    const limiter = new RateLimiter({ globalLimit: 1, samplingRates: { info: 0 } });
    limiter.checkRateLimit('info');
    expect(limiter.checkRateLimit('info').allowed).toBe(false);
    expect(random).not.toHaveBeenCalled();
  });

  it('always samples overflow at rate one and counts accepted logs', () => {
    const limiter = new RateLimiter({ globalLimit: 1, samplingRates: { info: 1 } });
    limiter.checkRateLimit('info');
    expect(limiter.checkRateLimit('info')).toEqual({
      allowed: true, sampled: true, reason: 'global-limit',
    });
    expect(limiter.getRateLimitMetrics()).toEqual({
      totalLogs: 2, droppedLogs: 0, sampledLogs: 1, rateLimitHits: 1, currentRate: 2,
    });
  });

  it('uses the configured probability only after exceeding a limit', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValueOnce(0.24).mockReturnValueOnce(0.25);
    const limiter = new RateLimiter({ globalLimit: 1, samplingRates: { info: 0.25 } });
    limiter.checkRateLimit('info');
    expect(random).not.toHaveBeenCalled();
    expect(limiter.checkRateLimit('info').sampled).toBe(true);
    expect(limiter.checkRateLimit('info').allowed).toBe(false);
    expect(limiter.getRateLimitMetrics()).toMatchObject({
      totalLogs: 3, droppedLogs: 1, sampledLogs: 1, rateLimitHits: 2,
    });
  });

  it('refreshes window metrics without losing cumulative counters', () => {
    const limiter = new RateLimiter({ globalLimit: 1 });
    limiter.checkRateLimit('info');
    limiter.checkRateLimit('info');
    now = 1000;
    expect(limiter.getRateLimitMetrics()).toEqual({
      totalLogs: 2, droppedLogs: 1, sampledLogs: 0, rateLimitHits: 1, currentRate: 0,
    });
  });

  it('resets counters and level limits explicitly', () => {
    const limiter = new RateLimiter({ perLevelLimits: { info: 1 } });
    limiter.checkRateLimit('info');
    limiter.checkRateLimit('info');
    limiter.resetRateLimit();
    expect(limiter.getRateLimitMetrics()).toEqual({
      totalLogs: 0, droppedLogs: 0, sampledLogs: 0, rateLimitHits: 0, currentRate: 0,
    });
    expect(limiter.checkRateLimit('info').allowed).toBe(true);
  });

  it('copies configuration at construction', () => {
    const options = { globalLimit: 1, perLevelLimits: { info: 1 } };
    const limiter = new RateLimiter(options);
    options.globalLimit = 100;
    options.perLevelLimits.info = 100;
    limiter.checkRateLimit('info');
    expect(limiter.checkRateLimit('info').allowed).toBe(false);
  });

  it('rejects invalid limits and sampling probabilities', () => {
    expect(() => new RateLimiter({ globalLimit: 0 })).toThrow();
    expect(() => new RateLimiter({ windowMs: -1 })).toThrow();
    expect(() => new RateLimiter({ samplingRates: { info: 1.1 } })).toThrow();
    expect(() => new RateLimiter({ perLevelLimits: { info: 0.5 } })).toThrow();
  });
});
