import type { NextFunction, Request, Response } from 'express';
import type { ExtendedLogger } from '../types.js';
import { buildRequestContext, logRequest, logRequestError } from './common.js';

export interface ExpressLoggerOptions {
  /** Only log responses with statusCode >= this value. */
  minStatusToLog?: number;
  /** Skip logging entirely (context still propagates). */
  skipLogging?: boolean;
}

export function expressRequestLogger(
  logger: ExtendedLogger,
  options: ExpressLoggerOptions = {},
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next): void => {
    const context = buildRequestContext(logger, {
      traceId: req.headers['x-trace-id'],
      requestId: req.headers['x-request-id'],
    });
    const start = performance.now();

    logger.withOperationContext(context, () => {
      if (context.traceId !== undefined) res.setHeader('X-Trace-ID', context.traceId);
      if (context.requestId !== undefined) res.setHeader('X-Request-ID', context.requestId);

      if (!options.skipLogging) {
        res.on('finish', () => {
          logRequest(logger, {
            method: req.method,
            url: req.originalUrl,
            statusCode: res.statusCode,
            durationMs: performance.now() - start,
            ...(req.ip !== undefined ? { ip: req.ip } : {}),
            ...(req.headers['user-agent'] !== undefined
              ? { userAgent: req.headers['user-agent'] }
              : {}),
          }, options.minStatusToLog);
        });
      }

      next();
    });
  };
}

export function expressErrorLogger(
  logger: ExtendedLogger,
): (err: unknown, req: Request, res: Response, next: NextFunction) => void {
  return (err, req, _res, next): void => {
    logRequestError(logger, err, { method: req.method, url: req.originalUrl });
    next(err);
  };
}
