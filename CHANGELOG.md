# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.0.0-rc.2] — release candidate

### Fixed

- **`setContext` / `clearContext` / imperative `withOperationContext` propagation:**
  when an `AsyncLocalStorage` store is already active, mutations update the store
  in place rather than calling `enterWith()`, so context set inside `async`
  middleware or hooks (such as Fastify `onRequest` auth hooks) persists into
  route handlers and `onResponse`.
- **Relative URL query redaction:** `sanitizeForLogging` now redacts sensitive
  query parameters (`token`, `X-Amz-Signature`, etc.) in relative URLs such as
  `/path?token=secret`, not only absolute `http(s)://` URLs.
- **Transport validation:** `loggerTransportSchema` now verifies `write()` in
  addition to `log`, `on`, and `end`, rejecting incomplete mock objects upfront.

### Added

- **`silent?: boolean` option on `createLogger`:** allows creating a no-output
  logger (e.g. in tests) with `console: false, files: false` and clean
  `shutdown()` without passing dummy transports.
- **`createStreamTransport(stream)`:** exported helper wrapping any Node.js
  `Writable` stream as a Winston `LoggerTransport` without requiring consumers
  to install `winston` directly.

## [2.0.0-rc.1] — release candidate

Major rewrite of the package. See `MIGRATION.md` for the upgrade guide.

### Breaking changes

- **ESM-only.** The package is `type: module` with a `exports` map and emits
  ESM + `.d.ts` only. CommonJS `require()` is no longer supported.
- **Node.js >= 22.12.0.** Older runtimes are not supported.
- **`createLogger(service, options)`** replaces the v1 signature
  `createLogger(service, customLogDir, options)` (also exported as
  `createLoggerFunction`). Options changed: `level`, `format` (`'json' | 'text'`),
  `jsonFormat` (`'default' | 'gcp'`), `console` (`'stdout' | 'stderr' | false`),
  `files`, `logDir`, `transports`, `rateLimit`, `sanitize`. The v1 options
  `consoleEnabled`/`fileEnabled` and env-driven configuration
  (`LOG_LEVEL`, `LOG_FORMAT`, `LOG_DIR`, `LOG_RATE_*`, `LOG_SAMPLING_*`,
  `AWS_CLOUDWATCH_*`, `NODE_ENV`) are removed.
- **Middleware moved to subpath adapters.** `createHttpLoggerMiddleware` and
  `createErrorLoggerMiddleware` are no longer exported from the root entry
  point. Use `./middleware/express`, `./middleware/fastify`, `./middleware/koa`.
- **CloudWatch moved to `./transports/cloudwatch`.** Import-time
  `winston-cloudwatch` loading and the `AWS_CLOUDWATCH_ENABLED` env switch are
  removed; pass `createCloudWatchTransport(options)` via `LoggerOptions.transports`.
- **Context is per-instance.** `setContext`/`getContext`/`clearContext`/
  `generateTraceId` are logger methods bound to a per-instance
  `AsyncLocalStorage`. The package-level context functions are removed.
- **`withOperationContext` is typed and scoped.** With a callback it returns
  the callback result (including `null`/`undefined`/`false`) and restores the
  outer context after sync and async completion. Nested calls generate a new
  `operationId` unless one is supplied explicitly.
- **Rate limiting is per-instance.** Global `checkRateLimit`,
  `updateRateLimitConfig`, `resetRateLimit`, `getRateLimitMetrics` exports and
  `LOG_RATE_*`/`LOG_SAMPLING_*` env parsing are removed. Limits are configured
  via `LoggerOptions.rateLimit` (`false` disables); metrics via
  `logger.getRateLimitMetrics()` / `logger.resetRateLimit()`.
- **Shutdown is per-instance and signal-free.** `logger.shutdown(options?)`
  returns `Promise<ShutdownResult>` (`{ timedOut, errors }`) and does not
  register `SIGTERM`/`SIGINT` handlers or call `process.exit`. The v1
  `shutdownLogger`/`setCloudWatchTransport` exports are removed.
- **File output is opt-in.** v1 always created `logs/<service>/*.log`; v2 only
  when `files: true` (directory via `logDir`, default `./logs`, single
  `application.log`).
- **Default output format is JSON** (`format: 'json'`). Use `format: 'text'`
  for the human-readable line. `format: 'text'` cannot be combined with
  `jsonFormat: 'gcp'`.
- **Request logs use the `http` level** and are filtered by the default
  `level: 'info'`. Set `level: 'http'` (or `'debug'`/`'verbose'`/`'silly'`) to
  see middleware request lines.
- **Validation is strict.** Service names must be non-empty strings; invalid
  options/context throw `ZodError` instead of silently falling back to
  defaults. Context IDs accept non-UUID strings (OpenTelemetry/GCP trace IDs).
- **No `default` export.** Use named imports.
- **`uuid`, `morgan`, `express` are no longer runtime dependencies.**
  Frameworks, `winston-cloudwatch` and `@aws-sdk/client-cloudwatch-logs` are
  optional peer dependencies.

### Added

- `createContextManager()` factory and `runWithContext` for scoped context.
- `jsonFormat: 'gcp'` mapping (`severity`, `stack_trace`,
  `logging.googleapis.com/trace`) for Google Cloud Logging ingestion.
- `RateLimiter` class export; `LOG_LEVELS`, `LOG_FORMATS`, `JSON_FORMATS`
  constants export.
- `sanitizeForLogging(value, options)`: deep traversal, built-in plus custom
  `redactKeys`, signed-URL credential redaction (AWS/GCP/Azure-style keys),
  circular/depth/string-length limits, control-character escaping, safe
  handling of errors, accessors, `bigint`, `Buffer`, `Date`, `Infinity`.
- Per-instance `RateLimiter` with global limit, per-level limits,
  post-limit sampling (`samplingRates`), and cumulative metrics.
- `ShutdownOptions.timeoutMs` (default 5000) bounding transport close; result
  reports `timedOut` and collected `errors`.
- `sanitize` options: `redactKeys`, `maxDepth`, `maxStringLength`.
- Vitest test suite: 78 tests including real HTTP integration for
  express/fastify/koa adapters.

### Removed

- `morgan`-based middleware, `uuid` dependency (`crypto.randomUUID` instead),
  import-time signal handlers, global limiter state, ENV-based configuration.

## [1.3.0]

Last v1 release. v1 receives no further development or promised support,
including security backports; published versions remain installable.
