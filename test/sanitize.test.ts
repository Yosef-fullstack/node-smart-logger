import { describe, expect, it } from 'vitest';
import { createSanitizer, sanitizeForLogging } from '../src/validation/sanitize.js';

describe('sanitizeForLogging', () => {
  it('redacts nested keys without mutating the input', () => {
    const input = { password: 'secret', nested: [{ 'API-Key': 'key', count: 3 }] };
    expect(sanitizeForLogging(input)).toEqual({
      password: '[REDACTED]',
      nested: [{ 'API-Key': '[REDACTED]', count: 3 }],
    });
    expect(input.password).toBe('secret');
    expect(input.nested[0]?.['API-Key']).toBe('key');
  });

  it('adds custom redaction keys without disabling built-in protection', () => {
    expect(sanitizeForLogging({ email: 'private', token: 'secret', safe: true }, {
      redactKeys: ['EMAIL'],
    })).toEqual({ email: '[REDACTED]', token: '[REDACTED]', safe: true });
  });

  it.each([
    ['X-Amz-Signature', 'X-Amz-Credential', 'X-Amz-Security-Token'],
    ['X-Goog-Signature', 'X-Goog-Credential', 'GoogleAccessId'],
    ['sig', 'token', 'api_key'],
  ])('redacts signed URL parameters %j', (...keys) => {
    const source = new URL('https://example.com/object?part=1');
    for (const key of keys) source.searchParams.set(key, 'private-value');
    const result = sanitizeForLogging(source.href);
    expect(typeof result).toBe('string');
    const url = new URL(String(result));
    for (const key of keys) expect(url.searchParams.get(key)).toBe('[REDACTED]');
    expect(url.searchParams.get('part')).toBe('1');
    expect(result).not.toContain('private-value');
  });

  it('redacts repeated sensitive query parameters and user credentials', () => {
    const result = sanitizeForLogging('https://alice:private@example.com/?token=one&token=two&mode=read');
    const url = new URL(String(result));
    expect(url.searchParams.getAll('token')).toEqual(['[REDACTED]']);
    expect(url.searchParams.get('mode')).toBe('read');
    expect(result).not.toContain('alice');
    expect(result).not.toContain('private');
  });

  it('handles URLs embedded in messages without matching benign parameter names', () => {
    const result = sanitizeForLogging('Fetch https://example.com/?signatureVersion=4&token=private now');
    expect(result).toContain('signatureVersion=4');
    expect(result).not.toContain('private');
    expect(result).toContain(' now');
  });

  it('redacts sensitive query parameters in relative URLs while preserving benign ones', () => {
    expect(sanitizeForLogging('/path?token=topsecret&mode=read')).toBe('/path?token=%5BREDACTED%5D&mode=read');
    expect(sanitizeForLogging('GET /callback?X-Amz-Signature=sig123&page=2 200'))
      .toBe('GET /callback?X-Amz-Signature=%5BREDACTED%5D&page=2 200');
    expect(sanitizeForLogging('/items?page=1&sort=asc')).toBe('/items?page=1&sort=asc');
  });

  it('detects cycles but preserves repeated non-circular objects', () => {
    const shared = { value: 1 };
    const input: Record<string, unknown> = { first: shared, second: shared };
    input.self = input;
    expect(sanitizeForLogging(input)).toEqual({
      first: { value: 1 }, second: { value: 1 }, self: '[Circular]',
    });
  });

  it('bounds depth and string length', () => {
    expect(sanitizeForLogging({ child: { value: 1 } }, { maxDepth: 1 })).toEqual({ child: '[MaxDepth]' });
    expect(sanitizeForLogging('abcdef', { maxStringLength: 3 })).toBe('abc[TRUNCATED]');
  });

  it('escapes control characters', () => {
    expect(sanitizeForLogging('a\n\r\t\0\u007f')).toBe('a\\u000a\\u000d\\u0009\\u0000\\u007f');
  });

  it('does not invoke getters or toJSON', () => {
    let accessed = false;
    const input = {
      get secretValue(): string { accessed = true; throw new Error('getter'); },
      toJSON(): never { throw new Error('toJSON'); },
    };
    expect(sanitizeForLogging(input)).toEqual({ secretValue: '[Accessor]', toJSON: '[Function]' });
    expect(accessed).toBe(false);
  });

  it('serializes error details and redacts custom sensitive fields', () => {
    const error = Object.assign(new Error('failure'), { token: 'private' });
    expect(sanitizeForLogging(error)).toMatchObject({
      name: 'Error', message: 'failure', stack: expect.any(String), token: '[REDACTED]',
    });
  });

  it('handles dates, binary data and non-JSON primitive values', () => {
    expect(sanitizeForLogging({
      date: new Date('2026-01-01T00:00:00Z'),
      invalid: new Date(NaN), bytes: Buffer.from('private'),
      integer: 12n, number: Infinity, missing: undefined,
    })).toEqual({
      date: '2026-01-01T00:00:00.000Z', invalid: '[Invalid Date]',
      bytes: '[Binary]', integer: '12', number: 'Infinity', missing: undefined,
    });
  });

  it('preserves null, booleans and finite numbers', () => {
    expect(sanitizeForLogging([null, true, false, 0, 1.5])).toEqual([null, true, false, 0, 1.5]);
  });

  it('rejects invalid configuration', () => {
    expect(() => sanitizeForLogging('value', { maxDepth: -1 })).toThrow();
    expect(() => sanitizeForLogging('value', { maxStringLength: 0 })).toThrow();
  });
});

describe('createSanitizer', () => {
  it('isolates configuration and resets traversal state between calls', () => {
    const keys = ['email'];
    const sanitize = createSanitizer({ redactKeys: keys });
    keys.push('safe');
    const input: Record<string, unknown> = { email: 'private', safe: true };
    input.self = input;
    const expected = { email: '[REDACTED]', safe: true, self: '[Circular]' };
    expect(sanitize(input)).toEqual(expected);
    expect(sanitize(input)).toEqual(expected);
    expect(createSanitizer()({ email: 'public' })).toEqual({ email: 'public' });
  });
});
