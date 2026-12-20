import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import winston from 'winston';
import { LOG_LEVELS } from '../constants.js';
import { createContextManager } from '../context.js';
import { RateLimiter } from '../rate-limiting.js';
import type { ExtendedLogger, LogLevel, LoggerOptions, LoggerTransport } from '../types.js';
import { createSanitizer } from '../validation/sanitize.js';
import { loggerOptionsSchema, serviceNameSchema } from '../validation/schemas.js';
import { createShutdown } from './shutdown.js';

export function createStreamTransport(stream: Writable): LoggerTransport {
  return new winston.transports.Stream({ stream });
}

const GCP_SEVERITY: Record<LogLevel, string> = {
  critical: 'CRITICAL',
  alert: 'ALERT',
  error: 'ERROR',
  warn: 'WARNING',
  info: 'INFO',
  http: 'INFO',
  verbose: 'DEBUG',
  debug: 'DEBUG',
  silly: 'DEBUG',
};

export function createLogger(service: string, options: LoggerOptions = {}): ExtendedLogger {
  const serviceName = serviceNameSchema.parse(service);
  const config = loggerOptionsSchema.parse(options);
  const context = createContextManager();
  const sanitize = createSanitizer(config.sanitize);
  const limiter = new RateLimiter(config.rateLimit === false ? {} : config.rateLimit);
  const levels = Object.fromEntries(LOG_LEVELS.map((level, index) => [level, index]));
  let shuttingDown = false;

  const enrich = winston.format((info) => {
    if (shuttingDown) return false;
    const level = info.level as LogLevel;
    const limit = config.rateLimit === false
      ? { allowed: true, sampled: false }
      : limiter.checkRateLimit(level);
    if (!limit.allowed) return false;

    const fields: Record<string, unknown> = {
      ...context.getContext(),
      ...info,
      service: serviceName,
      ...(limit.sampled ? { sampled: true } : {}),
    };
    const sanitized = sanitize(fields);
    if (typeof sanitized !== 'object' || sanitized === null || Array.isArray(sanitized)) {
      return false;
    }
    for (const key of Object.keys(info)) {
      Reflect.deleteProperty(info, key);
    }
    Object.assign(info, sanitized);
    info.level = level;

    if (config.jsonFormat === 'gcp') {
      info.severity = GCP_SEVERITY[level];
      Reflect.deleteProperty(info, 'level');
      if (Object.hasOwn(info, 'stack')) {
        info.stack_trace = info.stack;
        Reflect.deleteProperty(info, 'stack');
      }
      if (Object.hasOwn(info, 'traceId')) {
        info['logging.googleapis.com/trace'] = info.traceId;
        Reflect.deleteProperty(info, 'traceId');
      }
    }
    return info;
  });

  const format = config.format === 'text'
    ? winston.format.printf((info): string => {
        const { timestamp, level, message, ...metadata } = info;
        return `${String(timestamp)} ${level} ${String(message)} ${JSON.stringify(metadata)}`;
      })
    : winston.format.json();

  const transports: winston.Logger['transports'] = [...(config.transports ?? [])];
  if (config.console !== false && config.silent !== true) {
    transports.push(new winston.transports.Console({
      stderrLevels: config.console === 'stderr' ? [...LOG_LEVELS] : [],
      consoleWarnLevels: [],
    }));
  }
  if (config.files === true && config.silent !== true) {
    const directory = path.resolve(config.logDir ?? 'logs');
    mkdirSync(directory, { recursive: true });
    transports.push(new winston.transports.File({
      filename: path.join(directory, 'application.log'),
    }));
  }
  if (transports.length === 0) {
    if (config.silent === true) {
      transports.push(createStreamTransport(new Writable({
        write(_chunk, _encoding, callback): void {
          callback();
        },
      })));
    } else {
      throw new Error('At least one logger output must be enabled');
    }
  }

  const logger = winston.createLogger({
    levels,
    level: config.level ?? 'info',
    silent: config.silent === true,
    format: winston.format.combine(
      winston.format.errors({ stack: true }),
      enrich(),
      winston.format.timestamp(),
      format,
    ),
    transports,
    exitOnError: false,
  });

  const shutdown = createShutdown([
    (): Promise<void> => new Promise((resolve, reject): void => {
      const cleanup = (): void => {
        logger.off('finish', onFinish);
        logger.off('error', onError);
      };
      const onError = (error: Error): void => {
        cleanup();
        reject(error);
      };
      const onFinish = (): void => {
        cleanup();
        try {
          logger.close();
          resolve();
        } catch (error) {
          reject(error instanceof Error ? error : new Error('Logger close failed'));
        }
      };
      logger.once('finish', onFinish);
      logger.once('error', onError);
      logger.end();
    }),
  ]);

  return Object.assign(logger, {
    setContext: context.setContext,
    getContext: context.getContext,
    clearContext: context.clearContext,
    generateTraceId: context.generateTraceId,
    withOperationContext: context.withOperationContext,
    getRateLimitMetrics: (): ReturnType<RateLimiter['getRateLimitMetrics']> => limiter.getRateLimitMetrics(),
    resetRateLimit: (): void => { limiter.resetRateLimit(); },
    shutdown: (shutdownOptions = {}) => {
      const pending = shutdown(shutdownOptions);
      shuttingDown = true;
      return pending;
    },
  });
}
