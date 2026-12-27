import test from 'node:test';
import assert from 'node:assert/strict';
import { GamClient, API_VERSION } from '../../worker/integrations/gam-client.mjs';
import { sendGmailMessage } from '../../worker/gmail-send.ts';
import { encryptToken, getStoredGmailConnection } from '../../worker/gmail-oauth.ts';
import { getMonitoringEmailPreviewData } from '../../worker/monitoring-email-preview.ts';
import { checkAdsTxt } from '../../worker/ads-txt.ts';
import { runMonitoringNotification } from '../../worker/monitoring-notification-run.ts';
import { readMonitoringNotificationSettings } from '../../worker/monitoring-notification-settings.ts';
import { handleLogin } from '../../worker/auth.ts';
import app from '../../worker/app-ads-txt-managed-file.ts';
import baseApp from '../../worker/app-deploy.ts';
import { loginStore } from '../support/login-store.mjs';

const origin = 'https://fixture.invalid';
const siteId = 'fixture-site';
const liveContent = '# publisher text stays Tessera\nindependent.example, 77, DIRECT\n';
const missingEntry = 'required.example, 123, DIRECT';

function database(t) {
  const fixture = loginStore();
  t.after(() => fixture.close());
  // Execute the production SQL against SQLite, including D1's read/run shapes.
  fixture.DB.prepare = sql => {
    const statement = args => ({
      sql, args,
      bind(...values) { return statement(values); },
      async first() { return fixture.sqlite.prepare(sql).get(...args) ?? null; },
      async all() { return { success: true, results: fixture.sqlite.prepare(sql).all(...args) }; },
      async run() {
        const result = fixture.sqlite.prepare(sql).run(...args);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    });
    return statement([]);
  };
  return fixture;
}

function siteDatabase(t) {
  const fixture = database(t);
  fixture.sqlite.exec(`
    CREATE TABLE publisher_accounts (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE publishers (id TEXT PRIMARY KEY, name TEXT, domain TEXT,
      ads_txt_url TEXT, publisher_account_id TEXT, current_version TEXT);
    CREATE TABLE ads_txt_requirements (id TEXT PRIMARY KEY, publisher_id TEXT,
      source_label TEXT, entry TEXT, required INTEGER, created_at TEXT, updated_at TEXT);
    INSERT INTO publisher_accounts VALUES ('publisher', 'Publisher Tessera');
    INSERT INTO publishers VALUES ('fixture-site', 'Fixture Tessera', 'publisher.example',
      'https://publisher.example/ads.txt', 'publisher', '3.29.0');
  `);
  fixture.sqlite.prepare('INSERT INTO ads_txt_requirements VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('requirement', siteId, 'Seller Tessera', missingEntry, 1, '2026-01-01', '2026-01-01');
  return fixture;
}

async function gmailEnvironment(fixture) {
  const env = {
    DB: fixture.DB,
    GOOGLE_OAUTH_CLIENT_ID: 'synthetic-client-id',
    GOOGLE_OAUTH_CLIENT_SECRET: 'synthetic-client-secret',
    GMAIL_TOKEN_ENCRYPTION_KEY: 'synthetic-stored-token-key',
  };
  await getStoredGmailConnection(env);
  const sealed = await encryptToken(env.GMAIL_TOKEN_ENCRYPTION_KEY, 'synthetic-refresh-token');
  fixture.sqlite.prepare('INSERT INTO gmail_connections VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('primary', 'sender@example.invalid', sealed, 'https://www.googleapis.com/auth/gmail.send',
      'actor@example.invalid', '2026-01-01', '2026-01-01');
  return { env, sealed };
}

function gmailFetch(url, init) {
  if (url === 'https://oauth2.googleapis.com/token') {
    assert.equal(init.method, 'POST');
    assert.equal(init.body.get('refresh_token'), 'synthetic-refresh-token');
    assert.equal(init.body.get('grant_type'), 'refresh_token');
    assert.equal(init.body.get('client_id'), 'synthetic-client-id');
    assert.equal(init.body.get('client_secret'), 'synthetic-client-secret');
    return Response.json({ access_token: 'synthetic-access-token' });
  }
  assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal(init.method, 'POST');
  assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic-access-token');
  return Response.json({ id: 'local-message', threadId: 'local-thread' });
}

function decodedMime(init) {
  const { raw } = JSON.parse(init.body);
  assert.match(raw, /^[A-Za-z0-9_-]+$/);
  return Buffer.from(raw, 'base64url').toString('utf8');
}

function decodedAttachment(mime) {
  const attachment = mime.split('Content-Transfer-Encoding: base64\r\n')[1];
  assert(attachment, 'the attachment must retain its MIME encoding');
  return Buffer.from(attachment.split('\r\n\r\n')[1].split('\r\n--')[0], 'base64').toString('utf8');
}

test('GAM serializes a neutral application name with the existing authenticated SOAP contract', async () => {
  const calls = [];
  const client = new GamClient('123456', 'synthetic-token', async (url, init) => {
    calls.push({ url, init });
    return new Response('<Envelope><Body><getCurrentNetworkResponse><rval><networkCode>123456</networkCode><displayName>Network Tessera</displayName></rval></getCurrentNetworkResponse></Body></Envelope>');
  });
  const result = await client.call('NetworkService', 'getCurrentNetwork');
  assert.deepEqual(result, { networkCode: '123456', displayName: 'Network Tessera' });
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, `https://ads.google.com/apis/ads/publisher/${API_VERSION}/NetworkService`);
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'manual');
  assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic-token');
  assert.equal(new Headers(init.headers).get('content-type'), 'text/xml; charset=utf-8');
  assert.match(init.body, /<networkCode>123456<\/networkCode>/);
  assert.match(init.body, /<applicationName>Ad Operations<\/applicationName>/);
  assert.doesNotMatch(init.body, /Tessera/);
  assert.match(init.body, new RegExp(`<getCurrentNetwork xmlns="https://www.google.com/apis/ads/publisher/${API_VERSION}"></getCurrentNetwork>`));
});

