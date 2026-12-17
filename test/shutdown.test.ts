import { afterEach, describe, expect, it, vi } from 'vitest';
import { createShutdown } from '../src/core/shutdown.js';

describe('createShutdown', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('completes with no tasks', async () => {
    expect(await createShutdown([])()).toEqual({ timedOut: false, errors: [] });
  });

  it('runs synchronous and asynchronous tasks once', async () => {
    const synchronous = vi.fn((): void => {});
    const asynchronous = vi.fn(async (): Promise<void> => {
      await Promise.resolve();
    });
    const shutdown = createShutdown([synchronous, asynchronous]);
    const first = shutdown();
    expect(shutdown()).toBe(first);
    expect(await first).toEqual({ timedOut: false, errors: [] });
    expect(shutdown()).toBe(first);
    expect(synchronous).toHaveBeenCalledTimes(1);
    expect(asynchronous).toHaveBeenCalledTimes(1);
  });

  it('collects failures without preventing other tasks from running', async () => {
    const synchronousError = new Error('synchronous');
    const asynchronousError = new Error('asynchronous');
    const success = vi.fn((): void => {});
    const shutdown = createShutdown([
      (): never => { throw synchronousError; },
      async (): Promise<void> => { await Promise.resolve(); throw asynchronousError; },
      success,
    ]);
    const result = await shutdown();
    expect(result.timedOut).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([synchronousError, asynchronousError]));
    expect(result.errors).toHaveLength(2);
    expect(success).toHaveBeenCalledOnce();
  });

  it('normalizes non-Error failures', async () => {
    // Intentionally reject with a non-Error to verify normalization in createShutdown.
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const shutdown = createShutdown([async (): Promise<void> => { await Promise.reject('failure'); }]);
    const result = await shutdown();
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toBeInstanceOf(Error);
  });

  it('bounds waiting for a task that never settles', async () => {
    vi.useFakeTimers();
    const shutdown = createShutdown([
      (): Promise<void> => new Promise<void>(() => {}),
    ]);
    const pending = shutdown({ timeoutMs: 100 });
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual({ timedOut: true, errors: [] });
    expect(shutdown()).toBe(pending);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not mutate the returned error snapshot after timeout', async () => {
    vi.useFakeTimers();
    let rejectTask: (error: Error) => void = (): void => {};
    const shutdown = createShutdown([
      (): Promise<void> => new Promise<void>((_resolve, reject) => {
        rejectTask = reject;
      }),
    ]);
    const pending = shutdown({ timeoutMs: 10 });
    await vi.advanceTimersByTimeAsync(10);
    const result = await pending;
    rejectTask(new Error('late rejection'));
    await Promise.resolve();
    await Promise.resolve();
    expect(result).toEqual({ timedOut: true, errors: [] });
  });

  it('clears the timeout when tasks finish early', async () => {
    vi.useFakeTimers();
    expect(await createShutdown([])({ timeoutMs: 100 })).toEqual({ timedOut: false, errors: [] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps shutdown instances independent', async () => {
    const task = vi.fn((): void => {});
    await createShutdown([task])();
    await createShutdown([task])();
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid options before starting tasks and permits retry', async () => {
    const task = vi.fn((): void => {});
    const shutdown = createShutdown([task]);
    expect(() => shutdown({ timeoutMs: 0 })).toThrow();
    expect(() => shutdown({ timeoutMs: 2_147_483_648 })).toThrow();
    expect(task).not.toHaveBeenCalled();
    expect(await shutdown()).toEqual({ timedOut: false, errors: [] });
    expect(task).toHaveBeenCalledOnce();
  });

  it('copies the supplied task list', async () => {
    const tasks: (() => void)[] = [];
    const shutdown = createShutdown(tasks);
    const lateTask = vi.fn((): void => {});
    tasks.push(lateTask);
    await shutdown();
    expect(lateTask).not.toHaveBeenCalled();
  });
});
