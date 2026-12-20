import { describe, expect, it } from 'vitest';
import { createContextManager } from '../src/context.js';

describe('ContextManager', () => {
  it('starts empty and generates UUIDs', () => {
    const manager = createContextManager();
    expect(manager.getContext()).toEqual({});
    expect(manager.generateTraceId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('merges, clears and restores scoped context', () => {
    const manager = createContextManager();
    manager.runWithContext({ userId: 'outer' }, () => {
      manager.setContext({ requestId: 'request' });
      expect(manager.getContext()).toEqual({ userId: 'outer', requestId: 'request' });
      manager.runWithContext({ userId: 'inner' }, () => {
        expect(manager.getContext().userId).toBe('inner');
        manager.clearContext();
        expect(manager.getContext()).toEqual({});
      });
      expect(manager.getContext().userId).toBe('outer');
    });
    expect(manager.getContext()).toEqual({});
  });

  it('isolates instances', () => {
    const first = createContextManager();
    const second = createContextManager();
    first.runWithContext({ userId: 'first' }, () => {
      expect(second.getContext()).toEqual({});
    });
  });

  it('returns a detached top-level context snapshot', () => {
    const manager = createContextManager();
    manager.runWithContext({ userId: 'original' }, () => {
      manager.getContext().userId = 'changed';
      expect(manager.getContext().userId).toBe('original');
    });
  });

  it.each([false, 0, '', null, undefined])('preserves callback result %s', (value) => {
    const manager = createContextManager();
    expect(manager.withOperationContext({}, () => value)).toBe(value);
    expect(manager.getContext()).toEqual({});
  });

  it('creates distinct nested operation IDs and honors explicit IDs', () => {
    const manager = createContextManager();
    manager.withOperationContext({ operationId: 'outer' }, () => {
      manager.withOperationContext({}, () => {
        expect(manager.getContext().operationId).not.toBe('outer');
      });
      expect(manager.getContext().operationId).toBe('outer');
    });
    manager.runWithContext({}, () => {
      expect(manager.withOperationContext({ operationId: 'explicit' })).toBe('explicit');
      expect(manager.getContext().operationId).toBe('explicit');
    });
  });

  it('restores context after synchronous exceptions', () => {
    const manager = createContextManager();
    expect(() => manager.withOperationContext({}, () => {
      throw new Error('failure');
    })).toThrow('failure');
    expect(manager.getContext()).toEqual({});
  });

  it('isolates overlapping async branches', async () => {
    const manager = createContextManager();
    let release: () => void = () => {};
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const first = manager.runWithContext({ requestId: 'first' }, async () => {
      await barrier;
      expect(manager.getContext().requestId).toBe('first');
      return 1;
    });
    const second = manager.runWithContext({ requestId: 'second' }, async () => {
      await Promise.resolve();
      expect(manager.getContext().requestId).toBe('second');
      release();
      return 2;
    });
    expect(await Promise.all([first, second])).toEqual([1, 2]);
    expect(manager.getContext()).toEqual({});
  });

  it('preserves async results and restores context after rejection', async () => {
    const manager = createContextManager();
    expect(await manager.withOperationContext({}, async () => {
      await Promise.resolve();
      expect(manager.getContext().operationId).toBeDefined();
      return null;
    })).toBeNull();
    await expect(manager.withOperationContext({}, async () => {
      await Promise.resolve();
      throw new Error('async failure');
    })).rejects.toThrow('async failure');
    expect(manager.getContext()).toEqual({});
  });

  it('rejects invalid context without changing the active scope', () => {
    const manager = createContextManager();
    manager.runWithContext({ userId: 'valid' }, () => {
      expect(() => { manager.setContext({ requestId: '' }); }).toThrow();
      expect(manager.getContext()).toEqual({ userId: 'valid' });
    });
  });

  it('propagates setContext from nested async calls back to the enclosing scope', async () => {
    const manager = createContextManager();
    const authenticate = async (): Promise<void> => {
      await Promise.resolve();
      manager.setContext({ userId: 'user-42' });
    };

    await manager.withOperationContext({ requestId: 'req-1' }, async () => {
      await authenticate();
      expect(manager.getContext()).toMatchObject({ requestId: 'req-1', userId: 'user-42' });
    });
    expect(manager.getContext()).toEqual({});
  });

  it('supports imperative setContext, withOperationContext, and clearContext without an active store', () => {
    const manager = createContextManager();
    manager.setContext({ userId: 'top' });
    expect(manager.getContext()).toEqual({ userId: 'top' });

    const standalone = createContextManager();
    const operationId = standalone.withOperationContext({ requestId: 'req-top' });
    expect(standalone.getContext()).toEqual({ requestId: 'req-top', operationId });

    const cleared = createContextManager();
    cleared.clearContext();
    expect(cleared.getContext()).toEqual({});
  });
});
