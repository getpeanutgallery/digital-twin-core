/**
 * Redaction Utilities
 * Securely redact sensitive data from requests, responses, and cassettes
 */

const DEFAULT_REDACTION_PATTERNS = [
  {
    name: 'Authorization Header',
    pattern: /^authorization$/i,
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
    pattern: /^x-api-key$/i,
    type: 'header',
    replacement: 'REDACTED'
  },
  {
    name: 'Authorization Bearer in body',
    pattern: /"Authorization":\s*"Bearer [^"]+"/gi,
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
          // Handle multiple cookies by splitting
          if (pattern.test(key)) {
            redacted[key] = replacement;
          }
        }
        break; // First match wins
      }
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

  // Handle JSON objects
  if (typeof body === 'object') {
    const jsonString = JSON.stringify(body);
    const redactedString = redactString(jsonString, allPatterns);
    try {
      return JSON.parse(redactedString);
    } catch {
      return redactedString; // Return string if re-parsing fails
    }
  }

  // Handle string body
  return redactString(String(body), allPatterns);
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
  return {
    ...request,
    headers: redactHeaders(request.headers || {}, patterns),
    body: redactBody(request.body, patterns)
  };
}

/**
 * Redact an entire response object
 */
function redactResponse(response, patterns = []) {
  return {
    ...response,
    headers: redactHeaders(response.headers || {}, patterns),
    body: redactBody(response.body, patterns)
  };
}

/**
 * Redact a cassette (all interactions)
 */
function redactCassette(cassette, patterns = []) {
  const redacted = { ...cassette };
  redacted.interactions = cassette.interactions.map(interaction => ({
    ...interaction,
    request: redactRequest(interaction.request, patterns),
    response: redactResponse(interaction.response, patterns)
  }));
  redacted.meta.redacted = true;
  redacted.meta.redactedAt = new Date().toISOString();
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
  DEFAULT_REDACTION_PATTERNS
};