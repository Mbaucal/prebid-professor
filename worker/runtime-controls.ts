import { apiError, getActor, json } from './http';
import type { DatabaseEnv } from './publishers';
import { normalizeBidViewability, readSavedBidViewability } from '../shared/bid-viewability/settings.mjs';
import { bidViewabilityAvailability, dynamicFloorsAvailability } from './site-runtime/full-managed-availability.mjs';
import { normalizeDynamicFloors, readSavedDynamicFloors } from '../shared/dynamic-floors/settings.mjs';
import { normalizeKeywordGate, readSavedKeywordGate } from '../shared/keyword-gate/settings.mjs';
import { keywordGateAvailability } from '../shared/keyword-gate/availability.mjs';
import { isHtml341Intent } from './site-runtime/html341-controls-availability.mjs';

type JsonRecord = Record<string, unknown>;

type RuntimeControls = {
  bidViewability: { enabled: boolean; firePixels: boolean };
  dynamicFloors: { enabled: boolean; endpoint: string };
  keywordGate: { enabled: boolean; key: string; values: string[]; pauseRefresh: boolean };
  sticky: {
    bottomAdUnitId: string | null;
    topAdUnitId: string | null;
    allowClosePortal: boolean;
  };
  floors: {
    configured: boolean;
    enabled: boolean;
    currency: string;
    hardFloor: number;
    bidderFloors: Record<string, number>;
    rules: Record<string, number>;
  };
  output: {
    cleanComments: boolean;
  };
};

type ConfigRow = {
  config_json: string;
};

function databaseMissing(): Response {
  return apiError('D1 database binding is not configured yet.', 503);
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseConfig(value: string): JsonRecord {
  try {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function finiteNonNegative(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function normalizeNumberMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const output: Record<string, number> = {};
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = rawKey.trim();
    const parsed = Number(rawValue);
    if (!key || !Number.isFinite(parsed) || parsed < 0) continue;
    output[key] = parsed;
  }
  return output;
}

function validateFloorMap(value: unknown, label: string): Record<string, number> | Response {
  if (value === undefined) return {};
  if (!isRecord(value)) return apiError(`${label} must be a map of numeric values between 0 and 1000.`, 422);
  const result: Record<string, number> = {};
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = rawKey.trim();
    const numeric = (typeof rawValue === 'number' || (typeof rawValue === 'string' && rawValue.trim() !== '')) ? Number(rawValue) : NaN;
    if (!key || ['__proto__', 'constructor', 'prototype'].includes(key) || Object.hasOwn(result, key)) {
      return apiError(`${label}: use unique, non-empty keys.`, 422);
    }
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1000) {
      return apiError(`${label} "${key}" must be a number between 0 and 1000.`, 422);
    }
    result[key] = numeric;
  }
  return result;
}

function nullableString(value: unknown): string | null {
  const normalized = String(value ?? '').trim();
  return normalized || null;
}

function controlsFromConfig(config: JsonRecord, adUnitCodes: string[]): RuntimeControls {
  const runtime = isRecord(config.runtimeControls) ? config.runtimeControls : {};
  const sticky = isRecord(runtime.sticky) ? runtime.sticky : {};
  const floorsConfigured = isRecord(runtime.floors);
  const floors = floorsConfigured ? runtime.floors as JsonRecord : {};
  const output = isRecord(runtime.output) ? runtime.output : {};
  const defaultBottom = adUnitCodes.includes('Sticky') ? 'Sticky' : null;

  return {
    bidViewability: readSavedBidViewability(runtime.bidViewability).settings,
    dynamicFloors: readSavedDynamicFloors(runtime.dynamicFloors).settings,
    keywordGate: readSavedKeywordGate(runtime.keywordGate).settings,
    sticky: {
      bottomAdUnitId: Object.hasOwn(sticky,'bottomAdUnitId') ? nullableString(sticky.bottomAdUnitId) : defaultBottom,
      topAdUnitId: nullableString(sticky.topAdUnitId),
      allowClosePortal: sticky.allowClosePortal === true,
    },
    floors: {
      configured: floorsConfigured,
      // Existing legacy templates already enforce 0.04 EUR. Until the admin
      // saves this panel, expose that legacy value without making validation
      // depend on the optional priceFloors module.
      enabled: floorsConfigured ? floors.enabled !== false : true,
      currency: /^[A-Z]{3}$/.test(String(floors.currency ?? '').toUpperCase())
        ? String(floors.currency).toUpperCase()
        : 'EUR',
      hardFloor: finiteNonNegative(floors.hardFloor, 0.04),
      bidderFloors: normalizeNumberMap(floors.bidderFloors),
      rules: normalizeNumberMap(floors.rules),
    },
    output: {
      cleanComments: output.cleanComments !== false,
    },
  };
}

