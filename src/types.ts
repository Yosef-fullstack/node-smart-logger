import type { Logger } from 'winston';

import type { z } from 'zod';
import type { JSON_FORMATS, LOG_FORMATS, LOG_LEVELS } from './constants.js';
import type {
  loggerContextSchema,
  loggerOptionsSchema,
  loggerTransportSchema,
  rateLimitConfigSchema,
  sanitizeOptionsSchema,
  shutdownOptionsSchema,
} from './validation/schemas.js';

export type LogLevel = (typeof LOG_LEVELS)[number];
export type LogFormat = (typeof LOG_FORMATS)[number];
export type JsonFormat = (typeof JSON_FORMATS)[number];

export type LoggerContext = z.infer<typeof loggerContextSchema>;
export type RateLimitConfig = z.infer<typeof rateLimitConfigSchema>;
export type SanitizeOptions = z.infer<typeof sanitizeOptionsSchema>;
export type LoggerTransport = z.infer<typeof loggerTransportSchema>;
export type LoggerOptions = z.infer<typeof loggerOptionsSchema>;
export type ShutdownOptions = z.infer<typeof shutdownOptionsSchema>;

export interface RateLimitResult {
  allowed: boolean;
  sampled: boolean;
  reason?: 'global-limit' | 'level-limit';
}

export interface RateLimitMetrics {
  totalLogs: number;
  droppedLogs: number;
  sampledLogs: number;
  rateLimitHits: number;
  currentRate: number;
}

export interface ShutdownResult {
  timedOut: boolean;
  errors: readonly Error[];
}

export interface ExtendedLogger extends Logger {
  setContext(context: LoggerContext): void;
  getContext(): LoggerContext;
  clearContext(): void;
  generateTraceId(): string;
  withOperationContext(context?: LoggerContext): string;
  withOperationContext<T>(context: LoggerContext, callback: () => T): T;
  getRateLimitMetrics(): RateLimitMetrics;
  resetRateLimit(): void;
  shutdown(options?: ShutdownOptions): Promise<ShutdownResult>;
}
