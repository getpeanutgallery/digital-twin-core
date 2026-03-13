#!/usr/bin/env node
/**
 * Digital Twin Core CLI
 * Commands: validate <path>, replay
 */

const { TwinEngine } = require('../index');
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');

const argv = yargs(hideBin(process.argv))
  .command('validate <path>', 'Validate a cassette file', (yargs) => {
    return yargs.positional('path', {
      describe: 'Path to cassette JSON file',
      type: 'string'
    });
  }, async (argv) => {
    try {
      const fs = require('fs').promises;
      const data = await fs.readFile(argv.path, 'utf-8');
      const cassette = JSON.parse(data);
      const { validateCassette } = require('../lib/cassette');
      const result = validateCassette(cassette);

      if (result.valid) {
        console.log('✅ Cassette is valid');
        console.log(`  Version: ${cassette.version}`);
        console.log(`  Name: ${cassette.meta?.name || '(unnamed)'}`);
        console.log(`  Interactions: ${cassette.interactions?.length || 0}`);
        process.exit(0);
      } else {
        console.log('❌ Cassette is invalid');
        result.errors.forEach(err => console.log(`  - ${err}`));
        process.exit(1);
      }
    } catch (err) {
      console.error('Error:', err.message);
      process.exit(1);
    }
  })
  .command('replay', 'Replay a cassette against live requests (reads DTWIN_* env vars)', (yargs) => {
    return yargs
      .option('env', {
        describe: 'Environment prefix for variables',
        type: 'string',
        default: 'DTWIN'
      });
  }, async (argv) => {
    try {
      const prefix = argv.env;
      const cassettePath = process.env[`${prefix}_CASSETTE`];
      const requestMethod = process.env[`${prefix}_REQUEST_METHOD`];
      const requestUrl = process.env[`${prefix}_REQUEST_URL`];
      const requestBody = process.env[`${prefix}_REQUEST_BODY`];

      if (!cassettePath || !requestUrl) {
        console.error('❌ Missing required environment variables:');
        console.error(`  ${prefix}_CASSETTE and ${prefix}_REQUEST_URL are required`);
        process.exit(1);
      }

      // Create engine
      const engine = new TwinEngine({
        cassettePath,
        normalizerOptions: {
          includeHeaders: process.env[`${prefix}_INCLUDE_HEADERS`] !== 'false',
          includeBody: process.env[`${prefix}_INCLUDE_BODY`] !== 'false'
        }
      });

      // Load cassette
      await engine.load(cassettePath);

      // Build request
      const request = {
        method: requestMethod || 'GET',
        url: requestUrl,
        body: requestBody ? JSON.parse(requestBody) : undefined,
        headers: parseEnvHeaders(prefix)
      };

      // Replay
      const result = await engine.replay(request);

      const responseStatus = result.response?.status
        ?? result.response?.error?.status
        ?? result.response?.body?.status
        ?? null;

      console.log(JSON.stringify({
        hash: result.hash,
        match: result.match,
        matchCount: result.matchCount || 1,
        interactionId: result.interaction?.id || null,
        responseStatus
      }, null, 2));

      process.exit(result.match ? 0 : 1);
    } catch (err) {
      console.error('❌ Error:', err.message);
      process.exit(1);
    }
  })
  .help()
  .alias('h', 'help')
  .strict()
  .argv;

/**
 * Parse environment variables with prefix into headers object
 */
function parseEnvHeaders(prefix) {
  const headers = {};
  const headerPrefix = `${prefix}_HEADER_`;

  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith(headerPrefix)) {
      const headerName = key.substring(headerPrefix.length).toLowerCase();
      headers[headerName] = value;
    }
  }

  return headers;
}