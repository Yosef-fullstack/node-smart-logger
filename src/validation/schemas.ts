import { z } from 'zod';
import type { Logger } from 'winston';
import { JSON_FORMATS, LOG_FORMATS, LOG_LEVELS } from '../constants.js';

export const logLevelSchema = z.enum(LOG_LEVELS);

export const logFormatSchema = z.enum(LOG_FORMATS);

export const jsonFormatSchema = z.enum(JSON_FORMATS);

export const serviceNameSchema = z.string().trim().min(1).max(100);

const contextIdSchema = z.string().min(1).max(1024);
const positiveIntegerSchema = z.number().int().positive().safe();
const nonNegativeIntegerSchema = z.number().int().nonnegative().safe();
const timerDelaySchema = positiveIntegerSchema.max(2_147_483_647);

export const loggerContextSchema = z
  .object({
    traceId: contextIdSchema.optional(),
    requestId: contextIdSchema.optional(),
    operationId: contextIdSchema.optional(),
    deviceId: contextIdSchema.optional(),
    userId: contextIdSchema.optional(),
  })
  .passthrough();

export const rateLimitConfigSchema = z
  .object({
    globalLimit: positiveIntegerSchema.optional(),
    windowMs: positiveIntegerSchema.optional(),
    perLevelLimits: z.record(logLevelSchema, nonNegativeIntegerSchema).optional(),
    samplingRates: z
      .record(logLevelSchema, z.number().finite().min(0).max(1))
      .optional(),
  })
  .strict();

export const sanitizeOptionsSchema = z
  .object({
    redactKeys: z.array(z.string().min(1)).optional(),
    maxDepth: nonNegativeIntegerSchema.optional(),
    maxStringLength: positiveIntegerSchema.optional(),
  })
  .strict();

export const loggerTransportSchema: z.ZodType<Logger['transports'][number]> = z.custom<Logger['transports'][number]>(
  (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    'log' in value &&
    typeof value.log === 'function' &&
    'on' in value &&
    typeof value.on === 'function' &&
    'end' in value &&
    typeof value.end === 'function',
  { message: 'Expected a Winston transport with log, on, and end methods' },
);

export type LoggerOptionsShape = {
  level?: z.infer<typeof logLevelSchema> | undefined;
  format?: z.infer<typeof logFormatSchema> | undefined;
  jsonFormat?: z.infer<typeof jsonFormatSchema> | undefined;
  console?: 'stdout' | 'stderr' | false | undefined;
  files?: boolean | undefined;
  logDir?: string | undefined;
  transports?: Logger['transports'][number][] | undefined;
  rateLimit?: z.infer<typeof rateLimitConfigSchema> | false | undefined;
  sanitize?: z.infer<typeof sanitizeOptionsSchema> | undefined;
};

export const loggerOptionsSchema: z.ZodType<LoggerOptionsShape> = z
  .object({
    level: logLevelSchema.optional(),
    format: logFormatSchema.optional(),
    jsonFormat: jsonFormatSchema.optional(),
    console: z.union([z.enum(['stdout', 'stderr']), z.literal(false)]).optional(),
    files: z.boolean().optional(),
    logDir: z.string().min(1).optional(),
    transports: z.array(loggerTransportSchema).optional(),
    rateLimit: z.union([rateLimitConfigSchema, z.literal(false)]).optional(),
    sanitize: sanitizeOptionsSchema.optional(),
  })
  .strict()
  .superRefine((options, context): void => {
    if (options.jsonFormat === 'gcp' && options.format === 'text') {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['jsonFormat'],
        message: 'GCP JSON formatting cannot be combined with text output',
      });
    }
  });

export const shutdownOptionsSchema = z
  .object({
    timeoutMs: timerDelaySchema.optional(),
  })
  .strict();
