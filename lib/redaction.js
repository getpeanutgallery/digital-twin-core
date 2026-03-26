/**
 * Redaction Utilities
 * Securely redact sensitive data from requests, responses, and cassettes
 */

const SECRET_HEADER_KEY_RE = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-goog-api-key|api[_-]?key)$/i;
const SECRET_FIELD_KEY_RE = /(authorization|api[_-]?key|client[_-]?secret|secret|token|password|session|cookie|set-cookie|access[_-]?token|refresh[_-]?token)/i;
const LARGE_BINARY_FIELD_KEY_RE = /^(data|bytes|base64|b64_json|audio|video|image|inline_data)$/i;
const LARGE_BINARY_MIN_LENGTH = 2048;

const SECRET_VALUE_PATTERNS = [
  { pattern: /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, replacement: 'Bearer [REDACTED]' },
  { pattern: /\bsk-(?:or-|proj-)?[A-Za-z0-9_-]{8,}\b/g, replacement: '[REDACTED_SECRET]' },
  { pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g, replacement: '[REDACTED_SECRET]' },
  { pattern: /([?&](?:api[_-]?key|token|key|auth|authorization)=)[^&\s]+/gi, replacement: '$1[REDACTED]' },
  { pattern: /data:([^;,]+)?;base64,[A-Za-z0-9+/=\s]{32,}/gi, replacement: 'data:$1;base64,[REDACTED]' }
];

const DEFAULT_REDACTION_PATTERNS = [
  {
    name: 'Authorization Header',
    pattern: /^authorization$/i,
    type: 'header',
    replacement: 'Bearer REDACTED'
  },
  {
    name: 'Proxy-Authorization Header',
    pattern: /^proxy-authorization$/i,
    type: 'header',
    replacement: 'Bearer REDACTED'
  },
  {
    name: 'Cookie Header',
    pattern: /^cookie$/i,
    type: 'header',
    replacement: 'REDACTED'
  },
  {
    name: 'Set-Cookie Header',
    pattern: /^set-cookie$/i,
    type: 'header',
    replacement: 'REDACTED'
  },
  {
    name: 'API Key Header',
    pattern: /^(x-api-key|x-goog-api-key|api[_-]?key)$/i,
    type: 'header',
    replacement: 'REDACTED'
  },
  {
    name: 'Authorization Bearer in body',
    pattern: /"Authorization"\s*:\s*"Bearer [^"]+"/gi,
    type: 'body',
    replacement: '"Authorization": "Bearer REDACTED"'
  },
  {
    name: 'API Key in body',
    pattern: /"api[_-]?key"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"api_key": "REDACTED"'
  },
  {
    name: 'Password in body',
    pattern: /"password"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"password": "REDACTED"'
  },
  {
    name: 'Token in body',
    pattern: /"token"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"token": "REDACTED"'
  },
  {
    name: 'Secret in body',
    pattern: /"secret"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"secret": "REDACTED"'
  },
  {
    name: 'Client secret in body',
    pattern: /"client[_-]?secret"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"client_secret": "REDACTED"'
  },
  {
    name: 'Access token in body',
    pattern: /"access[_-]?token"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"access_token": "REDACTED"'
  },
  {
    name: 'Refresh token in body',
    pattern: /"refresh[_-]?token"\s*:\s*"[^"]+"/gi,
    type: 'body',
    replacement: '"refresh_token": "REDACTED"'
  },
  {
    name: 'SSN pattern',
    pattern: /\b\d{3}-\d{2}-\d{4}\b/g,
    type: 'body',
    replacement: 'XXX-XX-XXXX'
  },
  {
    name: 'Credit Card pattern',
    pattern: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
    type: 'body',
    replacement: 'XXXX-XXXX-XXXX-XXXX'
  }
];

function sanitizeSecretString(value) {
  if (typeof value !== 'string') return value;

  let sanitized = value;
  for (const { pattern, replacement } of SECRET_VALUE_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

function looksLikeBase64Blob(value) {
  if (typeof value !== 'string') return false;

  const compact = value.replace(/\s+/g, '');
  if (compact.length < LARGE_BINARY_MIN_LENGTH) return false;
  if (!/^[A-Za-z0-9+/=]+$/.test(compact)) return false;

  return true;
}

function redactLargeBinaryBlob(value) {
  const compact = value.replace(/\s+/g, '');
  return `[REDACTED_BASE64_BLOB:${compact.length}_CHARS]`;
}

function sanitizeValue(value, depth = 0, seen = new WeakSet(), keyHint = '') {
  if (value === null || value === undefined) return value;
  if (depth > 8) return '[Truncated]';

  if (typeof value === 'string') {
    if (SECRET_FIELD_KEY_RE.test(keyHint)) {
      return '[REDACTED]';
    }
    if ((LARGE_BINARY_FIELD_KEY_RE.test(keyHint) || looksLikeBase64Blob(value)) && looksLikeBase64Blob(value)) {
      return redactLargeBinaryBlob(value);
    }
    return sanitizeSecretString(value);
  }

  if (typeof value !== 'object') return value;

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, seen, keyHint));
  }

  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_HEADER_KEY_RE.test(key) || SECRET_FIELD_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    out[key] = sanitizeValue(item, depth + 1, seen, key);
  }

  return out;
}

