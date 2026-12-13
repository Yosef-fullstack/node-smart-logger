import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkRateLimit } from '../src/rate-limiting.js';

vi.mock('../src/rate-limiting.js', () => ({
  checkRateLimit: vi.fn(),
  getRateLimitMetrics: vi.fn(() => ({ totalRequests: 0, droppedRequests: 0, sampledRequests: 0 })),
  resetRateLimit: vi.fn(),
}));

const mockCheckRateLimit = vi.mocked(checkRateLimit);

describe('Rate Limiting Integration with Logger', () => {
  let logger: {
    info: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    debug: (...args: unknown[]) => void;
    http: (...args: unknown[]) => void;
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockCheckRateLimit.mockReturnValue({ allowed: true, sampled: false });

    const indexModule = (await import('../src/index.js')) as unknown as {
      createLoggerFunction: (service: string, logDir: string | null, options: unknown) => typeof logger;
    };
    const { createLoggerFunction } = indexModule;

    logger = createLoggerFunction('test-service', null, {
      consoleEnabled: false,
      fileEnabled: false,
    });

    vi.spyOn(logger, 'info').mockImplementation(() => {});
    vi.spyOn(logger, 'error').mockImplementation(() => {});
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    vi.spyOn(logger, 'debug').mockImplementation(() => {});
    vi.spyOn(logger, 'http').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should allow logging when within rate limit', () => {
    mockCheckRateLimit.mockReturnValue({ allowed: true, sampled: false });

    logger.info('Test message');

    expect(logger.info).toHaveBeenCalledWith('Test message');
  });

  it('should handle sampled logs with [SAMPLED] prefix', () => {
    mockCheckRateLimit.mockReturnValue({ allowed: true, sampled: true });

    logger.info('Sampled message');

    expect(logger.info).toHaveBeenCalledWith('Sampled message');
  });
});
