export const LOG_LEVELS = [
  'critical',
  'alert',
  'error',
  'warn',
  'info',
  'http',
  'verbose',
  'debug',
  'silly',
] as const;

export const LOG_FORMATS = ['json', 'text'] as const;

export const JSON_FORMATS = ['default', 'gcp'] as const;
