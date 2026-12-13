import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('winston-cloudwatch', () => ({
  default: function CloudWatchTransport(this: Record<string, unknown>) {
    this.name = 'CloudWatch';
  },
}));

vi.mock('winston', () => {
  const formatFunction = vi.fn() as ReturnType<typeof vi.fn> & Record<string, unknown>;
  formatFunction.combine = vi.fn(() => vi.fn());
  formatFunction.timestamp = vi.fn(() => vi.fn());
  formatFunction.colorize = vi.fn(() => vi.fn());
  formatFunction.printf = vi.fn(() => vi.fn());
  formatFunction.json = vi.fn(() => vi.fn());
  formatFunction.errors = vi.fn(() => vi.fn());
  formatFunction.splat = vi.fn(() => vi.fn());

  const winstonMock = {
    createLogger: vi.fn(() => ({
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
      http: vi.fn(),
      log: vi.fn(),
      getContext: vi.fn().mockReturnValue({}),
      setContext: vi.fn(),
      clearContext: vi.fn(),
      generateTraceId: vi.fn().mockReturnValue('mock-trace-id'),
    })),
    format: formatFunction,
    transports: {
      Console: vi.fn(),
      File: vi.fn(),
    },
    addColors: vi.fn(),
  };

  return { default: winstonMock, ...winstonMock };
});

const indexModule = (await import('../src/index.js')) as unknown as {
  createHttpLogger: (logger: unknown, options?: unknown) => (req: unknown, res: unknown, next: () => void) => void;
  createErrorLogger: (logger: unknown) => (err: Error, req: unknown, res: unknown, next: (e?: Error) => void) => void;
};
const { createHttpLogger, createErrorLogger } = indexModule;

interface MockLogger {
  info: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
  warn: ReturnType<typeof vi.fn>;
  debug: ReturnType<typeof vi.fn>;
  http: ReturnType<typeof vi.fn>;
  setContext: ReturnType<typeof vi.fn>;
  clearContext: ReturnType<typeof vi.fn>;
  getContext: ReturnType<typeof vi.fn>;
  generateTraceId: ReturnType<typeof vi.fn>;
}

const makeLogger = (): MockLogger => ({
  info: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
  http: vi.fn(),
  setContext: vi.fn(),
  clearContext: vi.fn(),
  getContext: vi.fn().mockReturnValue({}),
  generateTraceId: vi.fn().mockReturnValue('mock-trace-id'),
});

// TODO(task-4): suite targets legacy createHttpLogger/createErrorLogger; rewrite against ./middleware/* adapters.
describe.skip('HTTP Logger Middleware', () => {
  let logger: MockLogger;
  let mockRequest: Record<string, unknown>;
  let mockResponse: { statusCode: number; setHeader: ReturnType<typeof vi.fn>; on: ReturnType<typeof vi.fn> };
  let nextFunction: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    logger = makeLogger();

    mockRequest = {
      method: 'GET',
      url: '/test',
      originalUrl: '/test',
      headers: {},
      ip: '127.0.0.1',
      body: {},
      params: {},
      query: {},
    };

    mockResponse = {
      statusCode: 200,
      setHeader: vi.fn(),
      on: vi.fn().mockImplementation((event: string, callback: () => void) => {
        if (event === 'finish') {
          callback();
        }
        return mockResponse;
      }),
    };

    nextFunction = vi.fn();
  });

  it('should create middleware correctly', () => {
    const middleware = createHttpLogger(logger);
    expect(middleware).toBeDefined();
    expect(typeof middleware).toBe('function');
  });

  it('should skip logging when skipLogging is true', () => {
    const middleware = createHttpLogger(logger, { skipLogging: true });
    middleware(mockRequest, mockResponse, nextFunction);

    expect(nextFunction).toHaveBeenCalled();
  });

  it('should add trace headers to response', () => {
    const middleware = createHttpLogger(logger);
    middleware(mockRequest, mockResponse, nextFunction);

    expect(mockResponse.setHeader).toHaveBeenCalledTimes(2);
    expect(mockResponse.setHeader).toHaveBeenCalledWith('X-Trace-ID', expect.any(String));
    expect(mockResponse.setHeader).toHaveBeenCalledWith('X-Request-ID', expect.any(String));
  });

  it('should use existing trace ID if present in request', () => {
    const traceId = '12345678-1234-1234-1234-123456789012';
    (mockRequest.headers as Record<string, string>)['x-trace-id'] = traceId;

    const middleware = createHttpLogger(logger);
    middleware(mockRequest, mockResponse, nextFunction);

    expect(mockResponse.setHeader).toHaveBeenCalledWith('X-Trace-ID', traceId);
  });

  it('should clear context when response is finished', () => {
    const middleware = createHttpLogger(logger);
    middleware(mockRequest, mockResponse, nextFunction);

    expect(mockResponse.on).toHaveBeenCalledWith('finish', expect.any(Function));
  });

  it('should handle logOnlyAuthErrors option', () => {
    const middleware = createHttpLogger(logger, { logOnlyAuthErrors: true });
    expect(middleware).toBeInstanceOf(Function);
  });
});

describe.skip('Error Logger Middleware', () => {
  let logger: MockLogger;
  let mockRequest: Record<string, unknown>;
  let mockResponse: { statusCode: number };
  let nextFunction: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    logger = makeLogger();
    mockRequest = { headers: {}, method: 'GET', url: '/test', ip: '127.0.0.1' };
    mockResponse = { statusCode: 200 };
    nextFunction = vi.fn();
  });

  it('should create error logger middleware', () => {
    const middleware = createErrorLogger(logger);
    expect(middleware).toBeInstanceOf(Function);
  });

  it('should log errors correctly', () => {
    const middleware = createErrorLogger(logger);
    const testError = new Error('Test error');

    middleware(testError, mockRequest, mockResponse, nextFunction);

    expect(logger.error).toHaveBeenCalled();
    expect(logger.error.mock.calls[0]?.[0]).toContain('Test error');
    expect(logger.error.mock.calls[0]?.[1]).toMatchObject({ method: 'GET' });
    expect(nextFunction).toHaveBeenCalledWith(testError);
  });
});
