import { copyAuthenticatedActor } from './http';
import type { PublisherStatus, UpdateSiteInput } from '../src/shared/types';
import { apiError, getActor, json, readJson } from './http';
import { fetchSite, type DatabaseEnv } from './publishers';

function databaseMissing(): Response {
  return apiError('D1 database binding is not configured yet.', 503);
}

function normalizeDomain(input: string): string {
  const trimmed = String(input ?? '').trim().toLowerCase();
  if (!trimmed) return '';

  try {
    const url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return trimmed.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  }
}

function normalizeGamPath(input: string): string {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) return '';
  return `/${trimmed.replace(/^\/+|\/+$/g, '')}/`;
}

async function accountExists(db: D1Database, id: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT id FROM publisher_accounts WHERE id = ? LIMIT 1')
    .bind(id)
    .first<{ id: string }>();
  return Boolean(row);
}

type ConfigRow = { id: string; config_json: string; updated_at: string };
async function readConfig(db: D1Database, siteId: string): Promise<{ value: Record<string, unknown>; row: ConfigRow | null }> {
  const row = await db
    .prepare('SELECT id, config_json, updated_at FROM publisher_configs WHERE publisher_id = ? LIMIT 1')
    .bind(siteId)
    .first<ConfigRow>();

  if (!row?.config_json) return { value: {}, row };
  try {
    const parsed = JSON.parse(row.config_json) as unknown;
    const value = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    return { value, row };
  } catch {
    return { value: {}, row };
  }
}

export async function updateSite(
  request: Request,
  env: DatabaseEnv,
  siteId: string,
): Promise<Response> {
  if (!env.DB) return databaseMissing();

  const current = await fetchSite(env.DB, siteId);
  if (!current) return apiError('Site not found.', 404);

  let input: UpdateSiteInput;
  try {
    input = await readJson<UpdateSiteInput>(request);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : 'Invalid JSON body.');
  }

  const publisherAccountId = String(
    input.publisherAccountId === undefined
      ? current.publisherAccountId ?? ''
      : input.publisherAccountId ?? '',
  ).trim();
  const name = input.name === undefined ? current.name : String(input.name).trim();
  const domain = input.domain === undefined ? current.domain : normalizeDomain(input.domain);
  const gamPath = input.gamPath === undefined ? current.gamPath : normalizeGamPath(input.gamPath);
  const status = (input.status ?? current.status) as PublisherStatus;
  const adsTxtUrl =
    input.adsTxtUrl === undefined
      ? current.adsTxtUrl
      : String(input.adsTxtUrl ?? '').trim() || `https://${domain}/ads.txt`;

  const errors: string[] = [];
  if (!publisherAccountId || !(await accountExists(env.DB, publisherAccountId))) {
    errors.push('publisherAccountId must reference an existing publisher.');
  }
  if (!name) errors.push('name is required.');
  if (!domain || !domain.includes('.')) errors.push('domain must be a valid hostname.');
  if (!gamPath || gamPath === '//') errors.push('gamPath is required.');
  if (!['live', 'staging', 'draft', 'archived'].includes(status)) {
    errors.push('status is invalid.');
  }
  if (errors.length) return apiError('Site validation failed.', 422, errors);

  const actor = getActor(request);
  const now = new Date().toISOString();
  const saved = await readConfig(env.DB, siteId);
  const config = saved.value;
  config.publisherId = siteId;
  config.siteId = siteId;
  config.publisherAccountId = publisherAccountId;
  config.domain = domain;
  config.gamPath = gamPath;

  try {
    const auditId = crypto.randomUUID();
    // This metadata edit also rewrites config_json. Admit the whole batch only
    // while the exact site and config snapshot still exists, including absence.
    const gate = 'EXISTS (SELECT 1 FROM audit_log WHERE id = ?)';
    const result = await env.DB.batch([
      env.DB
        .prepare(
          `INSERT INTO audit_log (
             id, actor, action, publisher_id, entity_type, entity_id, details_json, created_at
           ) SELECT ?, ?, 'site.updated', ?, 'site', ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM publishers WHERE id = ?
             AND publisher_account_id IS ? AND name = ? AND domain = ? AND gam_path = ?
             AND status = ? AND ads_txt_url IS ? AND updated_at = ? AND created_at = ?
             AND current_release_id IS ? AND current_version = ? AND last_published_at IS ?)
             AND (SELECT id FROM publisher_configs WHERE publisher_id = ? LIMIT 1) IS ?
             AND (SELECT config_json FROM publisher_configs WHERE publisher_id = ? LIMIT 1) IS ?
             AND (SELECT updated_at FROM publisher_configs WHERE publisher_id = ? LIMIT 1) IS ?
             AND EXISTS (SELECT 1 FROM publisher_accounts WHERE id = ?)`,
        )
        .bind(
          auditId, actor, siteId, siteId,
          JSON.stringify({
            previousPublisherAccountId: current.publisherAccountId,
            publisherAccountId,
            previousDomain: current.domain,
            domain,
            previousGamPath: current.gamPath,
            gamPath,
            name,
            status,
          }),
          now, siteId, current.publisherAccountId, current.name, current.domain, current.gamPath,
          current.status, current.adsTxtUrl, current.updatedAt, current.createdAt,
          current.currentReleaseId, current.currentVersion, current.lastPublishedAt,
          siteId, saved.row?.id ?? null, siteId, saved.row?.config_json ?? null,
          siteId, saved.row?.updated_at ?? null, publisherAccountId,
        ),
      env.DB
        .prepare(
          `UPDATE publishers
           SET publisher_account_id = ?, name = ?, domain = ?, gam_path = ?, status = ?,
               ads_txt_url = ?, updated_at = ?
           WHERE id = ? AND ${gate}`,
        )
        .bind(
          publisherAccountId,
          name,
          domain,
          gamPath,
          status,
          adsTxtUrl,
          now,
          siteId,
          auditId,
        ),
      env.DB
        .prepare(
          `UPDATE publisher_configs
           SET config_json = ?, updated_at = ?
           WHERE publisher_id = ? AND ${gate}`,
        )
        .bind(JSON.stringify(config), now, siteId, auditId),
      env.DB
        .prepare(
          `UPDATE publisher_accounts
           SET updated_at = ?
           WHERE id IN (?, ?) AND ${gate}`,
        )
        .bind(now, current.publisherAccountId ?? publisherAccountId, publisherAccountId, auditId),
    ]);
    if (result[0]?.meta?.changes !== 1) {
      return apiError('Site settings changed in another tab. Reload before saving.', 409);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const conflict = /unique|constraint/i.test(message);
    return apiError(
      conflict ? 'Another site already uses this domain.' : 'Site update failed.',
      conflict ? 409 : 500,
      message,
    );
  }

  return json({ ok: true, site: await fetchSite(env.DB, siteId) });
}

export async function moveSite(
  request: Request,
  env: DatabaseEnv,
  siteId: string,
): Promise<Response> {
  if (!env.DB) return databaseMissing();

  let input: { publisherAccountId: string };
  try {
    input = await readJson<{ publisherAccountId: string }>(request);
  } catch (error) {
    return apiError(error instanceof Error ? error.message : 'Invalid JSON body.');
  }

  const syntheticRequest = copyAuthenticatedActor(request, new Request(request.url, {
    method: 'PATCH',
    headers: request.headers,
    body: JSON.stringify({ publisherAccountId: input.publisherAccountId }),
  }));
  return updateSite(syntheticRequest, env, siteId);
}
