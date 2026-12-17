import type { ExtendedLogger, LoggerContext } from '../types.js';

export interface RequestIds {
  traceId?: unknown;
  requestId?: unknown;
}

export interface RequestLogFields {
  method: string;
  url: string;
  statusCode: number;
  durationMs: number;
  ip?: string;
  userAgent?: string;
}

function headerToId(value: unknown): string | undefined {
  const raw: unknown = Array.isArray(value) ? (value as readonly unknown[])[0] : value;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function buildRequestContext(logger: ExtendedLogger, ids: RequestIds): LoggerContext {
  return {
    traceId: headerToId(ids.traceId) ?? logger.generateTraceId(),
    requestId: headerToId(ids.requestId) ?? logger.generateTraceId(),
  };
}

export function logRequest(
  logger: ExtendedLogger,
  fields: RequestLogFields,
  minStatusToLog?: number,
): void {
  if (minStatusToLog !== undefined && fields.statusCode < minStatusToLog) {
    return;
  }
  const { method, url, statusCode, durationMs, ip, userAgent } = fields;
  const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'http';
  logger.log(level, `${method} ${url} ${statusCode}`, {
    request: {
      method,
      url,
      statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
      ...(ip !== undefined ? { ip } : {}),
      ...(userAgent !== undefined ? { userAgent } : {}),
    },
  });
}

export function logRequestError(
  logger: ExtendedLogger,
  error: unknown,
  request: Pick<RequestLogFields, 'method' | 'url'>,
): void {
  logger.error('Request error', {
    error:
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : { message: String(error) },
    request: { method: request.method, url: request.url },
  });
}