test('Gmail uses a consistent neutral MIME boundary and preserves stored authentication and user content', async t => {
  const fixture = database(t);
  const { env, sealed } = await gmailEnvironment(fixture);
  let mime;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    if (url.includes('/messages/send')) mime = decodedMime(init);
    return gmailFetch(url, init);
  });
  const result = await sendGmailMessage(env, {
    senderName: 'Publisher', to: 'READER@example.invalid', cc: 'copy@example.invalid',
    replyTo: 'reply@example.invalid', subject: 'Publisher Tessera report',
    body: 'Publisher-supplied Tessera content remains unchanged.',
    attachmentName: 'publisher-ads.txt', attachmentContent: liveContent,
  });
  assert.deepEqual(calls, ['https://oauth2.googleapis.com/token', 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send']);
  const boundary = mime.match(/Content-Type: multipart\/mixed; boundary="(adops_[0-9a-f-]{36})"\r\n/)[1];
  assert.equal(mime.split(`--${boundary}`).length - 1, 3);
  assert(mime.endsWith(`--${boundary}--\r\n`));
  assert.match(mime, /From: Publisher <sender@example.invalid>\r\nTo: reader@example.invalid\r\nCc: copy@example.invalid\r\nReply-To: reply@example.invalid/);
  assert.match(mime, /Subject: Publisher Tessera report/);
  assert.match(mime, /Publisher-supplied Tessera content remains unchanged\./);
  assert.equal(decodedAttachment(mime), liveContent);
  assert.equal(result.messageId, 'local-message');
  assert.equal(result.from, 'sender@example.invalid');
  assert.equal(fixture.sqlite.prepare('SELECT refresh_token_encrypted FROM gmail_connections').get().refresh_token_encrypted, sealed);
});

