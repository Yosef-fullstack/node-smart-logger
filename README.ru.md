# Node Smart Logger

[![npm version](https://img.shields.io/npm/v/@vitaly-yosef/node-smart-logger.svg)](https://www.npmjs.com/package/@vitaly-yosef/node-smart-logger)
[![Downloads](https://img.shields.io/npm/dm/@vitaly-yosef/node-smart-logger.svg)](https://www.npmjs.com/package/@vitaly-yosef/node-smart-logger)
[![Build Status](https://github.com/Yosef-fullstack/node-smart-logger/actions/workflows/main.yml/badge.svg)](https://github.com/Yosef-fullstack/node-smart-logger/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

Структурированный логгер для Node.js на базе Winston: контекст на
`AsyncLocalStorage` для каждого экземпляра, редактирование секретов,
rate limiting, типизированный shutdown и опциональные middleware-адаптеры
и облачные транспорты.

> **v2 — мажорный релиз с ломающими изменениями.** Только ESM,
> Node.js >= 22.12. Переход с 1.x — см. [MIGRATION.md](MIGRATION.md)
> и [CHANGELOG](CHANGELOG.md).

## Возможности

- **Структурированный JSON-вывод** с опциональным маппингом `gcp` для
  Google Cloud Logging (`severity`, `stack_trace`,
  `logging.googleapis.com/trace`)
- **Контекст на экземпляр** через `AsyncLocalStorage` — trace/request/
  operation ID без глобального состояния
- **Глубокая санитизация** — редактирование секретов в полях и
  подписанных URL, защита от циклов/глубины/длины и инъекций в логи
- **Rate limiting на экземпляр** — общий и поуровневый лимиты,
  настраиваемый sampling и метрики
- **Middleware-адаптеры** для Express, Fastify, Koa (optional peer deps)
- **Адаптер CloudWatch-транспорта** (optional peer deps)
- **Ограниченный shutdown на экземпляр** — без регистрации обработчиков
  сигналов при импорте и без `process.exit`
- **TypeScript-first** — строгие типы, опции валидируются Zod

## Требования

- Node.js **>= 22.12.0**
- Только ESM (`import`); CommonJS не поддерживается

## Установка

```bash
npm install @vitaly-yosef/node-smart-logger
# опциональные зависимости — только то, что используете:
npm install express          # express middleware
npm install fastify          # fastify hooks
npm install koa              # koa middleware
npm install winston-cloudwatch @aws-sdk/client-cloudwatch-logs  # CloudWatch
```

## Быстрый старт

```ts
import { createLogger } from '@vitaly-yosef/node-smart-logger';

const logger = createLogger('payments', {
  level: 'info',
  console: 'stdout',      // 'stdout' | 'stderr' | false
  files: true,            // явное включение файлового вывода
});

logger.info('service started', { port: 3000 });
```

## Опции

```ts
createLogger(service: string, options?: LoggerOptions)

interface LoggerOptions {
  level?: LogLevel;                 // по умолчанию 'info'
  format?: 'json' | 'text';         // по умолчанию 'json'
  jsonFormat?: 'default' | 'gcp';   // маппинг GCP (только json)
  console?: 'stdout' | 'stderr' | false; // по умолчанию 'stdout'
  files?: boolean;                  // по умолчанию false
  silent?: boolean;                 // подавить весь вывод (удобно в тестах)
  logDir?: string;                  // по умолчанию './logs'
  transports?: LoggerTransport[];   // дополнительные транспорты winston (или createStreamTransport(stream))
  rateLimit?: RateLimitConfig | false;
  sanitize?: SanitizeOptions;       // redactKeys, maxDepth, maxStringLength
}
```

Уровни: `critical < alert < error < warn < info < http < verbose <
debug < silly` — для request-логов middleware нужен `level: 'http'`
или ниже.

## Контекст

```ts
logger.setContext({ userId: 'u-1' });
logger.withOperationContext({ requestId: 'r-1' }, async () => {
  logger.info('inside');   // содержит requestId + сгенерированный operationId
});
logger.info('outside');    // контекст восстановлен
```

Идентификаторы контекста принимают любые строки — подходят
OpenTelemetry и GCP trace ID.

## Rate limiting

```ts
const logger = createLogger('svc', {
  rateLimit: {
    globalLimit: 1000,              // за windowMs
    windowMs: 1000,
    perLevelLimits: { debug: 100 },
    samplingRates: { info: 0.1 },
  },
});
logger.getRateLimitMetrics();       // счётчики всего/отброшено/sampled/хиты
```

`rateLimit: false` полностью отключает ограничение.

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

Адаптеры читают заголовки `x-trace-id` / `x-request-id` (генерируя ID
при отсутствии), возвращают их в ответных заголовках, ограничивают
контекст рамками запроса и пишут `method url statusCode durationMs`
(`error` при >= 500, `warn` при >= 400, иначе `http`).
Опции: `{ minStatusToLog, skipLogging }`.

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

Записи содержат `severity`, `stack_trace`,
`logging.googleapis.com/trace` — подходит для сбора stdout на
Cloud Run / GKE / GCE.

## Shutdown

```ts
const { timedOut, errors } = await logger.shutdown({ timeoutMs: 5000 });
```

На экземпляр, идемпотентно, с ограничением по `timeoutMs`. Библиотека
не регистрирует обработчики сигналов и не вызывает `process.exit` —
подключите свои:

```ts
process.on('SIGTERM', () => {
  void logger.shutdown().finally(() => process.exit(0));
});
```

## Санитизация

```ts
import { sanitizeForLogging } from '@vitaly-yosef/node-smart-logger';

sanitizeForLogging({ password: 'secret', url: 'https://x/?token=t' });
// { password: '[REDACTED]', url: 'https://x/?token=%5BREDACTED%5D' }
```

Применяется к каждой лог-записи автоматически; настройки — через
опцию `sanitize`.

## Документация

- [CHANGELOG.md](CHANGELOG.md) — история релизов и ломающие изменения
- [MIGRATION.md](MIGRATION.md) — руководство по переходу v1 → v2
- [README.md](README.md) — English version

## Лицензия

MIT
