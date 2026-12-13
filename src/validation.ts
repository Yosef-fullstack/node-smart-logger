// Types (interface) for logger context
interface LoggerContext {
  traceId?: string;
  requestId?: string;
  operationId?: string;
  deviceId?: string;
  userId?: string;
  [key: string]: any;
}

/**
 * Validates and sanitizes a string to prevent log injection
 * @param input - String to sanitize
 * @returns Sanitized string
 */
export function sanitizeForLogging(input: unknown): string {
  const str = typeof input === 'string' ? input : String(input);
  return str
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/\0/g, '\\0');
}

/**
 * Validates logger context data
 * @param context - Context data to validate
 * @returns Validated context data
 */
export function validateLoggerContext(context: Partial<LoggerContext>): LoggerContext {
  const validatedContext: LoggerContext = {};

  const isUuid = (val: unknown): val is string =>
    typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

  // Preserve known keys with rules
  if (context.traceId && isUuid(context.traceId)) {
    validatedContext.traceId = sanitizeForLogging(context.traceId);
  }

  if (typeof context.requestId === 'string') {
    validatedContext.requestId = sanitizeForLogging(context.requestId);
  }

  if (context.operationId && isUuid(context.operationId)) {
    validatedContext.operationId = sanitizeForLogging(context.operationId);
  }

  if (typeof context.deviceId === 'string') {
    validatedContext.deviceId = sanitizeForLogging(context.deviceId);
  }

  if (typeof context.userId === 'string') {
    validatedContext.userId = sanitizeForLogging(context.userId);
  }

  // Accept arbitrary additional safe keys (strings sanitized; numbers/booleans kept)
  for (const [key, value] of Object.entries(context)) {
    if (key in validatedContext) continue;
    if (['traceId', 'requestId', 'operationId', 'deviceId', 'userId'].includes(key)) continue;

    if (typeof value === 'string') {
      validatedContext[key] = sanitizeForLogging(value);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      validatedContext[key] = value;
    }
    // Other types (objects/functions/symbols) are ignored to keep logs safe and small
  }

  return validatedContext;
}

/**
 * Validates service name
 * @param service - Service name to validate
 * @returns Validated service name
 */
export function validateServiceName(service: unknown): string {
  if (typeof service !== 'string' || service.trim() === '') {
    return 'default';
  }

  const trimmedService = service.trim();
  return sanitizeForLogging(trimmedService.substring(0, 100));
}

/**
 * Validates log level
 * @param level - Log level to validate
 * @returns Validated log level
 */
export function validateLogLevel(level: unknown): string {
  const validLevels = ['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly'];

  if (typeof level !== 'string') {
    return 'info';
  }

  const lowerLevel = level.toLowerCase();
  return validLevels.includes(lowerLevel) ? lowerLevel : 'info';
}
