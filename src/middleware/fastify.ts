import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ExtendedLogger } from '../types.js';
import { buildRequestContext, logRequest, logRequestError } from './common.js';

export interface FastifyLoggerOptions {
  /** Only log responses with statusCode >= this value. */
  minStatusToLog?: number;
  /** Skip request logging entirely (context still propagates). */
  skipLogging?: boolean;
}

export interface FastifyLoggerHooks {
  onRequest: (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;
  onResponse: (request: FastifyRequest, reply: FastifyReply, done: () => void) => void;
  onError: (request: FastifyRequest, reply: FastifyReply, error: Error, done: () => void) => void;
}

/**
 * Fastify hooks factory: register the returned hooks at the root
 * instance so they apply to all routes:
 *
 *   const hooks = fastifyLogger(logger);
 *   fastify.addHook('onRequest', hooks.onRequest);
 *   fastify.addHook('onResponse', hooks.onResponse);
 *   fastify.addHook('onError', hooks.onError);
 */
export function fastifyLogger(
  logger: ExtendedLogger,
  options: FastifyLoggerOptions = {},
): FastifyLoggerHooks {
  return {
    onRequest: (request, reply, done): void => {
      const context = buildRequestContext(logger, {
        traceId: request.headers['x-trace-id'],
        requestId: request.headers['x-request-id'],
      });
      logger.withOperationContext(context, () => {
        if (context.traceId !== undefined) void reply.header('X-Trace-ID', context.traceId);
        if (context.requestId !== undefined) void reply.header('X-Request-ID', context.requestId);
        done();
      });
    },

    onResponse: (request, reply, done): void => {
      if (!options.skipLogging) {
        logRequest(logger, {
          method: request.method,
          url: request.url,
          statusCode: reply.statusCode,
          durationMs: reply.elapsedTime,
          ip: request.ip,
          ...(request.headers['user-agent'] !== undefined
            ? { userAgent: request.headers['user-agent'] }
            : {}),
        }, options.minStatusToLog);
      }
      done();
    },

    onError: (request, _reply, error, done): void => {
      logRequestError(logger, error, { method: request.method, url: request.url });
      done();
    },
  };
}
