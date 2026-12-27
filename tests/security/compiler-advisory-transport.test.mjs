import test from 'node:test';
import assert from 'node:assert/strict';
import {COMPILER_ADVISORY_ID, COMPILER_ADVISORY_URL, fetchCompilerAdvisory, takeCompilerAdvisoryToken} from '../../scripts/fetch-compiler-advisory.mjs';
const secret = 'synthetic-actions-token-not-a-credential';
const advisory = {ghsa_id: COMPILER_ADVISORY_ID, summary: 'Reviewed public compiler advisory'};
const response = (value = advisory, options = {}) => new Response(JSON.stringify(value), {status: 200, ...options});
function capture() { const records = []; return {records, writeDiagnostics: async value => records.push(value)}; }
function noSecret(value) { assert(!JSON.stringify(value).includes(secret), 'Credentials must never appear in diagnostics or errors'); }

test('the step token is removed before npm/compiler child environments are inherited', () => {
  const env = {GITHUB_TOKEN: secret, KEEP: 'unchanged'};
  assert.equal(takeCompilerAdvisoryToken(env), secret);
  assert.deepEqual(env, {KEEP: 'unchanged'});
  assert.equal(takeCompilerAdvisoryToken(env), undefined);
});

test('unauthenticated transport uses the one fixed URL and refuses redirects', async () => {
  const log = capture(); let calls = 0;
  assert.deepEqual(await fetchCompilerAdvisory({...log, fetchImpl: async (url, options) => {
    calls++; assert.equal(url, COMPILER_ADVISORY_URL); assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, undefined); assert(options.signal instanceof AbortSignal);
    assert.equal(options.headers.Accept, 'application/vnd.github+json'); return response();
  }}), advisory);
  assert.equal(calls, 1); assert.equal(log.records[0].authenticated, false); assert.equal(log.records[0].status, 200);
});

test('read-only Actions authentication is sent only on the fixed advisory request', async () => {
  const log = capture(); const calls = [];
  const actual = await fetchCompilerAdvisory({...log, token: secret, fetchImpl: async (url, options) => {
    calls.push(url); assert.equal(url, 'https://api.github.com/advisories/GHSA-6jpm-p5cq-9q44');
    assert.equal(options.headers.Authorization, 'Bearer ' + secret); assert.equal(options.redirect, 'error');
    return response();
  }});
  assert.deepEqual(actual, advisory); assert.deepEqual(calls, [COMPILER_ADVISORY_URL]);
  assert.equal(log.records[0].authenticated, true); noSecret(log.records);
});

test('an empty token retains unauthenticated behavior', async () => {
  await fetchCompilerAdvisory({token: '', fetchImpl: async (_url, options) => {
    assert(!Object.hasOwn(options.headers, 'Authorization')); return response();
  }});
});

test('invalid token configuration fails before network and does not echo its value', async () => {
  for (const token of [null, {}, secret + '\n', ' ' + secret]) {
    await assert.rejects(fetchCompilerAdvisory({token, fetchImpl: () => assert.fail('No request for invalid token')}), error => {
      noSecret({message: error.message}); return error.message === 'Invalid compiler advisory authentication configuration.';
    });
  }
});

test('HTTP failure records only safe response metadata and never consumes an error body', async () => {
  const log = capture(); let bodyReads = 0;
  const headers = new Headers({'x-github-request-id': 'AB12:CD34', 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000', 'x-ratelimit-resource': 'core', 'retry-after': '30', 'authorization': secret, 'x-unsafe': secret});
  await assert.rejects(fetchCompilerAdvisory({...log, token: secret, fetchImpl: async () => ({status: 403, statusText: secret, ok: false, headers, text: async () => { bodyReads++; return secret; }})}), error => {
    assert.match(error.message, /HTTP 403/); noSecret({message: error.message, records: log.records}); return true;
  });
  assert.equal(bodyReads, 0);
  assert.deepEqual(log.records[0].headers, {'x-github-request-id': 'AB12:CD34', 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000', 'x-ratelimit-resource': 'core', 'retry-after': '30'});
  assert(!Object.hasOwn(log.records[0], 'statusText'));
});

test('token echoes and malformed diagnostic headers are omitted', async () => {
  const log = capture();
  await fetchCompilerAdvisory({...log, token: secret, fetchImpl: async () => response(advisory, {headers: {'x-github-request-id': secret, 'x-ratelimit-limit': secret, 'x-ratelimit-remaining': '-1', 'x-ratelimit-resource': secret, 'retry-after': secret}})});
  assert.deepEqual(log.records[0].headers, {}); noSecret(log.records);
});

test('network/redirect exceptions discard untrusted messages and causes', async () => {
  const log = capture();
  await assert.rejects(fetchCompilerAdvisory({...log, token: secret, fetchImpl: async () => { throw Error('redirect with Bearer ' + secret); }}), error => {
    assert.equal(error.cause, undefined); noSecret({message: error.message, records: log.records}); return /request failed/.test(error.message);
  });
  assert.deepEqual(log.records[0], {url: COMPILER_ADVISORY_URL, authenticated: true, outcome: 'transport-error', status: null, headers: {}});
});

test('an HTTP redirect is not followed and cannot forward authentication elsewhere', async () => {
  let calls = 0;
  await assert.rejects(fetchCompilerAdvisory({token: secret, fetchImpl: async (url, options) => {
    calls++; assert.equal(url, COMPILER_ADVISORY_URL); assert.equal(options.redirect, 'error');
    return new Response(null, {status: 302, headers: {location: 'https://other.invalid/'}});
  }}), /HTTP 302/);
  assert.equal(calls, 1);
});

test('malformed JSON and response-read errors fail closed without body/error excerpts', async () => {
  await assert.rejects(fetchCompilerAdvisory({fetchImpl: async () => new Response('private upstream response')}), error => !error.message.includes('private upstream response') && /not valid JSON/.test(error.message));
  await assert.rejects(fetchCompilerAdvisory({token: secret, fetchImpl: async () => ({status: 200, ok: true, headers: new Headers(), text: async () => { throw Error(secret); }})}), error => { noSecret({message: error.message}); return /could not be read/.test(error.message); });
});

test('sensitive echoes and wrong live identity never become advisory evidence', async () => {
  await assert.rejects(fetchCompilerAdvisory({token: secret, fetchImpl: async () => response({...advisory, summary: secret})}), error => { noSecret({message: error.message}); return /response rejected/.test(error.message); });
  await assert.rejects(fetchCompilerAdvisory({fetchImpl: async () => response({...advisory, ghsa_id: 'GHSA-wrong-id'})}), /identity differs/);
});

test('a prior successful response is never used when the next live request fails', async () => {
  let calls = 0;
  const fetchImpl = async () => ++calls === 1 ? response() : new Response(null, {status: 503});
  assert.deepEqual(await fetchCompilerAdvisory({fetchImpl}), advisory);
  await assert.rejects(fetchCompilerAdvisory({fetchImpl}), /HTTP 503/); assert.equal(calls, 2);
});

test('invalid HTTP status metadata cannot leak untrusted values or admit a response', async () => {
  const log = capture();
  await assert.rejects(fetchCompilerAdvisory({...log, token: secret, fetchImpl: async () => ({status: secret, ok: true, headers: new Headers(), text: () => assert.fail('Invalid status cannot read evidence')})}), error => {
    noSecret({message: error.message, records: log.records}); return /HTTP unknown/.test(error.message);
  });
  assert.equal(log.records[0].status, null);
});
