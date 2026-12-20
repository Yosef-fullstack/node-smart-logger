import type { SanitizeOptions } from '../types.js';
import { sanitizeOptionsSchema } from './schemas.js';

const REDACTED = '[REDACTED]';
const SENSITIVE_KEYS = new Set([
  'password', 'passwd', 'pwd', 'secret', 'clientsecret', 'token',
  'accesstoken', 'refreshtoken', 'idtoken', 'apikey', 'authorization',
  'proxyauthorization', 'cookie', 'setcookie', 'privatekey',
  'accesskey', 'accesskeyid', 'secretaccesskey', 'sessiontoken',
  'signature', 'sig', 'credential', 'credentials',
  'xamzsignature', 'xamzcredential', 'xamzsecuritytoken',
  'xgoogsignature', 'xgoogcredential', 'googleaccessid', 'awsaccesskeyid',
]);

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_\s]/g, '');
}

function escapeControls(value: string): string {
  return Array.from(value, (character): string => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f
      ? `\\u${code.toString(16).padStart(4, '0')}`
      : character;
  }).join('');
}

export function createSanitizer(options: SanitizeOptions = {}): (value: unknown) => unknown {
  const parsed = sanitizeOptionsSchema.parse(options);
  const maxDepth = parsed.maxDepth ?? 10;
  const maxStringLength = parsed.maxStringLength ?? 10_000;
  const sensitiveKeys = new Set(SENSITIVE_KEYS);
  for (const key of parsed.redactKeys ?? []) {
    sensitiveKeys.add(normalizeKey(key));
  }
  return (value: unknown): unknown => {
    const ancestors = new WeakSet<object>();
  
    function sanitizeString(input: string): string {
      const urlsRedacted = input.replace(
        /(?:https?:\/\/[^\s<>"']+|(?:^|(?<=[\s"'(<]))\/[^\s<>"']*\?[^\s<>"']+)/gi,
        (candidate): string => {
          const isRelative = candidate.startsWith('/');
          try {
            const url = isRelative
              ? new URL(candidate, 'http://localhost')
              : new URL(candidate);
            let changed = false;
            if (!isRelative && (url.username || url.password)) {
              url.username = REDACTED;
              url.password = '';
              changed = true;
            }
            for (const key of new Set(url.searchParams.keys())) {
              if (sensitiveKeys.has(normalizeKey(key))) {
                url.searchParams.set(key, REDACTED);
                changed = true;
              }
            }
            if (!changed) return candidate;
            if (!isRelative) return url.href;
            return candidate.startsWith('//')
              ? url.href.slice('http:'.length)
              : `${url.pathname}${url.search}${url.hash}`;
          } catch {
            return REDACTED;
          }
        },
      );
      const escaped = escapeControls(urlsRedacted);
      return escaped.length > maxStringLength
        ? `${escaped.slice(0, maxStringLength)}[TRUNCATED]`
        : escaped;
    }
  
    function visit(input: unknown, depth: number): unknown {
      if (typeof input === 'string') return sanitizeString(input);
      if (input === null || input === undefined || typeof input === 'boolean') return input;
      if (typeof input === 'number') return Number.isFinite(input) ? input : String(input);
      if (typeof input === 'bigint') return input.toString();
      if (typeof input === 'symbol') return '[Symbol]';
      if (typeof input === 'function') return '[Function]';
      if (typeof input !== 'object') return '[Unsupported]';
      if (ancestors.has(input)) return '[Circular]';
      if (depth >= maxDepth) return '[MaxDepth]';
      if (input instanceof Date) {
        return Number.isNaN(input.getTime()) ? '[Invalid Date]' : input.toISOString();
      }
      if (ArrayBuffer.isView(input) || input instanceof ArrayBuffer) return '[Binary]';
  
      ancestors.add(input);
      try {
        if (Array.isArray(input)) {
          return Array.from({ length: input.length }, (_, index): unknown => {
            const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
            return descriptor && 'value' in descriptor
              ? visit(descriptor.value, depth + 1)
              : '[Accessor or empty slot]';
          });
        }
        const output: Record<string, unknown> = {};
        const descriptors = Object.getOwnPropertyDescriptors(input);
        for (const [key, descriptor] of Object.entries(descriptors)) {
          if (!descriptor.enumerable && !(input instanceof Error && ['name', 'message', 'stack', 'cause'].includes(key))) {
            continue;
          }
          const sanitized = sensitiveKeys.has(normalizeKey(key))
            ? REDACTED
            : 'value' in descriptor
              ? visit(descriptor.value, depth + 1)
              : '[Accessor]';
          Object.defineProperty(output, sanitizeString(key), {
            value: sanitized,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        }
        if (input instanceof Error && !Object.hasOwn(output, 'name')) {
          output.name = 'Error';
        }
        return output;
      } catch {
        return '[Unserializable]';
      } finally {
        ancestors.delete(input);
      }
    }
  
    return visit(value, 0);
  };
}

export function sanitizeForLogging(value: unknown, options: SanitizeOptions = {}): unknown {
  return createSanitizer(options)(value);
}
