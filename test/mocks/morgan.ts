import { vi } from 'vitest';

interface MorganOptions {
  skip?: (req: unknown, res: unknown) => boolean;
  stream?: { write: (line: string) => void };
}

const morgan = vi.fn((_format: string, options?: MorganOptions) => {
  return (req: unknown, res: unknown, next: () => void): void => {
    if (options?.skip?.(req, res)) {
      next();
      return;
    }
    options?.stream?.write('mock log message');
    next();
  };
});

export default morgan;
