import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface GracefulShutdownModule {
  setCloudWatchTransport: (transport: unknown) => void;
  shutdownLogger: () => Promise<void>;
}

describe('Graceful Shutdown', () => {
  let gracefulShutdown: GracefulShutdownModule;
  let consoleLogSpy: ReturnType<typeof vi.fn>;
  let consoleErrorSpy: ReturnType<typeof vi.fn>;
  let processOnSpy: ReturnType<typeof vi.fn>;
  let processExitSpy: ReturnType<typeof vi.fn>;

  let originalProcessOn: typeof process.on;
  let originalProcessExit: typeof process.exit;
  let originalConsoleLog: typeof console.log;
  let originalConsoleError: typeof console.error;

  beforeEach(async () => {
    originalProcessOn = process.on;
    originalProcessExit = process.exit;
    originalConsoleLog = console.log;
    originalConsoleError = console.error;

    consoleLogSpy = vi.fn();
    consoleErrorSpy = vi.fn();
    processOnSpy = vi.fn();
    processExitSpy = vi.fn();

    process.on = processOnSpy as unknown as typeof process.on;
    process.exit = processExitSpy as unknown as typeof process.exit;
    console.log = consoleLogSpy;
    console.error = consoleErrorSpy;

    vi.resetModules();
    gracefulShutdown = (await import('../src/graceful-shutdown.js')) as unknown as GracefulShutdownModule;
  });

  afterEach(() => {
    process.on = originalProcessOn;
    process.exit = originalProcessExit;
    console.log = originalConsoleLog;
    console.error = originalConsoleError;
  });

  describe('setCloudWatchTransport', () => {
    it('should set CloudWatch transport without error', () => {
      expect(() => gracefulShutdown.setCloudWatchTransport({ name: 'cloudwatch' })).not.toThrow();
    });

    it('should handle null transport without error', () => {
      expect(() => gracefulShutdown.setCloudWatchTransport(null)).not.toThrow();
    });
  });

  describe('shutdownLogger', () => {
    it('should complete shutdown without CloudWatch transport', async () => {
      await gracefulShutdown.shutdownLogger();
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });

    it('should handle CloudWatch transport with kthxbye method', async () => {
      const mockTransport = {
        kthxbye: vi.fn((callback: () => void) => callback()),
      };

      gracefulShutdown.setCloudWatchTransport(mockTransport);
      await gracefulShutdown.shutdownLogger();

      expect(mockTransport.kthxbye).toHaveBeenCalled();
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });

    it('should handle CloudWatch transport without kthxbye method', async () => {
      gracefulShutdown.setCloudWatchTransport({ name: 'cloudwatch' });
      await gracefulShutdown.shutdownLogger();

      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });

    it('should handle CloudWatch transport flush error', async () => {
      const mockTransport = {
        kthxbye: vi.fn(() => {
          throw new Error('Flush error');
        }),
      };

      gracefulShutdown.setCloudWatchTransport(mockTransport);
      await gracefulShutdown.shutdownLogger();

      expect(consoleErrorSpy).toHaveBeenCalledWith('Error flushing CloudWatch logs:', expect.any(Error));
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });

    it('should not shutdown twice', async () => {
      await gracefulShutdown.shutdownLogger();
      expect(consoleLogSpy).toHaveBeenCalledTimes(1);

      consoleLogSpy.mockClear();

      await gracefulShutdown.shutdownLogger();
      expect(consoleLogSpy).toHaveBeenCalledTimes(0);
    });

    it('should handle async kthxbye method', async () => {
      const mockTransport = {
        kthxbye: vi.fn((callback: () => void) => setTimeout(callback, 1)),
      };

      gracefulShutdown.setCloudWatchTransport(mockTransport);
      await gracefulShutdown.shutdownLogger();

      expect(mockTransport.kthxbye).toHaveBeenCalled();
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });
  });

  describe('Process Signal Handlers', () => {
    it('should register SIGTERM handler on module load', () => {
      expect(processOnSpy).toHaveBeenCalledWith('SIGTERM', expect.any(Function));
    });

    it('should register SIGINT handler on module load', () => {
      expect(processOnSpy).toHaveBeenCalledWith('SIGINT', expect.any(Function));
    });

    it('should handle SIGTERM signal', async () => {
      const sigtermCall = processOnSpy.mock.calls.find((call: unknown[]) => call[0] === 'SIGTERM');
      expect(sigtermCall).toBeDefined();

      const sigtermHandler = sigtermCall![1] as (signal: string) => Promise<void>;
      await sigtermHandler('SIGTERM');

      expect(consoleLogSpy).toHaveBeenCalledWith('SIGTERM received, shutting down gracefully');
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
      expect(processExitSpy).toHaveBeenCalledWith(0);
    });

    it('should handle SIGINT signal', async () => {
      const sigintCall = processOnSpy.mock.calls.find((call: unknown[]) => call[0] === 'SIGINT');
      expect(sigintCall).toBeDefined();

      const sigintHandler = sigintCall![1] as (signal: string) => Promise<void>;
      await sigintHandler('SIGINT');

      expect(consoleLogSpy).toHaveBeenCalledWith('SIGINT received, shutting down gracefully');
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
      expect(processExitSpy).toHaveBeenCalledWith(0);
    });

    it('should handle signal handler errors synchronously', async () => {
      const mockTransport = {
        kthxbye: vi.fn(() => {
          throw new Error('Sync flush error');
        }),
      };

      gracefulShutdown.setCloudWatchTransport(mockTransport);

      const sigtermCall = processOnSpy.mock.calls.find((call: unknown[]) => call[0] === 'SIGTERM');
      const sigtermHandler = sigtermCall?.[1] as (signal: string) => Promise<void>;
      await sigtermHandler('SIGTERM');

      expect(consoleLogSpy).toHaveBeenCalledWith('SIGTERM received, shutting down gracefully');
      expect(consoleErrorSpy).toHaveBeenCalledWith('Error flushing CloudWatch logs:', expect.any(Error));
      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
      expect(processExitSpy).toHaveBeenCalledWith(0);
    });
  });

  describe('Edge Cases', () => {
    it('should handle null CloudWatch transport gracefully', async () => {
      gracefulShutdown.setCloudWatchTransport(null);
      await gracefulShutdown.shutdownLogger();

      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });

    it('should handle undefined CloudWatch transport gracefully', async () => {
      gracefulShutdown.setCloudWatchTransport(undefined);
      await gracefulShutdown.shutdownLogger();

      expect(consoleLogSpy).toHaveBeenCalledWith('Logger shutdown complete');
    });

    it('should handle rapid consecutive shutdown calls', async () => {
      await gracefulShutdown.shutdownLogger();
      expect(consoleLogSpy).toHaveBeenCalledTimes(1);

      consoleLogSpy.mockClear();

      await gracefulShutdown.shutdownLogger();
      expect(consoleLogSpy).toHaveBeenCalledTimes(0);
    });
  });
});
