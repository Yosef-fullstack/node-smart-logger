# Node Smart Logger

[![npm version](https://img.shields.io/npm/v/@vitaly-yosef/node-smart-logger.svg)](https://www.npmjs.com/package/@vitaly-yosef/node-smart-logger)
[![Downloads](https://img.shields.io/npm/dm/@vitaly-yosef/node-smart-logger.svg)](https://www.npmjs.com/package/@vitaly-yosef/node-smart-logger)
[![Build Status](https://github.com/Yosef-fullstack/node-smart-logger/actions/workflows/main.yml/badge.svg)](https://github.com/Yosef-fullstack/node-smart-logger/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Structured logger for Node.js built on Winston: per-instance
AsyncLocalStorage context propagation, secret redaction, rate limiting,
typed shutdown, and optional framework middleware and cloud transports.

> **v2 is a breaking release.** ESM-only, Node.js >= 22.12.
> Upgrading from 1.x? Read [MIGRATION.md](MIGRATION.md) and the
> [CHANGELOG](CHANGELOG.md).

## Features

- **Structured JSON logging** with optional `gcp` field mapping for
  Google Cloud Logging (`severity`, `stack_trace`, `logging.googleapis.com/trace`)
- **Per-instance context** via `AsyncLocalStorage` — trace/request/operation
  IDs without global state
- **Deep sanitization** — redaction of secrets in fields and signed URLs,
  cycle/depth/length guards, log-injection escaping
- **Per-instance rate limiting** — global and per-level limits with
  configurable sampling and metrics
- **Middleware adapters** for Express, Fastify, Koa (optional peer deps)
- **CloudWatch transport adapter** (optional peer deps)
- **Bounded per-instance shutdown** — no import-time signal handlers or
  `process.exit`
- **TypeScript-first** — strict types, Zod-validated options

## Requirements

- Node.js **>= 22.12.0**
- ESM (`import`); CommonJS is not supported

## Installation

```bash
npm install @vitaly-yosef/node-smart-logger
# optional peers, only what you use:
npm install express          # express middleware
npm install fastify          # fastify hooks
npm install koa              # koa middleware
npm install winston-cloudwatch @aws-sdk/client-cloudwatch-logs  # CloudWatch
```

## Quick start

```ts
import { createLogger } from '@vitaly-yosef/node-smart-logger';

const logger = createLogger('payments', {
  level: 'info',
  console: 'stdout',      // 'stdout' | 'stderr' | false
  files: true,            // opt-in file output to ./logs/application.log
});

logger.info('service started', { port: 3000 });
```

## Options

```ts
createLogger(service: string, options?: LoggerOptions)

interface LoggerOptions {
  level?: LogLevel;                 // default 'info'
  format?: 'json' | 'text';         // default 'json'
  jsonFormat?: 'default' | 'gcp';   // GCP field mapping (json only)
  console?: 'stdout' | 'stderr' | false; // default 'stdout'
  files?: boolean;                  // default false
  silent?: boolean;                 // suppress all outputs (useful in tests)
  logDir?: string;                  // default './logs'
  transports?: LoggerTransport[];   // extra winston transports (or createStreamTransport(stream))
  rateLimit?: RateLimitConfig | false;
  sanitize?: SanitizeOptions;       // redactKeys, maxDepth, maxStringLength
}
```

Custom levels: `critical < alert < error < warn < info < http < verbose <
debug < silly` — set `level: 'http'` to see middleware request logs.

## Context

```ts
logger.setContext({ userId: 'u-1' });
logger.withOperationContext({ requestId: 'r-1' }, async () => {
  logger.info('inside');   // carries requestId + generated operationId
});
logger.info('outside');    // context restored
```

Context IDs accept any string (OpenTelemetry/GCP trace IDs welcome).

## Rate limiting

```ts
const logger = createLogger('svc', {
  rateLimit: {
    globalLimit: 1000,              // per windowMs
    windowMs: 1000,
    perLevelLimits: { debug: 100 },
    samplingRates: { info: 0.1 },
  },
});
logger.getRateLimitMetrics();       // totals, drops, samples, hits
```

`rateLimit: false` disables limiting.

## Middleware

```ts
// Express
import { expressRequestLogger, expressErrorLogger }
  from '@vitaly-yosef/node-smart-logger/middleware/express';
app.use(expressRequestLogger(logger));
app.use(expressErrorLogger(logger));

// Fastify
import { fastifyLogger } from '@vitaly-yosef/node-smart-logger/middleware/fastify';
const hooks = fastifyLogger(logger);
fastify.addHook('onRequest', hooks.onRequest);
fastify.addHook('onResponse', hooks.onResponse);
fastify.addHook('onError', hooks.onError);

// Koa
import { koaRequestLogger } from '@vitaly-yosef/node-smart-logger/middleware/koa';
app.use(koaRequestLogger(logger));
```

Adapters read `x-trace-id` / `x-request-id` headers (generating IDs when
absent), echo them in response headers, scope the context to the request,
and log `method url statusCode durationMs` (`error` >= 500, `warn` >= 400,
else `http`). Options: `{ minStatusToLog, skipLogging }`.

## CloudWatch

```ts
import { createCloudWatchTransport }
  from '@vitaly-yosef/node-smart-logger/transports/cloudwatch';

const logger = createLogger('svc', {
  transports: [createCloudWatchTransport({
    logGroupName: 'my-group',
    logStreamName: 'my-stream',
    awsRegion: 'eu-west-1',
  })],
});
```

## GCP Cloud Logging

```ts
const logger = createLogger('svc', { jsonFormat: 'gcp' });
```

Emits `severity`, `stack_trace`, `logging.googleapis.com/trace` — suitable
for stdout ingestion on Cloud Run / GKE / GCE.

## Shutdown

```ts
const { timedOut, errors } = await logger.shutdown({ timeoutMs: 5000 });
```

Per-instance, idempotent, bounded by `timeoutMs`. The library never
registers signal handlers or calls `process.exit` — wire your own:

```ts
process.on('SIGTERM', () => {
  void logger.shutdown().finally(() => process.exit(0));
});
```

## Sanitization

```ts
import { sanitizeForLogging } from '@vitaly-yosef/node-smart-logger';

sanitizeForLogging({ password: 'secret', url: 'https://x/?token=t' });
// { password: '[REDACTED]', url: 'https://x/?token=%5BREDACTED%5D' }
```

Runs on every log record automatically; configure via `sanitize` options.

## Documentation

- [CHANGELOG.md](CHANGELOG.md) — release notes and breaking changes
- [MIGRATION.md](MIGRATION.md) — v1 → v2 upgrade guide
- [README.ru.md](README.ru.md) — русская версия

## License

MIT