test('monitoring preview sends the neutral User-Agent on each validated redirect without changing results', async t => {
  const fixture = siteDatabase(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push(url);
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'manual');
    const headers = new Headers(init.headers);
    assert.equal(headers.get('user-agent'), 'Ad-Operations-Monitoring/1.0');
    assert.equal(headers.get('authorization'), null);
    assert.equal(headers.get('cookie'), null);
    return calls.length === 1
      ? new Response(null, { status: 302, headers: { location: 'https://cdn.example/ads.txt' } })
      : new Response(liveContent, { headers: { 'content-type': 'text/plain' } });
  });
  const response = await getMonitoringEmailPreviewData({ DB: fixture.DB }, siteId);
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(result.readOnly, true);
  assert.deepEqual(calls, ['https://publisher.example/ads.txt', 'https://cdn.example/ads.txt']);
  assert.deepEqual(result.live, { finalUrl: 'https://cdn.example/ads.txt', httpStatus: 200, content: liveContent, error: null });
  assert.equal(result.site.publisherName, 'Publisher Tessera');
  assert.deepEqual(result.expected, [{ sourceLabel: 'Seller Tessera', entry: missingEntry, required: true }]);
});

test('monitoring still rejects a private redirect before sending another request', async t => {
  const fixture = siteDatabase(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls += 1;
    return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/private' } });
  });
  const result = await (await getMonitoringEmailPreviewData({ DB: fixture.DB }, siteId)).json();
  assert.equal(calls, 1);
  assert.equal(result.readOnly, true);
  assert.match(result.live.error, /public hostname/);
});

test('CMS wrappers expose only neutral build markers and preserve body, status and session protections', async t => {
  const context = {};
  const healthRequest = () => new Request(origin + '/api/health');
  const baseline = await baseApp.fetch(healthRequest(), {}, context);
  const wrapped = await app.fetch(healthRequest(), {}, context);
  const first = await baseline.json();
  const second = await wrapped.json();
  delete first.timestamp;
  delete second.timestamp;
  assert.deepEqual(second, first);
  assert.equal(wrapped.status, baseline.status);
  assert.equal(wrapped.headers.get('cache-control'), baseline.headers.get('cache-control'));
  for (const [name, value] of [
    ['cms-connection', '2026-08-03-ads-txt-cms-connection-v1'],
    ['ads-txt-sources', '2026-08-04-ads-txt-duplicate-requirements-v1'],
    ['ads-txt-managed-file', '2026-08-05-ads-txt-managed-file-v1'],
  ]) {
    assert.equal(wrapped.headers.get(`x-adops-${name}-build`), value);
    assert.equal(wrapped.headers.has(`x-tessera-${name}-build`), false);
  }
  const fixture = siteDatabase(t);
  const env = { ADMIN_EMAIL: 'admin@example.invalid', ADMIN_PASSWORD: 'synthetic-password-123', SESSION_SECRET: 'synthetic-session-secret-longer-than-thirty-two' };
  const login = await handleLogin(new Request(origin + '/login', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }),
  }), { ...env, DB: fixture.DB });
  assert.equal(login.status, 303);
  assert.match(login.headers.get('set-cookie'), /^__Host-pp_session=/);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  for (const route of ['cms-connection', 'managed-file']) {
    const url = `${origin}/api/publishers/${siteId}/ads-txt/${route}`;
    const anonymous = await app.fetch(new Request(url), env, context);
    assert.equal(anonymous.status, 401);
    const authenticated = await app.fetch(new Request(url, { headers: { cookie } }), env, context);
    assert.equal(authenticated.status, 503, 'the unchanged valid cookie reaches the handler and its DB guard');
    const forged = await app.fetch(new Request(url, { headers: { cookie: cookie + 'forged' } }), env, context);
    assert.equal(forged.status, 401);
  }
  const crossSite = await app.fetch(new Request(`${origin}/api/publishers/${siteId}/ads-txt/cms-connection`, {
    method: 'PUT', headers: { cookie, origin: 'https://other.invalid', 'content-type': 'application/json' }, body: '{}',
  }), env, context);
  assert.equal(crossSite.status, 403);
  const connectionUrl = `${origin}/api/publishers/${siteId}/ads-txt/cms-connection`;
  const connectedEnv = { ...env, DB: fixture.DB };
  assert.equal((await app.fetch(new Request(connectionUrl, { headers: { cookie } }), connectedEnv, context)).status, 200);
  const sealedCredential = await encryptToken('synthetic-cms-key', 'existing-publisher-cms-credential');
  fixture.sqlite.prepare('INSERT INTO ads_txt_real_connectors VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(siteId, 'https://publisher.example/cms', 'PUT', 'bearer', 'Authorization', sealedCredential,
      1, env.ADMIN_EMAIL, '2026-01-01', '2026-01-01');
  const saved = await app.fetch(new Request(connectionUrl, { headers: { cookie } }), connectedEnv, context);
  assert.equal(saved.status, 200);
  const savedText = await saved.text();
  const { connection } = JSON.parse(savedText);
  assert.equal(connection.credentialSet, true);
  assert.equal(connection.endpointUrl, 'https://publisher.example/cms');
  assert.equal(connection.authType, 'bearer');
  assert(!savedText.includes(sealedCredential));
  assert(!savedText.includes('existing-publisher-cms-credential'));
  assert.equal(fixture.sqlite.prepare('SELECT credential_encrypted FROM ads_txt_real_connectors').get().credential_encrypted, sealedCredential);
});

