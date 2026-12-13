import { describe, expect, it } from 'vitest';
import {
  sanitizeForLogging,
  validateLoggerContext,
  validateServiceName,
  validateLogLevel,
} from '../src/validation.js';

describe('Validation functions', () => {
  describe('sanitizeForLogging', () => {
    it('should sanitize strings with special characters', () => {
      const input = 'Test string\nwith newlines\rand carriage returns\ttabs\0nulls';
      const expected = 'Test string\\nwith newlines\\rand carriage returns\\ttabs\\0nulls';

      expect(sanitizeForLogging(input)).toBe(expected);
    });

    it('should handle non-string inputs', () => {
      const inputs: unknown[] = [123, null, undefined, true];
      const expected = ['123', 'null', 'undefined', 'true'];
      inputs.forEach((input, i) => {
        expect(sanitizeForLogging(input as string)).toBe(expected[i]);
      });
    });

    it('should return empty string for empty input', () => {
      expect(sanitizeForLogging('')).toBe('');
    });
  });

  describe('validateLoggerContext', () => {
    it('should validate and sanitize valid context data', () => {
      const input = {
        traceId: '123e4567-e89b-12d3-a456-426614174000',
        requestId: 'test-request-id',
        operationId: '123e4567-e89b-12d3-a456-426614174001',
        deviceId: 'test-device-id',
        userId: 'test-user-id',
      };

      expect(validateLoggerContext(input)).toEqual(input);
    });

    it('should ignore invalid UUIDs', () => {
      const result = validateLoggerContext({
        traceId: 'invalid-uuid',
        requestId: 'test-request-id',
        operationId: 'another-invalid-uuid',
        deviceId: 'test-device-id',
        userId: 'test-user-id',
      });

      expect(result).toEqual({
        requestId: 'test-request-id',
        deviceId: 'test-device-id',
        userId: 'test-user-id',
      });
    });

    it('should sanitize context data', () => {
      const result = validateLoggerContext({
        traceId: '123e4567-e89b-12d3-a456-426614174000',
        requestId: 'test-request-id\nwith newline',
        operationId: '123e4567-e89b-12d3-a456-426614174001',
        deviceId: 'test-device-id\rwith carriage return',
        userId: 'test-user-id\twith tab',
      });

      expect(result).toEqual({
        traceId: '123e4567-e89b-12d3-a456-426614174000',
        requestId: 'test-request-id\\nwith newline',
        operationId: '123e4567-e89b-12d3-a456-426614174001',
        deviceId: 'test-device-id\\rwith carriage return',
        userId: 'test-user-id\\twith tab',
      });
    });

    it('should handle empty context', () => {
      expect(validateLoggerContext({})).toEqual({});
    });
  });

  describe('validateServiceName', () => {
    it('should validate and sanitize valid service names', () => {
      expect(validateServiceName('test-service')).toBe('test-service');
      expect(validateServiceName('  test-service  ')).toBe('test-service');
    });

    it('should use default for empty service names', () => {
      const inputs: unknown[] = ['', null, undefined];
      for (const input of inputs) {
        expect(validateServiceName(input as string)).toBe('default');
      }
    });

    it('should truncate long service names', () => {
      expect(validateServiceName('a'.repeat(150))).toHaveLength(100);
    });

    it('should sanitize service names', () => {
      expect(validateServiceName('test-service\nwith newline')).toBe(
        'test-service\\nwith newline',
      );
    });
  });

  describe('validateLogLevel', () => {
    it('should validate valid log levels', () => {
      for (const level of ['error', 'warn', 'info', 'http', 'verbose', 'debug', 'silly']) {
        expect(validateLogLevel(level)).toBe(level);
      }
    });

    it('should use default for invalid log levels', () => {
      const inputs: unknown[] = ['invalid', '', null];
      for (const input of inputs) {
        expect(validateLogLevel(input as string)).toBe('info');
      }
    });

    it('should handle case insensitive log levels', () => {
      expect(validateLogLevel('ERROR')).toBe('error');
      expect(validateLogLevel('Warn')).toBe('warn');
      expect(validateLogLevel('INFO')).toBe('info');
    });
  });
});
