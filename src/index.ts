import * as winston from 'winston';
import morgan from 'morgan';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { AsyncLocalStorage } from 'async_hooks';
import 'winston-cloudwatch';
import { v4 as uuidv4 } from 'uuid';
import { Request, Response, NextFunction } from 'express';
import { validateLoggerContext, sanitizeForLogging, validateLogLevel } from './validation';
import { shutdownLogger } from './graceful-shutdown';
import { checkRateLimit, getRateLimitMetrics, resetRateLimit } from './rate-limiting';

// Types (interface) for logger context
interface LoggerContext {
    traceId?: string;
    requestId?: string;
    operationId?: string;
    deviceId?: string;
    userId?: string;
    [key: string]: any;
}

// Options (interface) for creation of the logger.
interface LoggerOptions {
    level?: string;
    logDir?: string;
    consoleEnabled?: boolean;
    fileEnabled?: boolean;
}

// Options for HTTP logger middleware.
interface HttpLoggerOptions {
    format?: string;
    logOnlyAuthErrors?: boolean;
    skipLogging?: boolean;
}

// Interface extension for winston.Logger
interface ExtendedLogger extends winston.Logger {
    setContext: (context: LoggerContext) => void;
    getContext: () => LoggerContext;
    clearContext: () => void;
    generateTraceId: () => string;
    withOperationContext: (contextData?: LoggerContext, callback?: () => void) => any;
    shutdown: () => Promise<void>;
    getRateLimitMetrics: () => ReturnType<typeof getRateLimitMetrics>;
    resetRateLimit: () => void;
}

// Creating AsyncLocalStorage for storing the logging context
const asyncLocalStorage = new AsyncLocalStorage<LoggerContext>();

const levels = {
    critical: 0,
    alert: 1,
    error: 2,
    warn: 3,
    info: 4,
    http: 5,
    debug: 6,
};

const colors = {
    critical: 'red',
    alert: 'red',
    error: 'magenta',
    warn: 'yellow',
    info: 'green',
    http: 'cyan',
    debug: 'blue',
};
winston.addColors(colors);

/**
 * Generates a unique identifier for tracking requests
 * @returns {string} Unique identifier
 */
function generateTraceId(): string {
    return uuidv4();
}

/**
 * Sets the context for the current request or operation.
 * @param {LoggerContext} context - Object with context data.
 */
function setContext(context: LoggerContext): void {
    // Validate and sanitize context data
    const validatedContext = validateLoggerContext(context);
    const currentContext = asyncLocalStorage.getStore() || {};
    asyncLocalStorage.enterWith({ ...currentContext, ...validatedContext });
}

/**
 * Gets the current logging context.
 * @returns {LoggerContext} Current logging context
 */
function getContext(): LoggerContext {
    return asyncLocalStorage.getStore() || {};
}

/**
 * Clears the context for the current request
 */
function clearContext(): void {
    asyncLocalStorage.enterWith({});
}

/**
 * @param {string} service
 * @param {string|null} customLogDir
 * @param {LoggerOptions} options - Additional options for the logger
 * @returns {ExtendedLogger}
 */