/**
 * Redact sensitive information from headers
 * @param {Object} headers - Headers object
 * @param {Array} patterns - Custom redaction patterns
 * @returns {Object} Redacted headers
 */
function redactHeaders(headers, patterns = []) {
  const allPatterns = [...DEFAULT_REDACTION_PATTERNS.filter(p => p.type === 'header'), ...patterns];
  const redacted = { ...headers };

  for (const [key, value] of Object.entries(redacted)) {
    for (const { pattern, replacement } of allPatterns) {
      if (pattern.test(key)) {
        if (typeof value === 'string') {
          redacted[key] = replacement;
        } else {
          redacted[key] = 'REDACTED';
        }
        break; // First match wins
      }
    }

    if (SECRET_HEADER_KEY_RE.test(key)) {
      if (/authorization/i.test(key)) {
        redacted[key] = 'Bearer REDACTED';
      } else {
        redacted[key] = 'REDACTED';
      }
    } else if (typeof redacted[key] === 'string') {
      redacted[key] = sanitizeSecretString(redacted[key]);
    }
  }

  return redacted;
}

/**
 * Redact sensitive information from body (string or JSON)
 * @param {string|Object} body - Request/response body
 * @param {Array} patterns - Custom redaction patterns
 * @returns {string|Object} Redacted body
 */
function redactBody(body, patterns = []) {
  if (body === null || body === undefined) {
    return body;
  }

  const allPatterns = [...DEFAULT_REDACTION_PATTERNS.filter(p => p.type === 'body'), ...patterns];

  // Handle JSON objects/arrays with recursive key-aware sanitization first.
  if (typeof body === 'object') {
    const sanitized = sanitizeValue(body);
    const jsonString = JSON.stringify(sanitized);
    const redactedString = redactString(jsonString, allPatterns);
    try {
      return JSON.parse(redactedString);
    } catch {
      return redactedString; // Return string if re-parsing fails
    }
  }

  // Handle string body
  return redactString(sanitizeSecretString(String(body)), allPatterns);
}

/**
 * Redact a string using patterns
 */
function redactString(str, patterns) {
  if (typeof str !== 'string') return str;
  let result = str;
  for (const { pattern, replacement } of patterns) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

/**
 * Redact an entire request object
 */
function redactRequest(request, patterns = []) {
  const sanitized = sanitizeValue(request);
  return {
    ...sanitized,
    headers: redactHeaders(request.headers || {}, patterns),
    body: redactBody(request.body, patterns)
  };
}

/**
 * Redact an entire response object
 */
function redactResponse(response, patterns = []) {
  const sanitized = sanitizeValue(response);
  return {
    ...sanitized,
    headers: redactHeaders(response.headers || {}, patterns),
    body: redactBody(response.body, patterns)
  };
}

/**
 * Redact a cassette (all interactions + metadata/debug envelopes)
 */
function redactCassette(cassette, patterns = []) {
  const redacted = sanitizeValue({ ...cassette });
  redacted.meta = sanitizeValue(cassette.meta || {});
  redacted.interactions = (cassette.interactions || []).map(interaction => ({
    ...sanitizeValue(interaction),
    request: redactRequest(interaction.request || {}, patterns),
    response: redactResponse(interaction.response || {}, patterns)
  }));
  redacted.meta.redacted = true;
  redacted.meta.redactedAt = new Date().toISOString();
  redacted.meta.redactionVersion = 2;
  return redacted;
}

/**
 * Add a custom redaction pattern
 */
function createRedactionPattern(config) {
  return {
    name: config.name || 'Custom',
    pattern: config.pattern,
    type: config.type || 'body',
    replacement: config.replacement || 'REDACTED'
  };
}

module.exports = {
  redactHeaders,
  redactBody,
  redactRequest,
  redactResponse,
  redactCassette,
  createRedactionPattern,
  sanitizeSecretString,
  sanitizeValue,
  DEFAULT_REDACTION_PATTERNS
};
