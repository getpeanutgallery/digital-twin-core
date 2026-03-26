const { test, describe, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { rmSync, mkdirSync, readFileSync } = require('fs');

// Import directly from lib files to avoid index circular dependencies
const normalizer = require('../lib/normalizer');
const cassette = require('../lib/cassette');
const redaction = require('../lib/redaction');
const TwinStore = require('../lib/store');
const TwinEngine = require('../lib/engine');

const {
  normalizeRequest,
  stableHash,
  normalizeAndHash
} = normalizer;

const {
  createCassette,
  validateCassette,
  addInteraction,
  findByHash,
  RECORDED_FAILURE_VERSION
} = cassette;

const {
  redactRequest,
  redactResponse,
  redactBody,
  redactCassette,
  sanitizeSecretString,
  sanitizeValue
} = redaction;

describe('Request Normalization & Hashing', () => {
  test('normalizeRequest removes sensitive headers by default', () => {
    const normalized = normalizeRequest({
      method: 'GET',
      url: 'https://api.example.com/test',
      headers: {
        Authorization: 'Bearer secret123',
        'Content-Type': 'application/json',
        Cookie: 'session=abc'
      }
    });

    assert.strictEqual(normalized.headers.Authorization, undefined);
    assert.strictEqual(normalized.headers.Cookie, undefined);
    assert.strictEqual(normalized.headers['Content-Type'], 'application/json');
  });

  test('stableHash produces deterministic output', () => {
    const request = {
      method: 'POST',
      url: 'https://api.example.com/users',
      body: { name: 'John' }
    };

    const { hash: hash1 } = normalizeAndHash(request);
    const { hash: hash2 } = normalizeAndHash(request);

    assert.strictEqual(hash1, hash2);
    assert.match(hash1, /^[a-f0-9]{64}$/); // SHA-256 hex
  });

  test('normalizeRequest handles method case', () => {
    const normalized = normalizeRequest({ method: 'get', url: '/' });
    assert.strictEqual(normalized.method, 'GET');
  });

  test('normalizeRequest strips default ports', () => {
    const normalized = normalizeRequest({ url: 'https://example.com:443/path' });
    assert.ok(!normalized.url.includes(':443'));
  });

  test('normalizeAndHash returns both normalized and hash', () => {
    const request = { method: 'GET', url: '/' };
    const { normalized, hash } = normalizeAndHash(request);

    assert.ok(normalized);
    assert.ok(hash);
    assert.strictEqual(normalized.url, request.url);
  });
});

describe('Cassette Schema v1.1', () => {
  test('createCassette builds valid structure', () => {
    const c = createCassette('test-cassette', { description: 'Test suite' });

    assert.strictEqual(c.version, '1.1');
    assert.strictEqual(c.meta.version, '1.1');
    assert.strictEqual(c.meta.name, 'test-cassette');
    assert.ok(Array.isArray(c.interactions));
    assert.strictEqual(c.interactions.length, 0);
  });

  test('validateCassette remains backward compatible with v1.0 cassettes', () => {
    const c = createCassette('legacy', { version: '1.0' });
    addInteraction(c, { method: 'GET', url: '/' }, { status: 200 });

    const result = validateCassette(c);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  test('addInteraction appends entry', () => {
    const c = createCassette('test');
    const request = { method: 'GET', url: '/' };
    const response = { status: 200, body: 'ok' };

    addInteraction(c, request, response);

    assert.strictEqual(c.interactions.length, 1);
    assert.strictEqual(c.interactions[0].request.method, 'GET');
    assert.strictEqual(c.interactions[0].response.status, 200);
  });

  test('validateCassette detects invalid cassette', () => {
    const invalid = { version: '1.0' };
    const result = validateCassette(invalid);

    assert.strictEqual(result.valid, false);
    assert.ok(result.errors.length > 0);
  });

  test('validateCassette passes valid cassette', () => {
    const c = createCassette('valid');
    addInteraction(c, { method: 'GET', url: '/' }, { status: 200 });
    const result = validateCassette(c);

    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.errors.length, 0);
  });

  test('findByHash returns matching interactions', () => {
    const c = createCassette('test');
    const request = { method: 'GET', url: '/users' };
    const response = { status: 200 };

    const interaction1 = addInteraction(c, request, response);
    addInteraction(c, request, response);

    // Both should share same hash if normalized identically
    const matches = findByHash(c, interaction1.interactionId);
    assert.ok(matches.length >= 1);
  });

  test('validateCassette accepts recorded failure metadata on digital twin errors', () => {
    const c = createCassette('recorded-error');
    addInteraction(c,
      { method: 'GET', url: 'https://api.example.com/error' },
      {
        __digitalTwinError: true,
        status: 599,
        headers: {},
        body: null,
        error: {
          name: 'UpstreamError',
          message: 'upstream failed',
          code: 'EUPSTREAM',
          status: 429,
          requestId: 'req_123',
          provider: 'openrouter',
          failureCategory: 'rate_limit',
          failureCode: 'http_429',
          retryable: true,
          classification: 'retryable',
          providerRequest: {
            method: 'POST',
            url: 'https://openrouter.ai/api/v1/chat/completions',
            headers: { 'content-type': 'application/json' },
            body: { model: 'openrouter/test-model' }
          },
          providerResponse: {
            status: 429,
            headers: { 'x-request-id': 'req_123' },
            body: { error: { message: 'Rate limited' } }
          },
          recordedFailure: {
            version: RECORDED_FAILURE_VERSION,
            cassetteName: 'recorded-error',
            storeDir: '/tmp/twins',
            cassettePath: '/tmp/twins/recorded-error/recorded-error.json',
            interactionId: 'entry_123',
            requestHash: 'hash_123',
            recordedAt: '2026-03-14T22:00:00.000Z',
            request: {
              method: 'GET',
              url: 'https://api.example.com/error'
            }
          },
          debug: {
            response: {
              status: 429
            }
          }
        }
      }
    );

    const result = validateCassette(c);
    assert.strictEqual(result.valid, true);
    assert.deepStrictEqual(result.errors, []);
  });

  test('validateCassette rejects malformed recorded failure metadata', () => {
    const c = createCassette('bad-recorded-error');
    addInteraction(c,
      { method: 'GET', url: 'https://api.example.com/error' },
      {
        __digitalTwinError: true,
        error: {
          name: 'BrokenError',
          message: 'broken envelope',
          recordedFailure: {
            version: 'wrong-version',
            cassetteName: '',
            storeDir: '/tmp/twins',
            cassettePath: '/tmp/twins/bad.json',
            interactionId: '',
            requestHash: '',
            recordedAt: 'not-a-date',
            request: {
              method: '',
              url: ''
            }
          }
        }
      }
    );

    const result = validateCassette(c);
    assert.strictEqual(result.valid, false);
    assert.ok(result.errors.some((error) => error.includes('recordedFailure.version')));
    assert.ok(result.errors.some((error) => error.includes('recordedFailure.recordedAt')));
    assert.ok(result.errors.some((error) => error.includes('recordedFailure.request.method')));
  });
});

describe('Redaction Utilities', () => {
  test('redactRequest removes Authorization header', () => {
    const redacted = redactRequest({
      method: 'GET',
      url: '/',
      headers: { Authorization: 'Bearer secret' }
    });

    assert.strictEqual(redacted.headers.Authorization, 'Bearer REDACTED');
  });

  test('redactResponse removes Set-Cookie', () => {
    const redacted = redactResponse({
      status: 200,
      headers: { 'Set-Cookie': 'session=abc; Path=/' }
    });

    assert.strictEqual(redacted.headers['Set-Cookie'], 'REDACTED');
  });

  test('redactBody handles JSON objects', () => {
    const body = { password: 'secret123', token: 'abc' };
    const redacted = redactResponse({ status: 200, body });

    assert.strictEqual(redacted.body.password, 'REDACTED');
    assert.strictEqual(redacted.body.token, 'REDACTED');
  });

  test('redactBody masks SSNs', () => {
    const body = 'SSN: 123-45-6789';
    const redacted = redactBody(body);

    assert.ok(!redacted.includes('123-45-6789'));
    assert.ok(redacted.includes('XXX-XX-XXXX'));
  });

  test('sanitizeSecretString redacts provider key shapes and query params', () => {
    const openRouterKey = ['sk', 'or', 'live', 'secret', 'token'].join('-');
    const googleKey = `AIza${'SyA-very-real-looking-example-secret'}`;
    const dataUrl = 'data:audio/mp3;base64,QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=';
    const sanitized = sanitizeSecretString(
      `Bearer ${openRouterKey} ${googleKey} https://example.test/v1?api_key=${openRouterKey} ${dataUrl}`
    );

    assert.ok(!sanitized.includes(openRouterKey));
    assert.ok(!sanitized.includes(googleKey));
    assert.ok(sanitized.includes('Bearer [REDACTED]'));
    assert.ok(sanitized.includes('api_key=[REDACTED]'));
    assert.ok(sanitized.includes('data:audio/mp3;base64,[REDACTED]'));
  });

  test('sanitizeValue redacts nested debug and metadata secrets', () => {
    const openRouterKey = ['sk', 'or', 'live', 'secret', 'token'].join('-');
    const sanitized = sanitizeValue({
      meta: {
        token: openRouterKey,
        debugUrl: `https://example.test/v1?token=${openRouterKey}`
      },
      error: {
        debug: {
          response: {
            headers: {
              authorization: `Bearer ${openRouterKey}`
            }
          }
        }
      }
    });

    assert.strictEqual(sanitized.meta.token, '[REDACTED]');
    assert.ok(!sanitized.meta.debugUrl.includes(openRouterKey));
    assert.strictEqual(sanitized.error.debug.response.headers.authorization, '[REDACTED]');
  });

  test('sanitizeValue redacts large nested base64 blobs from provider payloads', () => {
    const base64Blob = Buffer.alloc(4096, 7).toString('base64');
    const sanitized = sanitizeValue({
      providerRequest: {
        body: {
          messages: [
            {
              content: [
                { type: 'text', text: 'hello' },
                { type: 'input_audio', input_audio: { data: base64Blob } }
              ]
            }
          ]
        }
      }
    });

    assert.match(
      sanitized.providerRequest.body.messages[0].content[1].input_audio.data,
      /^\[REDACTED_BASE64_BLOB:\d+_CHARS\]$/
    );
  });

  test('redactCassette processes all interactions', () => {
    const c = createCassette('test', {
      metadata: {
        apiKey: 'top-secret',
        debugUrl: 'https://example.test?api_key=top-secret'
      }
    });
    addInteraction(c,
      {
        method: 'POST',
        url: '/login',
        body: { password: 'secret' },
        headers: { Authorization: 'Bearer top-secret' }
      },
      {
        status: 200,
        body: { token: 'abc123' },
        error: { debug: { response: { body: '{"token":"abc123"}' } } }
      }
    );

    const redacted = redactCassette(c);
    assert.strictEqual(redacted.meta.redacted, true);
    assert.strictEqual(redacted.meta.redactionVersion, 2);
    assert.strictEqual(redacted.meta.metadata.apiKey, '[REDACTED]');
    assert.ok(redacted.meta.metadata.debugUrl.includes('api_key=[REDACTED]'));
    assert.strictEqual(redacted.interactions[0].request.body.password, 'REDACTED');
    assert.strictEqual(redacted.interactions[0].request.headers.Authorization, 'Bearer REDACTED');
    assert.strictEqual(redacted.interactions[0].response.body.token, 'REDACTED');
  });
});

describe('TwinStore', () => {
  const testDir = path.join(__dirname, 'test-store-' + Date.now());
  let store;

  // Setup directory
  mkdirSync(testDir, { recursive: true });

  store = new TwinStore({
    storeDir: testDir,
    createIfMissing: false // already created
  });

  test('list returns empty array on empty store', async () => {
    const ids = await store.list();
    assert.ok(Array.isArray(ids));
    assert.strictEqual(ids.length, 0);
  });

  test('write and read cassette', async () => {
    const c = createCassette('my-cassette');
    addInteraction(c, { method: 'GET', url: '/' }, { status: 200 });

    await store.write('my-cassette', c);
    const loaded = await store.read('my-cassette');

    assert.strictEqual(loaded.meta.name, 'my-cassette');
    assert.strictEqual(loaded.interactions.length, 1);
  });

  test('write sanitizes cassette metadata and payloads by default', async () => {
    const c = createCassette('safe-cassette', {
      metadata: {
        token: 'top-secret'
      }
    });
    addInteraction(c,
      {
        method: 'POST',
        url: '/login',
        headers: { Authorization: 'Bearer top-secret' },
        body: { password: 'secret' }
      },
      {
        status: 200,
        body: { token: 'abc123' }
      }
    );

    await store.write('safe-cassette', c);
    const loaded = await store.read('safe-cassette');

    assert.strictEqual(loaded.meta.metadata.token, '[REDACTED]');
    assert.strictEqual(loaded.interactions[0].request.headers.Authorization, 'Bearer REDACTED');
    assert.strictEqual(loaded.interactions[0].request.body.password, 'REDACTED');
    assert.strictEqual(loaded.interactions[0].response.body.token, 'REDACTED');
  });

  test('exists returns correct boolean', async () => {
    const exists = await store.exists('my-cassette');
    assert.strictEqual(exists, true);
  });

  test('delete removes cassette', async () => {
    await store.delete('my-cassette');
    const exists = await store.exists('my-cassette');
    assert.strictEqual(exists, false);
  });

  test('stats returns counts and sizes', async () => {
    const stats = await store.stats();

    assert.ok(typeof stats.cassetteCount === 'number');
    assert.ok(typeof stats.totalInteractions === 'number');
    assert.ok(typeof stats.totalSize === 'number');
  });

  // Cleanup
  after(() => {
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch (e) {
      // ignore cleanup errors
    }
  });
});

describe('TwinEngine', () => {
  test('create initializes cassette', async () => {
    const engine = new TwinEngine({ readOnly: false });
    await engine.create('test-engine');
    assert.ok(engine.cassette);
    assert.strictEqual(engine.cassette.meta.name, 'test-engine');
  });

  test('record adds interaction', async () => {
    const engine = new TwinEngine({ readOnly: false });
    await engine.create('record-test');
    await engine.record(
      { method: 'GET', url: '/' },
      { status: 200 }
    );
    assert.strictEqual(engine.getInteractionCount(), 1);
  });

  test('record persists sanitized cassette payloads by default', async () => {
    const cassettePath = path.join(__dirname, `engine-safe-${Date.now()}.json`);
    const engine = new TwinEngine({ cassettePath, readOnly: false });
    await engine.create('record-safe-test', {
      metadata: {
        token: 'top-secret'
      }
    });
    await engine.record(
      {
        method: 'POST',
        url: '/login',
        headers: { Authorization: 'Bearer top-secret' },
        body: { password: 'secret' }
      },
      {
        status: 200,
        headers: { 'Set-Cookie': 'session=abc; Path=/' },
        body: { token: 'abc123' }
      }
    );

    const saved = JSON.parse(readFileSync(cassettePath, 'utf8'));
    assert.strictEqual(saved.meta.metadata.token, '[REDACTED]');
    assert.ok(String(saved.interactions[0].request.body).includes('REDACTED'));
    assert.strictEqual(saved.interactions[0].response.headers['Set-Cookie'], 'REDACTED');
    assert.strictEqual(saved.interactions[0].response.body.token, 'REDACTED');

    rmSync(cassettePath, { force: true });
  });

  test('replay returns match for recorded request', async () => {
    const engine = new TwinEngine({ readOnly: false });
    await engine.create('replay-test');
    await engine.record(
      { method: 'GET', url: '/test' },
      { status: 200, body: 'ok' }
    );

    const result = await engine.replay({ method: 'GET', url: '/test' });
    assert.strictEqual(result.match, true);
    assert.strictEqual(result.response.status, 200);
  });

  test('replay returns no match for different request', async () => {
    const engine = new TwinEngine({ readOnly: false });
    await engine.create('replay-miss');
    await engine.record(
      { method: 'GET', url: '/a' },
      { status: 200 }
    );

    const result = await engine.replay({ method: 'GET', url: '/b' });
    assert.strictEqual(result.match, false);
  });

  test('validate works with engine cassette', async () => {
    const engine = new TwinEngine({ readOnly: false });
    await engine.create('validate-test');
    addInteraction(engine.cassette,
      { method: 'GET', url: '/' },
      { status: 200 }
    );

    const result = engine.validate();
    assert.strictEqual(result.valid, true);
  });

  test('replayAll returns array of results', async () => {
    const engine = new TwinEngine({ readOnly: false });
    await engine.create('replay-all-test');
    await engine.record({ method: 'GET', url: '/1' }, { status: 200 });
    await engine.record({ method: 'GET', url: '/2' }, { status: 200 });

    const results = await engine.replayAll();
    assert.strictEqual(results.length, 2);
    // All should match because we're replaying the same cassette
    results.forEach(r => assert.strictEqual(r.match, true));
  });

  test('replayAll stays true after persisted request bodies are sanitized on write', async () => {
    const cassettePath = path.join(__dirname, `replay-all-sanitized-${Date.now()}.json`);
    const request = {
      method: 'POST',
      url: 'https://example.com/upload',
      headers: {
        Authorization: 'Bearer sk-or-secret-key-1234567890',
        'Content-Type': 'application/json'
      },
      body: {
        audio: 'data:audio/mp3;base64,QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=',
        prompt: 'hello'
      }
    };

    try {
      const writer = new TwinEngine({ cassettePath, readOnly: false });
      writer.create('replay-all-sanitized');
      await writer.record(request, { status: 200, body: { ok: true } });

      const persisted = JSON.parse(readFileSync(cassettePath, 'utf8'));
      assert.strictEqual(
        persisted.interactions[0].request.body,
        '{"audio":"data:audio/mp3;base64,[REDACTED]","prompt":"hello"}'
      );

      const reader = new TwinEngine({ cassettePath, readOnly: false });
      await reader.load(cassettePath);

      const replay = await reader.replay(request);
      assert.strictEqual(replay.match, true);

      const results = await reader.replayAll();
      assert.strictEqual(results.length, 1);
      assert.strictEqual(results[0].match, true);
      assert.strictEqual(results[0].hash, persisted.interactions[0].interactionId);
    } finally {
      rmSync(cassettePath, { force: true });
    }
  });
});