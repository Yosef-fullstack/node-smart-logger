// Types for rate limiting configuration and metrics
interface RateLimitConfig {
  globalLimit: number;
  windowMs: number;
  perLevelLimits: Record<string, number>;
  samplingRates: Record<string, number>;
}

interface RateLimitState {
  logCount: number;
  lastLogTime: number;
  perLevelCount: Record<string, number>;
  totalLogs: number;
  droppedLogs: number;
  sampledLogs: number;
  rateLimitHits: number;
}

interface RateLimitMetrics {
  totalLogs: number;
  droppedLogs: number;
  sampledLogs: number;
  rateLimitHits: number;
  currentRate: number;
}

export interface RateLimitResult {
  allowed: boolean;
  sampled: boolean;
  reason?: string;
}

// Default configuration
const DEFAULT_RATE_LIMIT = 1000;
const DEFAULT_RATE_LIMIT_WINDOW = 1000;
const DEFAULT_SAMPLING_RATE = 0.1;

// Parse ENV configuration
function parseEnvConfig(): RateLimitConfig {
  const globalLimit = parseInt(process.env.LOG_RATE_LIMIT || String(DEFAULT_RATE_LIMIT), 10) || DEFAULT_RATE_LIMIT;
  const windowMs = parseInt(process.env.LOG_RATE_WINDOW || String(DEFAULT_RATE_LIMIT_WINDOW), 10) || DEFAULT_RATE_LIMIT_WINDOW;
  
  // Per-level limits
  const perLevelLimits: Record<string, number> = {};
  const levels = ['debug', 'info', 'warn', 'error', 'http', 'verbose', 'silly'];
  
  for (const level of levels) {
    const envKey = `LOG_RATE_LIMIT_${level.toUpperCase()}`;
    const envValue = process.env[envKey];
    if (envValue) {
      const parsed = parseInt(envValue, 10);
      if (parsed > 0) {
        perLevelLimits[level] = parsed;
      }
    }
  }
  
  // Sampling rates
  const samplingRates: Record<string, number> = {};
  for (const level of levels) {
    const envKey = `LOG_SAMPLING_${level.toUpperCase()}`;
    const envValue = process.env[envKey];
    if (envValue) {
      const parsed = parseFloat(envValue);
      if (parsed >= 0 && parsed <= 1) {
        samplingRates[level] = parsed;
      }
    } else {
      samplingRates[level] = DEFAULT_SAMPLING_RATE;
    }
  }
  
  return {
    globalLimit,
    windowMs,
    perLevelLimits,
    samplingRates
  };
}

// Global state
let config: RateLimitConfig = parseEnvConfig();
let state: RateLimitState = {
  logCount: 0,
  lastLogTime: Date.now(),
  perLevelCount: {},
  totalLogs: 0,
  droppedLogs: 0,
  sampledLogs: 0,
  rateLimitHits: 0
};

/**
 * Enhanced rate limiting function with per-level support
 * @param level - Log level (optional, defaults to global limit)
 * @returns {RateLimitResult} Result of rate limiting check
 */
export function checkRateLimit(level?: string): RateLimitResult {
  const now = Date.now();

  // Reset window if time passed
  if (now - state.lastLogTime >= config.windowMs) {
    state.logCount = 0;
    state.perLevelCount = {};
    state.lastLogTime = now;
  }

  state.totalLogs++;

  // Check global limit first
  if (state.logCount >= config.globalLimit) {
    state.rateLimitHits++;
    return handleRateLimitExceeded(level);
  }

  // Check per-level limit if specified
  if (level && config.perLevelLimits[level]) {
    const levelCount = state.perLevelCount[level] || 0;
    if (levelCount >= config.perLevelLimits[level]) {
      state.rateLimitHits++;
      return handleRateLimitExceeded(level);
    }
    state.perLevelCount[level] = levelCount + 1;
  }

  // Allow the log
  state.logCount++;
  return { allowed: true, sampled: false };
}

/**
 * Handle rate limit exceeded with sampling strategy
 * @param level - Log level for sampling rate
 * @returns {RateLimitResult} Result of rate limit exceeded handling
 */
function handleRateLimitExceeded(level?: string): RateLimitResult {
  if (!level) {
    state.droppedLogs++;
    return { allowed: false, sampled: false, reason: 'Rate limit exceeded' };
  }

  const samplingRate = config.samplingRates[level] || DEFAULT_SAMPLING_RATE;
  
  try {
    if (Math.random() < samplingRate) {
      state.sampledLogs++;
      state.logCount++; // Still count against rate limit
      if (config.perLevelLimits[level]) {
        state.perLevelCount[level] = (state.perLevelCount[level] || 0) + 1;
      }
      return { allowed: true, sampled: true };
    } else {
      state.droppedLogs++;
      return { allowed: false, sampled: false, reason: 'Rate limit exceeded' };
    }
  } catch {
    // If sampling calculation fails, allow the log
    state.sampledLogs++;
    return { allowed: true, sampled: true };
  }
}

/**
 * Get current rate limiting metrics
 * @returns {RateLimitMetrics} Current metrics
 */
export function getRateLimitMetrics(): RateLimitMetrics {
  const now = Date.now();
  const timeWindow = Math.max(1, (now - state.lastLogTime) / 1000); // Avoid division by zero
  const currentRate = Math.round(state.logCount / timeWindow);

  return {
    totalLogs: state.totalLogs,
    droppedLogs: state.droppedLogs,
    sampledLogs: state.sampledLogs,
    rateLimitHits: state.rateLimitHits,
    currentRate
  };
}

/**
 * Reset rate limiting state
 * @param now - Optional timestamp for reset
 */
export function resetRateLimit(now: number = Date.now()): void {
  state = {
    logCount: 0,
    lastLogTime: now,
    perLevelCount: {},
    totalLogs: 0,
    droppedLogs: 0,
    sampledLogs: 0,
    rateLimitHits: 0
  };
}

/**
 * Update rate limiting configuration (useful for testing)
 * @param newConfig - New configuration
 */
export function updateRateLimitConfig(newConfig: Partial<RateLimitConfig>): void {
  config = { ...config, ...newConfig };
}