function createLoggerFunction(service: string, customLogDir: string | null = null, options: LoggerOptions = {}): ExtendedLogger {
    // Validate service name
    if (!service) {
        service = 'default';
        console.warn('Logger service name not provided, using "default".');
    }

    const env = process.env.NODE_ENV || 'development';
    const hostname = os.hostname();

    // Resolve level with precedence: options.level > LOG_LEVEL > NODE_ENV default
    const resolvedLevel = options.level
        ? validateLogLevel(options.level)
        : (process.env.LOG_LEVEL ? validateLogLevel(process.env.LOG_LEVEL) : (env === 'development' ? 'debug' : 'info'));

    // Resolve base log directory: options.logDir > customLogDir > LOG_DIR > ./logs
    let baseDir: string;
    const envLogDir = process.env.LOG_DIR;
    const selectedLogDir = options.logDir || customLogDir || envLogDir || 'logs';

    if (selectedLogDir && path.isAbsolute(selectedLogDir)) {
        baseDir = selectedLogDir;
    } else {
        baseDir = path.resolve(process.cwd(), selectedLogDir);
    }

    const logDir = path.join(baseDir, service);

    if (!fs.existsSync(logDir)) {
        try {
            fs.mkdirSync(logDir, { recursive: true });
        } catch (err) {
            console.error(`Failed to create log directory ${logDir}:`, err);
        }
    }

    // Determine format based on LOG_FORMAT environment variable
    const logFormat = process.env.LOG_FORMAT || 'text';

    const consoleFormat = winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss:ms' }),
        winston.format.colorize({ all: true }),
        winston.format.printf(
            (info: any) => {
                const context = getContext();
                const traceId = context.traceId || '-';
                const operationId = context.operationId || '-';
                // Sanitize message to prevent log injection
                const sanitizedMessage = sanitizeForLogging(info.message);
                const opStr = operationId !== '-' ? ` [op:${operationId}]` : '';
                return `${info.timestamp} [${service}] ${info.level} [${traceId}]${opStr}: ${sanitizedMessage}${info.stack ? '\n' + info.stack : ''}`;
            }
        )
    );

    const fileFormat = winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss:ms' }),
        logFormat === 'json' ? winston.format.json() : winston.format.printf(
            (info: any) => {
                const context = getContext();
                const traceId = context.traceId || '-';
                const operationId = context.operationId || '-';
                const deviceId = context.deviceId || '-';
                const userId = context.userId || '-';

                let contextStr = `[trace:${traceId}]`;
                if (operationId !== '-') contextStr += ` [op:${operationId}]`;
                if (deviceId !== '-') contextStr += ` [device:${deviceId}]`;
                if (userId !== '-') contextStr += ` [user:${userId}]`;

                // Sanitize message to prevent log injection
                const sanitizedMessage = sanitizeForLogging(info.message);

                return `${info.timestamp} [${info.service}] ${info.level.toUpperCase()} ${contextStr}: ${sanitizedMessage}${info.stack ? '\n' + info.stack : ''}`;
            }
        )
    );

    const cloudwatchFormat = winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
    );

    const addMetadata = winston.format((info: any) => {
        const context = getContext();
        info.service = service;
        info.hostname = hostname;
        info.environment = env;

        // Merge entire validated context into info (includes operationId and custom keys)
        if (context && typeof context === 'object') {
            Object.assign(info, context);
        }

        // Sanitize message to prevent log injection
        if (info.message) {
            info.message = sanitizeForLogging(info.message);
        }

        // Optionally sanitize top-level string meta fields
        for (const key of Object.keys(info)) {
            if (typeof info[key] === 'string' && key !== 'stack') {
                info[key] = sanitizeForLogging(info[key]);
            }
        }

        return info;
    });

    const transports: winston.Transports[] = [];

    // Console transport (toggle via options.consoleEnabled; default on)
    if (options.consoleEnabled !== false) {
        transports.push(
            new winston.transports.Console({
                format: consoleFormat,
            })
        );
    }

    // File transports (toggle via options.fileEnabled; default on)
    if (options.fileEnabled !== false) {
        transports.push(
            new winston.transports.File({
                filename: path.join(logDir, 'error.log'),
                level: 'error',
                format: winston.format.combine(
                    addMetadata(),
                    fileFormat
                ),
                maxsize: 10 * 1024 * 1024, // 10MB
                maxFiles: 5,
                tailable: true,
                zippedArchive: true
            })
        );

        transports.push(
            new winston.transports.File({
                filename: path.join(logDir, 'combined.log'),
                format: winston.format.combine(
                    addMetadata(),
                    fileFormat
                ),
                maxsize: 10 * 1024 * 1024, // 10MB
                maxFiles: 5,
                tailable: true,
                zippedArchive: true
            })
        );
    }

    // Add CloudWatch transport if configured
    if (process.env.AWS_CLOUDWATCH_ENABLED === 'true') {
        try {
            transports.push(
                new winston.transports.CloudWatch({
                    logGroupName: process.env.AWS_CLOUDWATCH_GROUP || `IoTMonSys-${service}`,
                    logStreamName: process.env.AWS_CLOUDWATCH_STREAM || `${hostname}-${new Date().toISOString().slice(0, 10)}`,
                    awsRegion: process.env.AWS_REGION || 'us-east-1',
                    format: winston.format.combine(
                        addMetadata(),
                        cloudwatchFormat
                    ),
                })
            );
        } catch (err) {
            console.error('Failed to initialize CloudWatch transport:', err);
        }
    }

    const logger = winston.createLogger({
        level: resolvedLevel,
        levels,
        format: winston.format.combine(
            winston.format.errors({ stack: true }),
            addMetadata()
        ),
        transports,
        exitOnError: false,
    }) as ExtendedLogger;

    // Create rate limiting wrapper for logger methods
    const createRateLimitedMethod = (originalMethod: Function, level: string) => {
        return function(this: ExtendedLogger, message: string, ...args: any[]) {
            const shouldLog = checkRateLimit(level as any);

            if (shouldLog.allowed && shouldLog.sampled) {
                // Log with sampling indicator
                const sampledMessage = `[SAMPLED] ${message}`;
                return originalMethod.call(this, sampledMessage, ...args);
            } else if (shouldLog.allowed) {
                // Log normally
                return originalMethod.call(this, message, ...args);
            }
            // Rate limited - don't log
            return undefined;
        };
    };

    // Store original methods before wrapping
    const originalInfo = logger.info.bind(logger);
    const originalError = logger.error.bind(logger);
    const originalWarn = logger.warn.bind(logger);
    const originalDebug = logger.debug.bind(logger);
    const originalHttp = logger.http.bind(logger);

    // Apply rate limiting to all logger methods
    logger.info = createRateLimitedMethod(originalInfo, 'info');
    logger.error = createRateLimitedMethod(originalError, 'error');
    logger.warn = createRateLimitedMethod(originalWarn, 'warn');
    logger.debug = createRateLimitedMethod(originalDebug, 'debug');
    logger.http = createRateLimitedMethod(originalHttp, 'http');

    // Extending the logger with methods for working with context
    logger.setContext = setContext;
    logger.getContext = getContext;
    logger.clearContext = clearContext;
    logger.generateTraceId = generateTraceId;

    // Add rate limiting methods
    logger.getRateLimitMetrics = getRateLimitMetrics;
    logger.resetRateLimit = resetRateLimit;

    // Add shutdown method
    logger.shutdown = shutdownLogger;

    // Adding a convenient method for creating an operational context
    logger.withOperationContext = function(contextData: LoggerContext = {}, callback?: () => any): any {
        // Validate and sanitize context data
        const validatedContext = validateLoggerContext(contextData);
        const operationId = validatedContext.operationId || uuidv4();
        const previousContext = getContext();
        let callbackResult = undefined;

        // Run the callback within the new context
        asyncLocalStorage.run({ ...previousContext, ...validatedContext, operationId }, () => {
            if (callback) {
                try {
                    callbackResult = callback();
                } finally {
                    // Restore the previous context after callback execution
                    asyncLocalStorage.enterWith(previousContext);
                }
            }
        });

        return callbackResult ?? operationId;
    };

    return logger;
}

