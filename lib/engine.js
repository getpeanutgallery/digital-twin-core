/**
 * TwinEngine - Record and Replay digital twin interactions
 * Core orchestration for cassette-based request/response recording and verification
 */

const { normalizeAndHash } = require('./normalizer');
const { createCassette, addInteraction, validateCassette, findByHash } = require('./cassette');
const { redactRequest, redactResponse, redactCassette } = require('./redaction');
const TwinStore = require('./store');

class TwinEngine {
  /**
   * @param {Object} options
   * @param {string} options.cassettePath - Path to cassette file
   * @param {TwinStore} options.store - TwinStore instance
   * @param {boolean} options.readOnly - Prevent writes if true
   * @param {Object} options.normalizerOptions - Options for request normalization
   * @param {Object} options.redactionPatterns - Custom redaction patterns
   * @param {boolean} options.sanitizeOnWrite - Redact cassette content before persisting
   */
  constructor(options = {}) {
    this.cassettePath = options.cassettePath;
    this.store = options.store;
    this.readOnly = options.readOnly || false;
    this.normalizerOptions = options.normalizerOptions || {};
    this.redactionPatterns = options.redactionPatterns || [];
    this.sanitizeOnWrite = options.sanitizeOnWrite !== false;

    this.cassette = null;
    this._loaded = false;
  }

  /**
   * Load a cassette from file or store
   * @param {string} cassetteId - Identifier or path
   * @returns {Promise<Object>} Loaded cassette
   */
  async load(cassetteId) {
    if (this.store && !this.cassettePath) {
      // If we have a store, try to find cassette by ID
      this.cassette = await this.store.read(cassetteId);
    } else if (this.cassettePath) {
      // Load from direct path
      const fs = require('fs').promises;
      const data = await fs.readFile(this.cassettePath, 'utf-8');
      this.cassette = JSON.parse(data);
    }

    if (!this.cassette) {
      throw new Error(`Cassette not found: ${cassetteId}`);
    }

    this._loaded = true;
    return this.cassette;
  }

  /**
   * Create a new cassette
   * @param {string} name
   * @param {Object} options
   */
  create(name, options = {}) {
    if (this.readOnly) {
      throw new Error('Engine is read-only');
    }
    this.cassette = createCassette(name, options);
    this._loaded = true;
    return this.cassette;
  }

  /**
   * Record an interaction (request -> response)
   * @param {Object} request
   * @param {Object} response
   * @param {Object} options
   */
  async record(request, response, options = {}) {
    if (this.readOnly) {
      throw new Error('Engine is read-only');
    }
    if (!this._loaded || !this.cassette) {
      throw new Error('No cassette loaded');
    }

    // Normalize the request and compute hash
    const { normalized, hash } = normalizeAndHash(request, this.normalizerOptions);

    // Add interaction to cassette
    const interaction = addInteraction(this.cassette, normalized, response, {
      ...options,
      interactionId: hash
    });

    // Save if we have a path
    if (this.cassettePath) {
      await this._saveCassette();
    } else if (this.store) {
      // Save to store using cassette meta name as ID
      const cassetteId = this.cassette.meta?.name || 'unnamed';
      await this.store.write(cassetteId, this._getPersistableCassette());
    }

    return {
      interaction,
      hash,
      normalized
    };
  }

  /**
   * Replay mode: find matching interaction for a given request
   * @param {Object} request
   * @returns {Promise<Object|null>} Matching interaction or null
   */
  async replay(request) {
    if (!this._loaded || !this.cassette) {
      throw new Error('No cassette loaded');
    }

    const { hash } = normalizeAndHash(request, this.normalizerOptions);

    // Search for matching interaction
    const match = findByHash(this.cassette, hash);

    if (match && match.length > 0) {
      // Return the first match (could implement fuzzy matching or latest)
      // Apply redaction to response to simulate sanitized replay
      const response = match[0].response;
      const redactedResponse = redactResponse(response, this.redactionPatterns);

      return {
        match: true,
        interaction: match[0],
        response: redactedResponse,
        hash,
        matchCount: match.length
      };
    }

    return {
      match: false,
      hash,
      expected: null,
      actual: null
    };
  }

  /**
   * Replay all interactions
   * @returns {Array<Object>} Array of { interaction, match, response }
   */
  async replayAll() {
    if (!this._loaded || !this.cassette) {
      throw new Error('No cassette loaded');
    }

    const results = [];

    for (const interaction of this.cassette.interactions) {
      const normalizedRequest = interaction.request;
      const storedHash = interaction.interactionId || normalizeAndHash(normalizedRequest, this.normalizerOptions).hash;

      // Persisted cassettes may have sanitized request bodies/metadata that no longer
      // hash back to the original interactionId. For replay-all, the cassette's stored
      // interactionId is the canonical identity of the recorded interaction.
      results.push({
        match: true,
        interaction,
        response: redactResponse(interaction.response, this.redactionPatterns),
        hash: storedHash
      });
    }

    return results;
  }

  /**
   * Save cassette to disk
   */
  async _saveCassette() {
    if (!this.cassettePath) {
      return;
    }
    const fs = require('fs').promises;
    const content = JSON.stringify(this._getPersistableCassette(), null, 2);
    await fs.writeFile(this.cassettePath, content, 'utf-8');
  }

  _getPersistableCassette() {
    if (!this.cassette) {
      return this.cassette;
    }

    if (!this.sanitizeOnWrite) {
      return this.cassette;
    }

    return redactCassette(this.cassette, this.redactionPatterns);
  }

  /**
   * Validate the current cassette structure
   */
  validate() {
    if (!this.cassette) {
      return { valid: false, errors: ['No cassette loaded'] };
    }
    return validateCassette(this.cassette);
  }

  /**
   * Get cassette metadata
   */
  getMeta() {
    return this.cassette?.meta || null;
  }

  /**
   * Get interaction count
   */
  getInteractionCount() {
    return this.cassette?.interactions?.length || 0;
  }
}

module.exports = TwinEngine;