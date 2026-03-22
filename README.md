# digital-twin-core

Core library for recording, storing, and replaying HTTP interactions using the "digital twin" pattern. Create cassettes of request/response pairs and verify application behavior deterministically.

## Installation

```bash
npm install digital-twin-core
```

## Features

- **Request Normalization** - Canonicalize requests for stable hashing
- **Stable Hashing** - Deterministic SHA-256 hashes of normalized requests
- **Cassette Schema v1.1** - Structured storage of recorded interactions, including validation for recorded transport/provider failure metadata
- **Redaction Utilities** - Securely remove sensitive data (secrets, PII)
- **TwinStore** - Filesystem-based cassette storage
- **TwinEngine** - Record/replay orchestration

## Quick Start

```javascript
const { TwinEngine, TwinStore } = require('digital-twin-core');

// Create a store and engine
const store = new TwinStore({ storeDir: './cassettes' });
const engine = new TwinEngine({ store });

// Create a new cassette
await engine.create('my-api-tests');

// Record interactions
await engine.record(
  { method: 'GET', url: 'https://api.example.com/users' },
  { status: 200, body: { users: [] } }
);

// Replay and verify
const result = await engine.replay({
  method: 'GET',
  url: 'https://api.example.com/users'
});

console.log(result.match); // true
```

## CLI Usage

After installing, the `dtwin` command is available:

```bash
# Validate a cassette file
dtwin validate ./cassettes/my-test.json

# Replay mode - checks if request matches cassette
# Set environment variables first:
#   DTWIN_CASSETTE=path/to/cassette.json
#   DTWIN_REQUEST_URL=https://api.example.com/endpoint
#   DTWIN_REQUEST_METHOD=GET (optional, default: GET)
#   DTWIN_REQUEST_BODY='{"key":"value"}' (optional)
#   DTWIN_HEADER_* - Any headers (e.g., DTWIN_HEADER_AUTHORIZATION)
dtwin replay
```

### Replay Environment Variables

| Variable | Description |
|----------|-------------|
| `DTWIN_CASSETTE` | Path to cassette JSON file (required) |
| `DTWIN_REQUEST_URL` | URL to replay (required) |
| `DTWIN_REQUEST_METHOD` | HTTP method (default: GET) |
| `DTWIN_REQUEST_BODY` | JSON string body |
| `DTWIN_HEADER_*` | Any headers (e.g., `DTWIN_HEADER_CONTENT_TYPE`) |
| `DTWIN_INCLUDE_HEADERS` | false to ignore headers (default: true) |
| `DTWIN_INCLUDE_BODY` | false to ignore body (default: true) |

You can change the prefix from `DTWIN` to something else by passing `--env PREFIX`:

```bash
MYAPP_CASSETTE=... MYAPP_REQUEST_URL=... dtwin replay --env MYAPP
```

## API Reference

### Request Normalization

```javascript
const { normalizeRequest, stableHash, normalizeAndHash } = require('digital-twin-core');

// Normalize a request to canonical form
const normalized = normalizeRequest({
  method: 'get',
  url: 'https://api.example.com/users?foo=bar',
  headers: { Authorization: 'Bearer secret' },
  body: { id: 1 }
}, {
  includeHeaders: true,
  headerBlacklist: ['authorization'], // auto-redacted
  ignoreQuery: false
});

// Stable hash
const hash = stableHash(normalized);
// 'sha256$abc123...'

// One-step
const { normalized: n2, hash: h2 } = normalizeAndHash(request, options);
```

### Cassette Schema v1.1

```javascript
const { cassette } = require('digital-twin-core');

// Create cassette
const c = cassette.create('test-suite', {
  description: 'API integration tests',
  tags: ['api', 'v1']
});

// Add interaction
cassette.addInteraction(c, request, response, {
  durationMs: 150,
  interactionId: 'abc123' // optional, auto-generated if omitted
});

// Validate
const { valid, errors } = cassette.validate(c);

// Find by hash
const matches = cassette.findByHash(c, 'sha256$...');
```

Cassette structure:

```json
{
  "version": "1.1",
  "meta": {
    "name": "string",
    "description": "string",
    "created": "ISO date",
    "updated": "ISO date",
    "tags": [],
    "metadata": {}
  },
  "interactions": [
    {
      "id": "string",
      "interactionId": "hash",
      "request": {
        "method": "GET",
        "url": "https://...",
        "protocol": "http:",
        "headers": {},
        "body": "..."
      },
      "response": {
        "status": 200,
        "headers": {},
        "body": "..."
      },
      "timestamp": "ISO",
      "durationMs": 123
    }
  ]
}
```

Validation remains backward-compatible with `1.0` cassettes, but newly created cassettes default to `1.1` so recorded transport/provider failure envelopes can be validated during replay and recovery debugging. When a response is a recorded digital-twin error (`__digitalTwinError: true`), `cassette.validate()` now validates additive metadata such as:

- `error.failureCategory`, `error.failureCode`, `error.retryable`
- `error.providerRequest`, `error.providerResponse`
- `error.recordedFailure` refs with stable cassette/interaction identifiers from `digital-twin-router`

### Redaction

```javascript
const { redactRequest, redactResponse, redactCassette, sanitizeSecretString, DEFAULT_PATTERNS } = require('digital-twin-core');

// Auto-redacts: Authorization / Proxy-Authorization, Cookie, Set-Cookie,
// X-API-Key / X-Goog-Api-Key headers, bearer tokens, common provider key shapes,
// auth query params, and inline data:...;base64 payloads.
const safeRequest = redactRequest(request);
const safeDebugUrl = sanitizeSecretString(debugUrl);

// Redact entire cassette, including nested metadata/debug envelopes.
const safeCassette = redactCassette(cassette);
```

### TwinStore

```javascript
const { TwinStore } = require('digital-twin-core');

const store = new TwinStore({
  storeDir: './cassettes',  // default: ./.digital-twins
  createIfMissing: true,
  sanitizeOnWrite: true     // default; set false only for tightly-controlled local debugging
});

// List all cassettes
const ids = await store.list();

// Read/write (writes are sanitized by default)
await store.write('my-cassette', cassette);
const loaded = await store.read('my-cassette');

// Delete
await store.delete('my-cassette');
```

### TwinEngine

```javascript
const { TwinEngine, TwinStore } = require('digital-twin-core');

const store = new TwinStore({ storeDir: './cassettes' });
const engine = new TwinEngine({
  store,
  readOnly: false,
  sanitizeOnWrite: true,
  normalizerOptions: {
    includeHeaders: true,
    includeBody: true,
    headerBlacklist: ['authorization', 'cookie']
  },
  redactionPatterns: []
});

// Create cassette
await engine.create('api-v1', { description: '...' });

// Record
await engine.record(request, response, { durationMs: 150 });

// Replay single request
const { match, response: replayed, hash } = await engine.replay(request);
```

## Testing

```bash
npm test
```

## License

MIT
