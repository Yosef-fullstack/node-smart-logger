import type { Context, Next } from 'koa';
import type { ExtendedLogger } from '../types.js';
import { buildRequestContext, logRequest, logRequestError } from './common.js';

export interface KoaLoggerOptions {
  /** Only log responses with statusCode >= this value. */
  minStatusToLog?: number;
  /** Skip request logging entirely (context still propagates). */
  skipLogging?: boolean;
}

/**
 * Koa middleware: propagates logger context, sets trace headers and
 * emits structured request/error logs.
 *
 * Usage: app.use(koaRequestLogger(logger));
 */
export function koaRequestLogger(
  logger: ExtendedLogger,
  options: KoaLoggerOptions = {},
): (ctx: Context, next: Next) => Promise<void> {
  return async (ctx, next): Promise<void> => {
    const context = buildRequestContext(logger, {
      traceId: ctx.headers['x-trace-id'],
      requestId: ctx.headers['x-request-id'],
    });
    const start = performance.now();

    await logger.withOperationContext(context, async () => {
      if (context.traceId !== undefined) ctx.set('X-Trace-ID', context.traceId);
      if (context.requestId !== undefined) ctx.set('X-Request-ID', context.requestId);

      try {
        await next();
      } catch (error) {
        logRequestError(logger, error, { method: ctx.method, url: ctx.url });
        throw error;
      } finally {
        if (!options.skipLogging) {
          logRequest(logger, {
            method: ctx.method,
            url: ctx.url,
            statusCode: ctx.status,
            durationMs: performance.now() - start,
            ip: ctx.ip,
            ...(ctx.headers['user-agent'] !== undefined
              ? { userAgent: ctx.headers['user-agent'] }
              : {}),
          }, options.minStatusToLog);
        }
      }
    });
  };
}
