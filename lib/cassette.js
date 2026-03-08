/**
 * Cassette Schema v1
 * Defines the structure for recording and replaying request/response interactions
 */

const CASSETTE_VERSION = '1.0';

/**
 * Create an empty cassette metadata object
 */
function createCassetteMeta(name, options = {}) {
  return {
    version: CASSETTE_VERSION,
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
 *   "version": "1.0",
 *   "meta": { ... },
 *   "interactions": [
 *     { "id": "...", "request": {...}, "response": {...}, "timestamp": "...", ... }
 *   ]
 * }
 */

/**
 * Validate a cassette structure
 */
function validateCassette(cassette) {
  const errors = [];

  if (!cassette || typeof cassette !== 'object') {
    errors.push('Cassette must be an object');
    return { valid: false, errors };
  }

  if (cassette.version !== CASSETTE_VERSION) {
    errors.push(`Unsupported cassette version: ${cassette.version}. Expected: ${CASSETTE_VERSION}`);
  }

  if (!cassette.meta) {
    errors.push('Cassette missing meta object');
  }

  if (!Array.isArray(cassette.interactions)) {
    errors.push('Cassette interactions must be an array');
  } else {
    cassette.interactions.forEach((interaction, idx) => {
      if (!interaction.request) {
        errors.push(`Interaction ${idx}: missing request`);
      }
      if (!interaction.response) {
        errors.push(`Interaction ${idx}: missing response`);
      }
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
    version: CASSETTE_VERSION,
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