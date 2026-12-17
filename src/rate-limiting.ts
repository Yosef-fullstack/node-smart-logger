import { performance } from 'node:perf_hooks';
import type {
  LogLevel,
  RateLimitConfig,
  RateLimitMetrics,
  RateLimitResult,
} from './types.js';
import { rateLimitConfigSchema } from './validation/schemas.js';

export class RateLimiter {
  private readonly options: RateLimitConfig;
  private windowStart = performance.now();
  private windowCount = 0;
  private readonly levelCounts = new Map<LogLevel, number>();
  private totalLogs = 0;
  private droppedLogs = 0;
  private sampledLogs = 0;
  private rateLimitHits = 0;

  constructor(options: RateLimitConfig = {}) {
    this.options = rateLimitConfigSchema.parse(options);
  }

  private refreshWindow(now: number): void {
    if (now - this.windowStart >= (this.options.windowMs ?? 1000)) {
      this.windowStart = now;
      this.windowCount = 0;
      this.levelCounts.clear();
    }
  }

  checkRateLimit(level: LogLevel): RateLimitResult {
    this.refreshWindow(performance.now());
    this.totalLogs++;
    const levelCount = this.levelCounts.get(level) ?? 0;
    const levelLimit = this.options.perLevelLimits?.[level];
    const reason = this.windowCount >= (this.options.globalLimit ?? 1000)
      ? 'global-limit'
      : levelLimit !== undefined && levelCount >= levelLimit
        ? 'level-limit'
        : undefined;

    if (reason !== undefined) {
      this.rateLimitHits++;
      const samplingRate = this.options.samplingRates?.[level] ?? 0;
      if (samplingRate === 0 || (samplingRate < 1 && Math.random() >= samplingRate)) {
        this.droppedLogs++;
        return { allowed: false, sampled: false, reason };
      }
      this.sampledLogs++;
    }

    this.windowCount++;
    this.levelCounts.set(level, levelCount + 1);
    return reason === undefined
      ? { allowed: true, sampled: false }
      : { allowed: true, sampled: true, reason };
  }

  getRateLimitMetrics(): RateLimitMetrics {
    const now = performance.now();
    this.refreshWindow(now);
    return {
      totalLogs: this.totalLogs,
      droppedLogs: this.droppedLogs,
      sampledLogs: this.sampledLogs,
      rateLimitHits: this.rateLimitHits,
      currentRate: Math.round(this.windowCount / Math.max(1, (now - this.windowStart) / 1000)),
    };
  }

  resetRateLimit(): void {
    this.windowStart = performance.now();
    this.windowCount = 0;
    this.levelCounts.clear();
    this.totalLogs = 0;
    this.droppedLogs = 0;
    this.sampledLogs = 0;
    this.rateLimitHits = 0;
  }
}
