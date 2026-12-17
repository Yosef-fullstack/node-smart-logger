import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { ExtendedLogger, LoggerContext } from './types.js';
import { loggerContextSchema } from './validation/schemas.js';

export interface ContextManager extends Pick<
  ExtendedLogger,
  'setContext' | 'getContext' | 'clearContext' | 'generateTraceId' | 'withOperationContext'
> {
  runWithContext<T>(context: LoggerContext, callback: () => T): T;
}

export function createContextManager(): ContextManager {
  const storage = new AsyncLocalStorage<LoggerContext>();

  function getContext(): LoggerContext {
    return { ...storage.getStore() };
  }

  function mergeContext(context: LoggerContext): LoggerContext {
    return { ...getContext(), ...loggerContextSchema.parse(context) };
  }

  function setContext(context: LoggerContext): void {
    storage.enterWith(mergeContext(context));
  }

  function clearContext(): void {
    storage.enterWith({});
  }

  function runWithContext<T>(context: LoggerContext, callback: () => T): T {
    return storage.run(mergeContext(context), callback);
  }

  function withOperationContext(context?: LoggerContext): string;
  function withOperationContext<T>(context: LoggerContext, callback: () => T): T;
  function withOperationContext<T>(
    context: LoggerContext = {},
    callback?: () => T,
  ): T | string {
    const operationContext = mergeContext(context);
    const operationId = context.operationId ?? randomUUID();
    operationContext.operationId = operationId;

    if (callback !== undefined) {
      return storage.run(operationContext, callback);
    }

    storage.enterWith(operationContext);
    return operationId;
  }

  return {
    setContext,
    getContext,
    clearContext,
    generateTraceId: randomUUID,
    runWithContext,
    withOperationContext,
  };
}
