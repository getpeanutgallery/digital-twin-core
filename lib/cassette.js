/**
 * Cassette Schema v1.1
 * Defines the structure for recording and replaying request/response interactions.
 *
 * v1.1 is backward-compatible with v1.0 cassettes while adding validation for
 * recorded transport/provider failures persisted by digital-twin-router.
 */

const CASSETTE_VERSION = '1.1';
const SUPPORTED_CASSETTE_VERSIONS = new Set(['1.0', '1.1']);
const RECORDED_FAILURE_VERSION = 'digital-twin-router.recorded-failure/v1';

/**
 * Create an empty cassette metadata object
 */
function createCassetteMeta(name, options = {}) {
  return {
    version: options.version || CASSETTE_VERSION,
    name,
    description: options.description || '',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    tags: options.tags || [],
    metadata: options.metadata || {}
  };
}

/**
 * Create a cassette entry (request/response pair)
 */
function createCassetteEntry(request, response, options = {}) {
  return {
    id: options.id || generateEntryId(),
    request: { ...request }, // shallow copy preserving exact shape
    response: { ...response },
    timestamp: new Date().toISOString(),
    durationMs: options.durationMs || null,
    interactionId: options.interactionId || null
  };
}

/**
 * Generate a unique entry ID
 */
function generateEntryId() {
  return `entry_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Cassette file structure
 * {
 *   "version": "1.1",
 *   "meta": { ... },
 *   "interactions": [
 *     { "id": "...", "request": {...}, "response": {...}, "timestamp": "...", ... }
 *   ]
 * }
 */

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoDateString(value) {
  return isNonEmptyString(value) && !Number.isNaN(Date.parse(value));
}

function validateRequestLike(request, errors, path) {
  if (!isPlainObject(request)) {
    errors.push(`${path} must be an object`);
    return;
  }

  if (!isNonEmptyString(request.method)) {
    errors.push(`${path}.method must be a non-empty string`);
  }

  if (!isNonEmptyString(request.url)) {
    errors.push(`${path}.url must be a non-empty string`);
  }

  if (request.headers !== undefined && !isPlainObject(request.headers)) {
    errors.push(`${path}.headers must be an object when present`);
  }
}

function validateProviderExchange(exchange, errors, path) {
  if (!isPlainObject(exchange)) {
    errors.push(`${path} must be an object`);
    return;
  }

  if (!isNonEmptyString(exchange.method)) {
    errors.push(`${path}.method must be a non-empty string`);
  }

  if (!isNonEmptyString(exchange.url)) {
    errors.push(`${path}.url must be a non-empty string`);
  }

  if (exchange.headers !== undefined && !isPlainObject(exchange.headers)) {
    errors.push(`${path}.headers must be an object when present`);
  }
}

function validateProviderResponse(exchange, errors, path) {
  if (!isPlainObject(exchange)) {
    errors.push(`${path} must be an object`);
    return;
  }

  if (exchange.status !== undefined && (typeof exchange.status !== 'number' || !Number.isFinite(exchange.status))) {
    errors.push(`${path}.status must be a finite number when present`);
  }

  if (exchange.headers !== undefined && !isPlainObject(exchange.headers)) {
    errors.push(`${path}.headers must be an object when present`);
  }
}

function validateRecordedFailureRef(recordedFailure, errors, path) {
  if (!isPlainObject(recordedFailure)) {
    errors.push(`${path} must be an object`);
    return;
  }

  if (recordedFailure.version !== RECORDED_FAILURE_VERSION) {
    errors.push(`${path}.version must be ${RECORDED_FAILURE_VERSION}`);
  }

  for (const field of ['cassetteName', 'storeDir', 'cassettePath', 'interactionId', 'requestHash']) {
    if (!isNonEmptyString(recordedFailure[field])) {
      errors.push(`${path}.${field} must be a non-empty string`);
    }
  }

  if (!isIsoDateString(recordedFailure.recordedAt)) {
    errors.push(`${path}.recordedAt must be an ISO timestamp string`);
  }

  validateRequestLike(recordedFailure.request, errors, `${path}.request`);
}

function validateRecordedErrorEnvelope(response, errors, path) {
  if (response.__digitalTwinError !== true) {
    return;
  }

  if (!isPlainObject(response.error)) {
    errors.push(`${path}.error must be an object when ${path}.__digitalTwinError is true`);
    return;
  }

  const error = response.error;

  if (!isNonEmptyString(error.name)) {
    errors.push(`${path}.error.name must be a non-empty string`);
  }

  if (!isNonEmptyString(error.message)) {
    errors.push(`${path}.error.message must be a non-empty string`);
  }

  if (error.code !== undefined && !isNonEmptyString(error.code)) {
    errors.push(`${path}.error.code must be a non-empty string when present`);
  }

  if (error.requestId !== undefined && !isNonEmptyString(error.requestId)) {
    errors.push(`${path}.error.requestId must be a non-empty string when present`);
  }

  if (error.provider !== undefined && !isNonEmptyString(error.provider)) {
    errors.push(`${path}.error.provider must be a non-empty string when present`);
  }

  for (const field of ['failureCategory', 'failureCode']) {
    if (error[field] !== undefined && !isNonEmptyString(error[field])) {
      errors.push(`${path}.error.${field} must be a non-empty string when present`);
    }
  }

  if (error.retryable !== undefined && typeof error.retryable !== 'boolean') {
    errors.push(`${path}.error.retryable must be a boolean when present`);
  }

  if (error.classification !== undefined && !isNonEmptyString(error.classification)) {
    errors.push(`${path}.error.classification must be a non-empty string when present`);
  }

  if (error.status !== undefined && (typeof error.status !== 'number' || !Number.isFinite(error.status))) {
    errors.push(`${path}.error.status must be a finite number when present`);
  }

  if (error.providerRequest !== undefined) {
    validateProviderExchange(error.providerRequest, errors, `${path}.error.providerRequest`);
  }

  if (error.providerResponse !== undefined) {
    validateProviderResponse(error.providerResponse, errors, `${path}.error.providerResponse`);
  }

  if (error.recordedFailure !== undefined) {
    validateRecordedFailureRef(error.recordedFailure, errors, `${path}.error.recordedFailure`);
  }

  if (error.debug !== undefined && !isPlainObject(error.debug)) {
    errors.push(`${path}.error.debug must be an object when present`);
  }
}

function validateInteraction(interaction, idx, errors) {
  const path = `Interaction ${idx}`;

  if (!isPlainObject(interaction)) {
    errors.push(`${path}: must be an object`);
    return;
  }

  if (!isNonEmptyString(interaction.id)) {
    errors.push(`${path}: id must be a non-empty string`);
  }

  if (!isIsoDateString(interaction.timestamp)) {
    errors.push(`${path}: timestamp must be an ISO timestamp string`);
  }

  if (interaction.durationMs !== null && interaction.durationMs !== undefined
    && (typeof interaction.durationMs !== 'number' || interaction.durationMs < 0 || !Number.isFinite(interaction.durationMs))) {
    errors.push(`${path}: durationMs must be null or a non-negative finite number`);
  }

  if (interaction.interactionId !== null && interaction.interactionId !== undefined && !isNonEmptyString(interaction.interactionId)) {
    errors.push(`${path}: interactionId must be null or a non-empty string`);
  }

  validateRequestLike(interaction.request, errors, `${path}.request`);

  if (!isPlainObject(interaction.response)) {
    errors.push(`${path}.response must be an object`);
    return;
  }

  validateRecordedErrorEnvelope(interaction.response, errors, `${path}.response`);
}

/**
 * Validate a cassette structure
 */
function validateCassette(cassette) {
  const errors = [];

  if (!cassette || typeof cassette !== 'object') {
    errors.push('Cassette must be an object');
    return { valid: false, errors };
  }

  if (!SUPPORTED_CASSETTE_VERSIONS.has(cassette.version)) {
    errors.push(`Unsupported cassette version: ${cassette.version}. Expected one of: ${Array.from(SUPPORTED_CASSETTE_VERSIONS).join(', ')}`);
  }

  if (!isPlainObject(cassette.meta)) {
    errors.push('Cassette missing meta object');
  } else {
    if (!isNonEmptyString(cassette.meta.name)) {
      errors.push('Cassette meta.name must be a non-empty string');
    }

    if (cassette.meta.created !== undefined && !isIsoDateString(cassette.meta.created)) {
      errors.push('Cassette meta.created must be an ISO timestamp string when present');
    }

    if (cassette.meta.updated !== undefined && !isIsoDateString(cassette.meta.updated)) {
      errors.push('Cassette meta.updated must be an ISO timestamp string when present');
    }

    if (cassette.meta.tags !== undefined && !Array.isArray(cassette.meta.tags)) {
      errors.push('Cassette meta.tags must be an array when present');
    }

    if (cassette.meta.metadata !== undefined && !isPlainObject(cassette.meta.metadata)) {
      errors.push('Cassette meta.metadata must be an object when present');
    }
  }

  if (!Array.isArray(cassette.interactions)) {
    errors.push('Cassette interactions must be an array');
  } else {
    cassette.interactions.forEach((interaction, idx) => {
      validateInteraction(interaction, idx, errors);
    });
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Create a new empty cassette
 */
function createCassette(name, options = {}) {
  return {
    version: options.version || CASSETTE_VERSION,
    meta: createCassetteMeta(name, options),
    interactions: []
  };
}

/**
 * Add an entry to a cassette
 */
function addInteraction(cassette, request, response, options = {}) {
  const entry = createCassetteEntry(request, response, options);
  cassette.interactions.push(entry);
  cassette.meta.updated = new Date().toISOString();
  return entry;
}

/**
 * Find an interaction by ID
 */
function findInteraction(cassette, id) {
  return cassette.interactions.find(i => i.id === id);
}

/**
 * Find interactions matching a request hash
 */
function findByHash(cassette, hash) {
  return cassette.interactions.filter(i => i.interactionId === hash);
}

/**
 * Merge two cassettes (append interactions from source to target)
 */
function mergeCassettes(target, source) {
  target.interactions.push(...source.interactions);
  target.meta.updated = new Date().toISOString();
  target.meta.merged = true;
  return target;
}

module.exports = {
  CASSETTE_VERSION,
  SUPPORTED_CASSETTE_VERSIONS,
  RECORDED_FAILURE_VERSION,
  createCassette,
  createCassetteMeta,
  createCassetteEntry,
  validateCassette,
  addInteraction,
  findInteraction,
  findByHash,
  mergeCassettes,
  generateEntryId
};
