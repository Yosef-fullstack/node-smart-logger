import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRateLimit, resetRateLimit } from '../src/rate-limiting.js';

describe('Rate Limiting', () => {
  let currentTime = 1000000;

  const isAllowed = (): boolean => checkRateLimit().allowed;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(currentTime);
    resetRateLimit(currentTime);
  });

  afterEach(() => {
    resetRateLimit(currentTime);
    vi.useRealTimers();
  });

  it('should allow first log within rate limit', () => {
    expect(isAllowed()).toBe(true);
  });

  it('should allow logs up to rate limit', () => {
    for (let i = 0; i < 1000; i++) {
      expect(isAllowed()).toBe(true);
    }
  });

  it('should reject log when rate limit exceeded', () => {
    for (let i = 0; i < 1000; i++) {
      checkRateLimit();
    }
    expect(isAllowed()).toBe(false);
  });

  it('should reset counter after time window', () => {
    for (let i = 0; i < 1000; i++) {
      checkRateLimit();
    }
    expect(isAllowed()).toBe(false);

    currentTime += 1001;
    vi.setSystemTime(currentTime);
    expect(isAllowed()).toBe(true);
  });

  it('should handle reset limits correctly', () => {
    for (let i = 0; i < 600; i++) {
      checkRateLimit();
    }

    resetRateLimit();

    for (let i = 0; i < 402; i++) {
      checkRateLimit();
    }
    expect(isAllowed()).toBe(true);
  });

  it('should handle rapid time changes', () => {
    for (let i = 0; i < 500; i++) {
      checkRateLimit();
    }

    currentTime += 2000;
    vi.setSystemTime(currentTime);

    for (let i = 0; i < 1000; i++) {
      expect(isAllowed()).toBe(true);
    }
    expect(isAllowed()).toBe(false);
  });

  it('should maintain correct state across multiple time windows', () => {
    for (let i = 0; i < 1000; i++) {
      checkRateLimit();
    }

    currentTime += 1001;
    vi.setSystemTime(currentTime);

    for (let i = 0; i < 1000; i++) {
      expect(isAllowed()).toBe(true);
    }
    expect(isAllowed()).toBe(false);

    currentTime += 1001;
    vi.setSystemTime(currentTime);
    expect(isAllowed()).toBe(true);
  });

  it('should handle time window reset correctly', () => {
    resetRateLimit(1000);
    currentTime = 1000;
    vi.setSystemTime(currentTime);

    expect(isAllowed()).toBe(true);

    for (let i = 1; i < 1000; i++) {
      expect(isAllowed()).toBe(true);
    }
    expect(isAllowed()).toBe(false);

    currentTime = 2001;
    vi.setSystemTime(currentTime);
    expect(isAllowed()).toBe(true);
  });

  it('should handle multiple rapid resets', () => {
    checkRateLimit();

    for (let i = 0; i < 5; i++) {
      currentTime += 1001;
      vi.setSystemTime(currentTime);
      expect(isAllowed()).toBe(true);
    }
  });

  it('should handle concurrent access simulation', () => {
    const results = [];
    for (let i = 0; i < 10; i++) {
      results.push(isAllowed());
    }
    expect(results.every(Boolean)).toBe(true);

    for (let i = 0; i < 990; i++) {
      checkRateLimit();
    }
    expect(isAllowed()).toBe(false);
  });

  it('should handle exact boundary conditions', () => {
    for (let i = 0; i < 1000; i++) {
      expect(isAllowed()).toBe(true);
    }
    expect(isAllowed()).toBe(false);

    currentTime += 1001;
    vi.setSystemTime(currentTime);
    expect(isAllowed()).toBe(true);
  });

  it('should maintain correct state isolation', () => {
    expect(isAllowed()).toBe(true);

    currentTime += 2000;
    vi.setSystemTime(currentTime);
    expect(isAllowed()).toBe(true);
  });

  it('should handle large time jumps', () => {
    for (let i = 0; i < 1000; i++) {
      checkRateLimit();
    }

    currentTime += 1000000;
    vi.setSystemTime(currentTime);

    for (let i = 0; i < 1000; i++) {
      expect(isAllowed()).toBe(true);
    }
  });
});
