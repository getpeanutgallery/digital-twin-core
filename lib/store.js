/**
 * TwinStore - Filesystem-based storage for digital twin cassettes
 */

const fs = require('fs');
const path = require('path');
const fsp = fs.promises;

const { redactCassette } = require('./redaction');

const DEFAULT_STORE_DIR = './.digital-twins';

/**
 * TwinStore - manages cassette storage on the filesystem
 */
class TwinStore {
  /**
   * @param {Object} options
   * @param {string} options.storeDir - Directory for storing cassettes
   * @param {boolean} options.createIfMissing - Create store dir if missing
   * @param {boolean} options.sanitizeOnWrite - Redact cassette content before persisting
   */
  constructor(options = {}) {
    this.storeDir = options.storeDir || DEFAULT_STORE_DIR;
    this.createIfMissing = options.createIfMissing !== false;
    this.sanitizeOnWrite = options.sanitizeOnWrite !== false;

    if (this.createIfMissing) {
      this._ensureStoreDir();
    }
  }

  /**
   * Ensure the store directory exists
   */
  async _ensureStoreDir() {
    try {
      await fsp.mkdir(this.storeDir, { recursive: true });
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }

  /**
   * Get the path for a cassette file
   * @param {string} cassetteId
   * @param {string} extension
   * @returns {string}
   */
  getPath(cassetteId, extension = '.json') {
    return path.join(this.storeDir, `${cassetteId}${extension}`);
  }

  /**
   * List all cassette IDs (filenames without extension)
   * @returns {Array<string>}
   */
  async list() {
    try {
      const files = await fsp.readdir(this.storeDir);
      return files
        .filter(f => f.endsWith('.json') || f.endsWith('.cassette'))
        .map(f => path.parse(f).name);
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  /**
   * Check if a cassette exists
   * @param {string} cassetteId
   * @returns {boolean}
   */
  async exists(cassetteId) {
    const p = this.getPath(cassetteId);
    try {
      await fsp.access(p);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Read a cassette from disk
   * @param {string} cassetteId
   * @returns {Object} Cassette object
   */
  async read(cassetteId) {
    const p = this.getPath(cassetteId);
    const data = await fsp.readFile(p, 'utf-8');
    return JSON.parse(data);
  }

  /**
   * Write a cassette to disk
   * @param {string} cassetteId
   * @param {Object} cassette - Cassette object
   * @param {boolean} pretty - Pretty print JSON
   */
  async write(cassetteId, cassette, pretty = true) {
    const p = this.getPath(cassetteId);
    const cassetteToPersist = this.sanitizeOnWrite ? redactCassette(cassette) : cassette;
    const content = pretty ? JSON.stringify(cassetteToPersist, null, 2) : JSON.stringify(cassetteToPersist);
    await fsp.writeFile(p, content, 'utf-8');
  }

  /**
   * Append a single interaction to an existing cassette
   * @param {string} cassetteId
   * @param {Object} interaction - The interaction to add
   */
  async appendInteraction(cassetteId, interaction) {
    const cassette = await this.read(cassetteId);
    cassette.interactions.push(interaction);
    cassette.meta.updated = new Date().toISOString();
    await this.write(cassetteId, cassette);
  }

  /**
   * Delete a cassette
   * @param {string} cassetteId
   */
  async delete(cassetteId) {
    const p = this.getPath(cassetteId);
    await fsp.unlink(p);
  }

  /**
   * Get stats about the store
   * @returns {Object}
   */
  async stats() {
    const ids = await this.list();
    let totalInteractions = 0;
    const sizes = [];

    for (const id of ids) {
      try {
        const cassette = await this.read(id);
        totalInteractions += cassette.interactions?.length || 0;
        const p = this.getPath(id);
        const stat = await fsp.stat(p);
        sizes.push(stat.size);
      } catch {
        // ignore errors for individual cassettes
      }
    }

    const totalSize = sizes.reduce((a, b) => a + b, 0);
    const avgSize = sizes.length ? totalSize / sizes.length : 0;

    return {
      cassetteCount: ids.length,
      totalInteractions,
      totalSize,
      averageSize: Math.round(avgSize)
    };
  }

  /**
   * Clear all cassettes (dangerous!)
   */
  async clear() {
    const files = await fsp.readdir(this.storeDir);
    for (const f of files) {
      if (f.endsWith('.json') || f.endsWith('.cassette')) {
        await fsp.unlink(path.join(this.storeDir, f));
      }
    }
  }
}

module.exports = TwinStore;