async function siteExists(db: D1Database, siteId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT id FROM publishers WHERE id = ? LIMIT 1')
    .bind(siteId)
    .first<{ id: string }>();
  return Boolean(row);
}

async function readConfig(db: D1Database, siteId: string): Promise<ConfigRow | null> {
  return db
    .prepare('SELECT config_json FROM publisher_configs WHERE publisher_id = ? LIMIT 1')
    .bind(siteId)
    .first<ConfigRow>();
}

async function loadReferenceData(db: D1Database, siteId: string) {
  const [units, bidders] = await Promise.all([
    db
      .prepare(`SELECT code, type, enabled FROM ad_units
                WHERE publisher_id = ? ORDER BY sort_order, code COLLATE NOCASE`)
      .bind(siteId)
      .all<{ code: string; type: string; enabled: number }>(),
    db
      .prepare(`SELECT bidder, enabled FROM bidders
                WHERE publisher_id = ? ORDER BY bidder COLLATE NOCASE`)
      .bind(siteId)
      .all<{ bidder: string; enabled: number }>(),
  ]);

  return {
    adUnits: (units.results ?? []).map((row) => ({
      code: row.code,
      type: row.type,
      enabled: row.enabled === 1,
    })),
    bidders: (bidders.results ?? []).map((row) => ({
      bidder: row.bidder,
      enabled: row.enabled === 1,
    })),
  };
}

function validateControls(body: JsonRecord, adUnitCodes: Set<string>, {deferPrebidPrerequisites = false} = {}): RuntimeControls | Response {
  const stickyInput = isRecord(body.sticky) ? body.sticky : {};
  const floorsInput = isRecord(body.floors) ? body.floors : {};
  const outputInput = isRecord(body.output) ? body.output : {};
  let bidViewability: RuntimeControls['bidViewability'];
  let dynamicFloors: RuntimeControls['dynamicFloors'];
  let keywordGate: RuntimeControls['keywordGate'];
  try { bidViewability = normalizeBidViewability(body.bidViewability); }
  catch (error) {
    return apiError(error instanceof Error ? error.message : 'Bid viewability settings are invalid.', 422);
  }
  try { dynamicFloors = normalizeDynamicFloors(body.dynamicFloors); }
  catch (error) {
    return apiError(error instanceof Error ? error.message : 'Dynamic floor settings are invalid.', 422);
  }
  try { keywordGate = normalizeKeywordGate(body.keywordGate); }
  catch (error) {
    return apiError(error instanceof Error ? error.message : 'Key-value Prebid settings are invalid.', 422);
  }

  const bottomAdUnitId = nullableString(stickyInput.bottomAdUnitId);
  const topAdUnitId = nullableString(stickyInput.topAdUnitId);
  if (bottomAdUnitId && !adUnitCodes.has(bottomAdUnitId)) {
    return apiError(`Bottom sticky ad unit "${bottomAdUnitId}" does not exist.`, 422);
  }
  if (topAdUnitId && !adUnitCodes.has(topAdUnitId)) {
    return apiError(`Top sticky ad unit "${topAdUnitId}" does not exist.`, 422);
  }
  if (bottomAdUnitId && topAdUnitId && bottomAdUnitId === topAdUnitId) {
    return apiError('Bottom and top sticky must use different ad units.', 422);
  }

  const currency = String(floorsInput.currency ?? 'EUR').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    return apiError('Floor currency must be a three-letter ISO currency code.', 422);
  }
  if (!deferPrebidPrerequisites && dynamicFloors.enabled && floorsInput.enabled !== true) {
    return apiError('Enable manual floors before enabling a dynamic floor model.', 422);
  }
  if (!deferPrebidPrerequisites && dynamicFloors.enabled && !['EUR', 'USD'].includes(currency)) {
    return apiError('Dynamic floor models require manual floors in EUR or USD.', 422);
  }

  const hardFloor = Number(floorsInput.hardFloor ?? 0);
  if (!Number.isFinite(hardFloor) || hardFloor < 0 || hardFloor > 1000) {
    return apiError('Global floor must be a number between 0 and 1000.', 422);
  }

  const bidderFloors = validateFloorMap(floorsInput.bidderFloors, 'Bidder floor');
  if (bidderFloors instanceof Response) return bidderFloors;
  const rules = validateFloorMap(floorsInput.rules, 'Floor rule');
  if (rules instanceof Response) return rules;

  return {
    bidViewability,
    dynamicFloors,
    keywordGate,
    sticky: {
      bottomAdUnitId,
      topAdUnitId,
      allowClosePortal: stickyInput.allowClosePortal === true,
    },
    floors: {
      configured: true,
      enabled: floorsInput.enabled !== false,
      currency,
      hardFloor,
      bidderFloors,
      rules,
    },
    output: {
      cleanComments: outputInput.cleanComments !== false,
    },
  };
}