/**
 * Creates middleware for logging HTTP requests.
 * Using Morgan for logging HTTP-requests, sends output to the provided Winston-logger.
 * @param {ExtendedLogger} loggerInstance - Instance of Winston logger, built by createLogger.
 * @param {HttpLoggerOptions} [options={}] - Options.
 * @returns {Function} - Morgan middleware.
 */
function createHttpLoggerMiddleware(loggerInstance: ExtendedLogger, options: HttpLoggerOptions = {}): (req: Request, res: Response, next: NextFunction) => void {
    const env = process.env.NODE_ENV || 'development';
    const defaultFormat = env === 'development' ? 'dev' : 'combined';
    const format = options.format || defaultFormat;
    const logOnlyAuthErrors = options.logOnlyAuthErrors || false;
    const skipLogging = options.skipLogging || false;

    if (skipLogging) {
        return (req: Request, res: Response, next: NextFunction) => next();
    }

    // Creating middleware to add traceId and requestId to the request
    const traceMiddleware = (req: Request, res: Response, next: NextFunction): void => {
        // Sanitize headers to prevent log injection
        const traceId = sanitizeForLogging(req.headers['x-trace-id'] as string) || loggerInstance.generateTraceId();
        const requestId = sanitizeForLogging(req.headers['x-request-id'] as string) || loggerInstance.generateTraceId();

        // Run the rest of the middleware chain within the context
        asyncLocalStorage.run({ traceId, requestId }, () => {
            res.setHeader('X-Trace-ID', traceId);
            res.setHeader('X-Request-ID', requestId);

            res.on('finish', () => {
                clearContext();
            });

            next();
        });
    };

    interface ExtendedMorganOptions {
        stream: {
            write: (message: string) => void;
        };
        skip?: (req: Request, res: Response) => boolean;
    }

    const morganOptions: ExtendedMorganOptions = {
        stream: {
            write: (message: string) => {
                const context = getContext();
                const level = context.level || 'http';
                loggerInstance.log(level, message.trim());
            },
        },
        skip: (req: Request, res: Response) => {
            return logOnlyAuthErrors && res.statusCode < 400;
        },
    };

    return (req: Request, res: Response, next: NextFunction) => {
        traceMiddleware(req, res, () => {
            morgan(format, morganOptions)(req, res, next);
        });
    };
}

/**
 * Creates middleware for logging errors in Express applications.
 * @param {ExtendedLogger} loggerInstance - Instance of Winston logger
 * @returns {Function} - Express error middleware.
 */
function createErrorLoggerMiddleware(loggerInstance: ExtendedLogger): (err: any, req: Request, res: Response, next: NextFunction) => void {
    return (err: any, req: Request, res: Response, next: NextFunction): void => {
        const context = getContext();
        const traceId = context.traceId || '-';
        const operationId = context.operationId || '-';

        loggerInstance.error('Request error occurred', {
            error: {
                message: err.message,
                stack: err.stack,
                name: err.name,
            },
            request: {
                method: req.method,
                url: req.url,
                headers: req.headers,
                body: req.body,
                params: req.params,
                query: req.query,
            },
            response: {
                statusCode: res.statusCode,
            },
            context: {
                traceId,
                operationId,
            },
        });

        next(err);
    };
}

// Export the functions
export {
    createLoggerFunction,
    createHttpLoggerMiddleware,
    createErrorLoggerMiddleware,
    generateTraceId,
    setContext,
    getContext,
    clearContext,
    shutdownLogger,
};

// Export default for ESM compatibility
export default {
    createLogger: createLoggerFunction,
    createHttpLoggerMiddleware,
    createErrorLoggerMiddleware,
    generateTraceId,
    setContext,
    getContext,
    clearContext,
    shutdownLogger,
};