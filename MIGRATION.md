# Migration guide: v1 → v2

`@vitaly-yosef/node-smart-logger@2.0.0` is a breaking major release.
`^1.x` ranges do not resolve to it; pin explicitly and migrate with this guide.

## Requirements

- **Node.js >= 22.12.0**
- **ESM only** — use `import`, not `require()`

```ts
// v1
const { createLogger } = require('node-smart-logger');
// or
import logger from 'node-smart-logger';

// v2
import { createLogger } from '@vitaly-yosef/node-smart-logger';
```

There is no `default` export.

## Creating a logger

```ts
// v1
const logger = createLogger('payments', '/var/log', {
  level: 'debug',
  consoleEnabled: true,
  fileEnabled: true,
});

// v2
const logger = createLogger('payments', {
  level: 'debug',
  console: 'stdout',     // 'stdout' | 'stderr' | false
  files: true,           // opt-in; v1 always wrote files
  logDir: '/var/log',    // default ./logs, file application.log
  format: 'json',        // 'json' (default) | 'text'
});
```

| v1 | v2 |
|---|---|
| `createLogger(service, logDir?, options)` / `createLoggerFunction` | `createLogger(service, options)` — `logDir` moved into options |
| `consoleEnabled` | `console: 'stdout' \| 'stderr' \| false` |
| `fileEnabled` (default on) | `files: boolean` (default off) |
| `LOG_LEVEL`, `LOG_FORMAT`, `LOG_DIR`, `NODE_ENV` env vars | removed — configure via `LoggerOptions` |
| missing/empty service name → `'default'` | throws (ZodError) |

## Middleware

```ts
// v1
import { createHttpLoggerMiddleware, createErrorLoggerMiddleware } from 'node-smart-logger';
app.use(createHttpLoggerMiddleware(logger));
app.use(createErrorLoggerMiddleware(logger));

// v2 — express (peer dependency)
import { expressRequestLogger, expressErrorLogger }
  from '@vitaly-yosef/node-smart-logger/middleware/express';
app.use(expressRequestLogger(logger));
app.use(expressErrorLogger(logger));

// v2 — fastify
import { fastifyLogger } from '@vitaly-yosef/node-smart-logger/middleware/fastify';
const hooks = fastifyLogger(logger);
fastify.addHook('onRequest', hooks.onRequest);
fastify.addHook('onResponse', hooks.onResponse);
fastify.addHook('onError', hooks.onError);

// v2 — koa
import { koaRequestLogger } from '@vitaly-yosef/node-smart-logger/middleware/koa';
app.use(koaRequestLogger(logger));
```

All adapters accept `{ minStatusToLog, skipLogging }` (replaces
`logOnlyAuthErrors` / `skipLogging` / `format`).

**Request logs use the `http` level.** The default logger level is `info`,
which filters `http` out — set `level: 'http'` (or `verbose`/`debug`/`silly`)
to see request lines.

## CloudWatch

```ts
// v1 — env driven, auto-loaded at import
process.env.AWS_CLOUDWATCH_ENABLED = 'true';
process.env.AWS_CLOUDWATCH_GROUP = 'my-group';

// v2 — explicit transport (optional peer deps:
// winston-cloudwatch + @aws-sdk/client-cloudwatch-logs)
import { createCloudWatchTransport }
  from '@vitaly-yosef/node-smart-logger/transports/cloudwatch';

const logger = createLogger('payments', {
  transports: [createCloudWatchTransport({
    logGroupName: 'my-group',
    logStreamName: 'my-stream',
    awsRegion: 'eu-west-1',
  })],
});
```

`jsonMessage` defaults to `true`. GCP deployments can use
`jsonFormat: 'gcp'` for Cloud Logging field mapping instead of a transport.

## Context

```ts
// v1 — package-level global context
import { setContext, getContext, generateTraceId } from 'node-smart-logger';
setContext({ userId: '1' });

// v2 — per-instance, on the logger
logger.setContext({ userId: '1' });
logger.getContext();
logger.clearContext();
logger.generateTraceId();          // crypto.randomUUID, no uuid dep

// scoped helper (new)
logger.withOperationContext({ requestId: 'r1' }, () => {
  // context active for sync and async bodies
});
```

Context IDs are no longer UUID-restricted — OpenTelemetry/GCP trace IDs are
accepted.

## Rate limiting

```ts
// v1 — global limiter + env config
import { checkRateLimit, resetRateLimit } from 'node-smart-logger';

// v2 — per logger instance
const logger = createLogger('svc', {
  rateLimit: {
    globalLimit: 1000,              // per windowMs
    windowMs: 1000,
    perLevelLimits: { debug: 100 },
    samplingRates: { info: 0.1 },   // sampled overflow passes as sampled:true
  },
  // rateLimit: false — disables limiting entirely
});
logger.getRateLimitMetrics();
logger.resetRateLimit();
```

## Shutdown

```ts
// v1 — global shutdown, auto SIGTERM/SIGINT handlers + process.exit
import { shutdownLogger } from 'node-smart-logger';
await shutdownLogger();

// v2 — per-instance, no signal handlers, no process.exit
const result = await logger.shutdown({ timeoutMs: 5000 });
// result: { timedOut: boolean, errors: Error[] }
```

Register your own signal handlers if needed:

```ts
process.on('SIGTERM', () => {
  void logger.shutdown().finally(() => process.exit(0));
});
```

## Validation and sanitization

- Invalid options/context **throw `ZodError`** instead of falling back.
- `sanitizeForLogging(value, { redactKeys, maxDepth, maxStringLength })` is
  exported from the root entry point with deep redaction, signed-URL and
  circular-reference handling.

## Removed APIs

| Removed | Replacement |
|---|---|
| `createHttpLoggerMiddleware`, `createErrorLoggerMiddleware` | `./middleware/*` adapters |
| `createHttpLogger`, `createErrorLogger` aliases | same adapters |
| `setContext`, `getContext`, `clearContext`, `generateTraceId` (top-level) | logger methods |
| `checkRateLimit`, `getRateLimitMetrics`, `resetRateLimit`, `updateRateLimitConfig` (top-level) | `RateLimiter` / logger methods |
| `shutdownLogger`, `setCloudWatchTransport` | `logger.shutdown()` |
| `validateLoggerContext`, `validateServiceName`, `validateLogLevel` | internal Zod schemas |
| `default` export | named imports |
| `LOG_*`, `AWS_CLOUDWATCH_*`, `NODE_ENV` env config | `LoggerOptions` |

## v1 support

v1 receives no further development or support, including security backports.
Published 1.x versions remain installable.