async function buildPayload(db: D1Database, siteId: string, config: JsonRecord, builds?: R2Bucket) {
  const references = await loadReferenceData(db, siteId);
  return {
    ok: true,
    bottomManagedByPositions: Boolean(config.builtinRuntimeSelection),
    unsupportedStickyControls: Boolean(config.builtinRuntimeSelection),
    controls: controlsFromConfig(config, references.adUnits.map((unit) => unit.code)),
    bidViewabilityAvailability: await bidViewabilityAvailability({DB: db, BUILDS: builds}, siteId, config),
    dynamicFloorsAvailability: await dynamicFloorsAvailability({DB: db, BUILDS: builds}, siteId, config),
    dynamicFloorsValidationIssue: readSavedDynamicFloors(isRecord(config.runtimeControls) ? config.runtimeControls.dynamicFloors : undefined).validationIssue,
    keywordGateAvailability: await keywordGateAvailability({DB: db, BUILDS: builds}, siteId, config),
    keywordGateValidationIssue: readSavedKeywordGate(isRecord(config.runtimeControls) ? config.runtimeControls.keywordGate : undefined).validationIssue,
    ...references,
    floorRuleSchema: {
      delimiter: '|',
      fields: ['mediaType', 'size', 'deviceType', 'dayType', 'timeOfDay'],
      examples: [
        'banner|320x50|mobile|*|*',
        'banner|970x250|desktop|weekday|morning',
        '*|*|*|*|*',
      ],
    },
  };
}

export async function getRuntimeControls(env: DatabaseEnv, siteId: string): Promise<Response> {
  if (!env.DB) return databaseMissing();
  if (!(await siteExists(env.DB, siteId))) return apiError('Site not found.', 404);
  const row = await readConfig(env.DB, siteId);
  if (!row) return apiError('Publisher config was not found.', 404);
  return json(await buildPayload(env.DB, siteId, parseConfig(row.config_json), env.BUILDS));
}

