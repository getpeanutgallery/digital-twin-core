/**
 * Request Normalizer and Stable Hashing
 * Normalizes HTTP requests for deterministic hashing and comparison
 */

const crypto = require('crypto');

/**
 * Normalize a request object to a canonical form
 * @param {Object} request - The request to normalize
 * @param {Object} options - Normalization options
 * @returns {Object} Normalized request
 */
function normalizeRequest(request, options = {}) {
  const {
    includeHeaders = true,
    includeBody = true,
    headerWhitelist = null, // null = all, array = specific
    headerBlacklist = ['authorization', 'cookie', 'set-cookie', 'x-api-key'],
    bodyTruncate = 10000,
    sortHeaders = true
  } = options;

  const normalized = {
    method: request.method ? request.method.toUpperCase() : 'GET',
    url: normalizeUrl(request.url, options),
    protocol: request.protocol || 'http:'
  };

  if (includeHeaders && request.headers) {
    const headers = { ...request.headers };
    // Remove sensitive headers by default
    for (const [key] of Object.entries(headers)) {
      const lowerKey = key.toLowerCase();
      if (headerBlacklist.includes(lowerKey)) {
        delete headers[key];
      }
      if (headerWhitelist && !headerWhitelist.includes(lowerKey)) {
        delete headers[key];
      }
    }
    // Sort headers for deterministic output
    normalized.headers = sortHeaders
      ? Object.keys(headers).sort().reduce((obj, key) => {
          obj[key] = headers[key];
          return obj;
        }, {})
      : headers;
  }

  if (includeBody && request.body) {
    const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    normalized.body = body.length > bodyTruncate ? body.substring(0, bodyTruncate) + '...' : body;
  }

  return normalized;
}

/**
 * Normalize URL by removing query parameters if needed, standardizing port, etc.
 */
function normalizeUrl(url, options = {}) {
  try {
    const parsed = new URL(url);
    // Remove default ports
    if ((parsed.protocol === 'http:' && parsed.port === '80') ||
        (parsed.protocol === 'https:' && parsed.port === '443')) {
      parsed.port = '';
    }
    // Optionally strip query params
    if (options.ignoreQuery) {
      parsed.search = '';
    }
    if (options.ignoreSearch) {
      parsed.search = '';
    }
    return parsed.toString();
  } catch {
    return url; // Return as-is if invalid
  }
}

/**
 * Create a stable hash from a normalized request
 * Uses SHA-256 for deterministic output
 * @param {Object} normalized - Normalized request
 * @returns {string} Hex-encoded SHA-256 hash
 */
function stableHash(normalized) {
  const canonical = JSON.stringify(normalized, Object.keys(normalized).sort(), 2);
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Normalize and hash in one step
 */
function normalizeAndHash(request, options) {
  const normalized = normalizeRequest(request, options);
  return {
    normalized,
    hash: stableHash(normalized)
  };
}

module.exports = {
  normalizeRequest,
  normalizeUrl,
  stableHash,
  normalizeAndHash
};