test('only the neutral internal snapshot header includes raw ads.txt in checker results', async t => {
  const fixture = siteDatabase(t);
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'https://publisher.example/ads.txt');
    return new Response(liveContent, { headers: { 'content-type': 'text/plain' } });
  });
  for (const [headers, includeContent] of [[{}, false], [{ 'x-tessera-monitoring-snapshot': '1' }, false], [{ 'x-adops-monitoring-snapshot': '1' }, true]]) {
    const response = await checkAdsTxt(new Request(origin, { headers }), { DB: fixture.DB }, siteId);
    const { check } = await response.json();
    assert.equal(check.status, 'missing');
    assert.equal(check.requiredMissingCount, 1);
    assert.equal(Object.hasOwn(check, 'content'), includeContent);
    if (includeContent) assert.equal(check.content, liveContent);
  }
});

test('monitoring producer and checker share the neutral snapshot signal and preserve corrected attachments', async t => {
  const fixture = siteDatabase(t);
  const { env } = await gmailEnvironment(fixture);
  await readMonitoringNotificationSettings(fixture.DB, siteId);
  fixture.sqlite.prepare('INSERT INTO monitoring_notification_settings (site_id, settings_json) VALUES (?, ?)')
    .run(siteId, JSON.stringify({ enabled: true, notifyOnMissing: true }));
  fixture.sqlite.exec('CREATE TABLE monitoring_email_drafts (site_id TEXT PRIMARY KEY, settings_json TEXT)');
  fixture.sqlite.prepare('INSERT INTO monitoring_email_drafts VALUES (?, ?)').run(siteId, JSON.stringify({
    senderName: 'Publisher', to: 'reader@example.invalid', cc: '', replyTo: '',
    subjectTemplate: 'Publisher ads.txt', bodyTemplate: 'Please check {{domain}}.',
    bodyFormat: 'plain', attachmentMode: 'full-corrected', attachmentNameTemplate: 'ads.txt',
  }));
  let publisherFetches = 0;
  let mime;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === 'https://publisher.example/ads.txt') {
      publisherFetches += 1;
      return new Response(liveContent, { headers: { 'content-type': 'text/plain' } });
    }
    if (url.includes('/messages/send')) mime = decodedMime(init);
    return gmailFetch(url, init);
  });
  const response = await runMonitoringNotification(new Request(origin), env, siteId);
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.sent, true);
  assert.equal(result.missingCount, 1);
  assert.equal(publisherFetches, 1, 'the checker snapshot is reused instead of fetching again');
  assert.equal(decodedAttachment(mime), `${liveContent.trimEnd()}\n\n# Seller Tessera\n${missingEntry}\n`);
  assert.equal(fixture.sqlite.prepare('SELECT count(*) AS count FROM monitoring_notification_claims').get().count, 0);
});
