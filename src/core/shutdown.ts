import type { ExtendedLogger, ShutdownResult } from '../types.js';
import { shutdownOptionsSchema } from '../validation/schemas.js';

export type ShutdownTask = () => void | Promise<void>;

export function createShutdown(
  tasks: readonly ShutdownTask[],
): ExtendedLogger['shutdown'] {
  const pendingTasks = [...tasks];
  let pending: Promise<ShutdownResult> | undefined;

  return (options = {}): Promise<ShutdownResult> => {
    if (pending !== undefined) return pending;
    const { timeoutMs = 5000 } = shutdownOptionsSchema.parse(options);
    pending = new Promise<ShutdownResult>((resolve): void => {
      const errors: Error[] = [];
      let settled = false;
      const timer = setTimeout((): void => {
        settled = true;
        resolve({ timedOut: true, errors: [...errors] });
      }, timeoutMs);

      const work = pendingTasks.map(async (task): Promise<void> => {
        try {
          await task();
        } catch (error) {
          errors.push(error instanceof Error ? error : new Error('Shutdown task failed'));
        }
      });

      void Promise.all(work).then((): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false, errors: [...errors] });
      });
    });
    return pending;
  };
}