export async function updateRuntimeControls(
  request: Request,
  env: DatabaseEnv,
  siteId: string,
): Promise<Response> {
  if (!env.DB) return databaseMissing();
  if (!(await siteExists(env.DB, siteId))) return apiError('Site not found.', 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError('JSON body could not be read.');
  }
  if (!isRecord(body)) return apiError('Runtime controls must be a JSON object.', 422);

  const row = await readConfig(env.DB, siteId);
  if (!row) return apiError('Publisher config was not found.', 404);
  const config = parseConfig(row.config_json);
  const references = await loadReferenceData(env.DB, siteId);
  const previous = controlsFromConfig(config, references.adUnits.map((unit) => unit.code));
  const requestedViewability = Object.hasOwn(body, 'bidViewability');
  const requestedDynamicFloors = Object.hasOwn(body, 'dynamicFloors');
  const requestedKeywordGate = Object.hasOwn(body, 'keywordGate');
  // Versioned sites use the ad-unit editor as the sole owner of bottom Sticky.
  const input = { ...body, bidViewability: requestedViewability ? body.bidViewability : undefined,
    dynamicFloors: requestedDynamicFloors ? body.dynamicFloors : undefined,
    keywordGate: requestedKeywordGate ? body.keywordGate : undefined,
    ...(config.builtinRuntimeSelection ? {sticky: {
      ...(isRecord(body.sticky) ? body.sticky : {}), bottomAdUnitId: previous.sticky.bottomAdUnitId,
    }} : {}),
  };
  const editablePrebidIntent = isHtml341Intent(config);
  const controls = validateControls(input, new Set(references.adUnits.map((unit) => unit.code)), {deferPrebidPrerequisites: editablePrebidIntent});
  if (controls instanceof Response) return controls;
  if (config.builtinRuntimeSelection && (
    (controls.sticky.topAdUnitId && controls.sticky.topAdUnitId !== previous.sticky.topAdUnitId)
    || (controls.sticky.allowClosePortal && !previous.sticky.allowClosePortal)
  )) {
    return apiError('The selected built-in script does not support Top sticky or close-button portal. Use Bottom Sticky under Ad units → Display & loading. Existing saved values are kept; remove an unsupported setting explicitly before Generate.', 422);
  }

  const savedRuntimeControls = isRecord(config.runtimeControls) ? config.runtimeControls : {};
  const savedViewability = readSavedBidViewability(savedRuntimeControls.bidViewability);
  const activatesFeedback = requestedViewability && controls.bidViewability.enabled && (
    !previous.bidViewability.enabled || (controls.bidViewability.firePixels && !previous.bidViewability.firePixels)
    || savedViewability.validationIssue !== null
  );
  const legacyControls = {sticky: controls.sticky, floors: controls.floors, output: controls.output};
  // Older callers cannot erase flags they did not read. A saved incompatible ON
  // stays visible for explicit recovery; older profiles retain activation proof.
  const nextRuntimeControls = {...savedRuntimeControls, ...legacyControls,
    ...(requestedViewability ? {bidViewability: controls.bidViewability} : {}),
    ...(requestedDynamicFloors ? {dynamicFloors: controls.dynamicFloors} : {}),
    ...(requestedKeywordGate ? {keywordGate: controls.keywordGate} : {}),
  };
  if (activatesFeedback && !editablePrebidIntent) {
    const available = await bidViewabilityAvailability(env, siteId, {...config, runtimeControls: nextRuntimeControls}, {savedConfig: config});
    if (!available.eligible) return apiError(available.reason || 'Bid viewability feedback is unavailable for this script and build.', 422);
  }
  const savedDynamicFloors = readSavedDynamicFloors(savedRuntimeControls.dynamicFloors);
  const activatesDynamicFloors = requestedDynamicFloors && controls.dynamicFloors.enabled && (
    !previous.dynamicFloors.enabled || controls.dynamicFloors.endpoint !== previous.dynamicFloors.endpoint
    || savedDynamicFloors.validationIssue !== null
  );
  if (activatesDynamicFloors && !editablePrebidIntent) {
    const available = await dynamicFloorsAvailability(env, siteId, {...config, runtimeControls: nextRuntimeControls}, {savedConfig: config});
    if (!available.eligible) return apiError(available.reason || 'Dynamic floor models are unavailable for this script and build.', 422);
  }
  const savedKeywordGate = readSavedKeywordGate(savedRuntimeControls.keywordGate);
  const activatesKeywordGate = requestedKeywordGate && controls.keywordGate.enabled && (
    !previous.keywordGate.enabled || controls.keywordGate.key !== previous.keywordGate.key
    || JSON.stringify(controls.keywordGate.values) !== JSON.stringify(previous.keywordGate.values)
    || controls.keywordGate.pauseRefresh !== previous.keywordGate.pauseRefresh
    || savedKeywordGate.validationIssue !== null
  );
  if (activatesKeywordGate && !editablePrebidIntent) {
    const available = await keywordGateAvailability(env, siteId, {...config, runtimeControls: nextRuntimeControls});
    if (!available.eligible) return apiError(available.reason || 'The key-value Prebid rule is unavailable for this script.', 422);
  }
  // Preserve versioned position/TakeOver options owned by the ad-unit editor.
  config.runtimeControls = nextRuntimeControls;
  const auditControls = {...controls,
    bidViewability: requestedViewability ? controls.bidViewability : previous.bidViewability,
    dynamicFloors: requestedDynamicFloors ? controls.dynamicFloors : previous.dynamicFloors,
    keywordGate: requestedKeywordGate ? controls.keywordGate : previous.keywordGate,
  };
  const actor = getActor(request);
  const now = new Date().toISOString();

  try {
    const result = await env.DB.batch([
      env.DB
        .prepare('UPDATE publisher_configs SET config_json = ?, updated_at = ? WHERE publisher_id = ? AND config_json = ?')
        .bind(JSON.stringify(config), now, siteId, row.config_json),
      env.DB
        .prepare(`INSERT INTO audit_log (
          id, actor, action, publisher_id, entity_type, entity_id, details_json, created_at
        ) SELECT ?, ?, 'runtime_controls.updated', ?, 'runtime_controls', ?, ?, ? WHERE changes() = 1`) 
        .bind(
          crypto.randomUUID(),
          actor,
          siteId,
          siteId,
          JSON.stringify({ previous, next: auditControls }),
          now,
        ),
    ]);
    if(result[0].meta.changes!==1)return apiError('Site settings changed. Reload before saving.',409);
  } catch (error) {
    return apiError(
      'Runtime controls could not be saved.',
      500,
      error instanceof Error ? error.message : String(error),
    );
  }

  return json(await buildPayload(env.DB, siteId, config, env.BUILDS));
}
