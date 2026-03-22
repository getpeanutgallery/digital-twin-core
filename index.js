/**
 * digital-twin-core
 * Core library for digital twin recording and replay
 */

const normalizer = require('./lib/normalizer');
const cassetteLib = require('./lib/cassette');
const redactionLib = require('./lib/redaction');
const TwinStore = require('./lib/store');
const TwinEngine = require('./lib/engine');

module.exports = {
  // Normalizer and Hashing
  normalizeRequest: normalizer.normalizeRequest,
  stableHash: normalizer.stableHash,
  normalizeAndHash: normalizer.normalizeAndHash,

  // Cassette Schema v1
  cassette: {
    create: cassetteLib.createCassette,
    validate: cassetteLib.validateCassette,
    addInteraction: cassetteLib.addInteraction,
    findInteraction: cassetteLib.findInteraction,
    findByHash: cassetteLib.findByHash,
    merge: cassetteLib.mergeCassettes,
    CASSETTE_VERSION: cassetteLib.CASSETTE_VERSION,
    SUPPORTED_CASSETTE_VERSIONS: cassetteLib.SUPPORTED_CASSETTE_VERSIONS,
    RECORDED_FAILURE_VERSION: cassetteLib.RECORDED_FAILURE_VERSION
  },

  // Redaction Utils
  redaction: {
    redactRequest: redactionLib.redactRequest,
    redactResponse: redactionLib.redactResponse,
    redactBody: redactionLib.redactBody,
    redactHeaders: redactionLib.redactHeaders,
    redactCassette: redactionLib.redactCassette,
    sanitizeSecretString: redactionLib.sanitizeSecretString,
    sanitizeValue: redactionLib.sanitizeValue,
    DEFAULT_PATTERNS: redactionLib.DEFAULT_REDACTION_PATTERNS,
    createPattern: redactionLib.createRedactionPattern
  },

  // TwinStore (Filesystem)
  TwinStore,

  // TwinEngine (Record/Replay)
  TwinEngine
};