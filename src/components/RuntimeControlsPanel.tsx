import RevenueControls from './RevenueControls';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { normalizeDynamicFloors } from '../../shared/dynamic-floors/settings.mjs';
import { normalizeKeywordGate } from '../../shared/keyword-gate/settings.mjs';
import PublisherCompatibilityPanel from './PublisherCompatibilityPanel';
import ContainerLayoutPanel from './ContainerLayoutPanel';

type Props = {
  publisherId: string;
  onChanged?: () => void | Promise<void>;
};

type ControlAvailability = {eligible:boolean; reason:string|null; editable?:boolean;
  requestedEnabled?:boolean; effectiveEnabled?:boolean;
  status?:'inactive'|'off'|'setup-required'|'checked'|'invalid'; validationIssue?:string|null};

type RuntimeControlsPayload = {
  ok: true;
  bottomManagedByPositions?: boolean;
  unsupportedStickyControls?: boolean;
  bidViewabilityAvailability?: ControlAvailability;
  dynamicFloorsAvailability?: ControlAvailability;
  dynamicFloorsValidationIssue?: string | null;
  keywordGateAvailability?: ControlAvailability & {mode?: 'managed-gam'};
  keywordGateValidationIssue?: string | null;
  controls: {
    bidViewability?: { enabled: boolean; firePixels: boolean };
    dynamicFloors?: { enabled: boolean; endpoint: string };
    keywordGate?: { enabled: boolean; key: string; values: string[]; pauseRefresh: boolean };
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
  adUnits: Array<{ code: string; type: string; enabled: boolean }>;
  bidders: Array<{ bidder: string; enabled: boolean }>;
  floorRuleSchema: {
    delimiter: string;
    fields: string[];
    examples: string[];
  };
};

type FloorRuleRow = {
  id: string;
  key: string;
  value: string;
};

type FormState = {
  bidViewabilityEnabled: boolean;
  bidViewabilityFirePixels: boolean;
  bidViewabilityTouched: boolean;
  dynamicFloorsEnabled: boolean;
  dynamicFloorsEndpoint: string;
  dynamicFloorsTouched: boolean;
  keywordGateEnabled: boolean;
  keywordGateKey: string;
  keywordGateValues: string;
  keywordGateTouched: boolean;
  keywordGatePauseRefresh: boolean;
  bottomAdUnitId: string;
  topAdUnitId: string;
  allowClosePortal: boolean;
  floorsConfigured: boolean;
  floorsEnabled: boolean;
  currency: string;
  hardFloor: string;
  bidderFloors: Record<string, string>;
  floorRules: FloorRuleRow[];
  cleanComments: boolean;
};

type ApiFailure = { error?: string; details?: unknown };

function randomId(): string {
  return `rule-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

async function requestJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const text = await response.text();
  let payload: (T & ApiFailure) | null = null;
  try {
    payload = text ? (JSON.parse(text) as T & ApiFailure) : null;
  } catch {
    throw new Error(text || `Request failed with status ${response.status}.`);
  }
  if (!response.ok) {
    const details = payload?.details ? ` ${JSON.stringify(payload.details)}` : '';
    throw new Error(`${payload?.error || `Request failed with status ${response.status}.`}${details}`);
  }
  return payload as T;
}

function formFromPayload(payload: RuntimeControlsPayload): FormState {
  return {
    bidViewabilityEnabled: payload.controls.bidViewability?.enabled === true,
    bidViewabilityFirePixels: payload.controls.bidViewability?.firePixels === true,
    bidViewabilityTouched: false,
    dynamicFloorsEnabled: payload.controls.dynamicFloors?.enabled === true,
    dynamicFloorsEndpoint: payload.controls.dynamicFloors?.endpoint ?? '',
    dynamicFloorsTouched: false,
    keywordGateEnabled: payload.controls.keywordGate?.enabled === true,
    keywordGateKey: payload.controls.keywordGate?.key ?? '',
    keywordGateValues: payload.controls.keywordGate?.values.join('\n') ?? '',
    keywordGateTouched: false,
    keywordGatePauseRefresh: payload.controls.keywordGate?.pauseRefresh !== false,
    bottomAdUnitId: payload.controls.sticky.bottomAdUnitId ?? '',
    topAdUnitId: payload.controls.sticky.topAdUnitId ?? '',
    allowClosePortal: payload.controls.sticky.allowClosePortal,
    floorsConfigured: payload.controls.floors.configured,
    floorsEnabled: payload.controls.floors.enabled,
    currency: payload.controls.floors.currency,
    hardFloor: String(payload.controls.floors.hardFloor),
    bidderFloors: Object.fromEntries(
      Object.entries(payload.controls.floors.bidderFloors).map(([bidder, floor]) => [bidder, String(floor)]),
    ),
    floorRules: Object.entries(payload.controls.floors.rules).map(([key, value]) => ({
      id: randomId(),
      key,
      value: String(value),
    })),
    cleanComments: payload.controls.output.cleanComments,
  };
}

function floorValue(rawValue: string, label: string): number {
  const value = Number(rawValue);
  if (!rawValue.trim() || !Number.isFinite(value) || value < 0 || value > 1000) {
    throw new Error(`${label} must be a number between 0 and 1000.`);
  }
  return value;
}

function numberMap(input: Record<string, string>): Record<string, number> {
  const output: Record<string, number> = {};
  for (const [key, rawValue] of Object.entries(input)) {
    if (!rawValue.trim()) continue;
    output[key] = floorValue(rawValue, `Bidder floor "${key}"`);
  }
  return output;
}

function controlNeedsReview(available:ControlAvailability|undefined, requested:boolean):boolean {
  if (available?.editable===true) return available.status==='invalid' || requested && available.status==='setup-required';
  return requested && !available?.eligible;
}

function controlEditable(available:ControlAvailability|undefined):boolean {
  return available?.editable===true || available?.eligible===true;
}

export default function RuntimeControlsPanel(props: Props) {
  return <RuntimeControlsScope key={props.publisherId} {...props} />;
}

function RuntimeControlsScope({ publisherId, onChanged }: Props) {
  const [payload, setPayload] = useState<RuntimeControlsPayload | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const errorNotice = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const requestGeneration = useRef(0);
  const isCurrent = useCallback((generation: number) => alive.current && requestGeneration.current === generation, []);

  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; requestGeneration.current += 1; };
  }, []);

  useEffect(() => {
    if (error) {
      errorNotice.current?.scrollIntoView({ block: 'center' });
      errorNotice.current?.focus({ preventScroll: true });
    }
  }, [error]);

  const load = useCallback(async () => {
    if (!alive.current) return;
    const generation = ++requestGeneration.current;
    setLoading(true);
    setSaving(false);
    setError(null);
    setMessage(null);
    try {
      const next = await requestJson<RuntimeControlsPayload>(
        `/api/publishers/${encodeURIComponent(publisherId)}/runtime-controls`,
      );
      if (!isCurrent(generation)) return;
      setPayload(next);
      setForm(formFromPayload(next));
    } catch (requestError) {
      if (!isCurrent(generation)) return;
      setError(requestError instanceof Error ? requestError.message : 'Runtime controls could not be loaded.');
    } finally {
      if (isCurrent(generation)) setLoading(false);
    }
  }, [publisherId, isCurrent]);

  useEffect(() => {
    void load();
  }, [load]);

  const orderedBidders = useMemo(
    () => [...(payload?.bidders ?? [])].sort((a, b) => a.bidder.localeCompare(b.bidder)),
    [payload],
  );

  async function save(): Promise<void> {
    if (!form || !alive.current) return;
    const generation = ++requestGeneration.current;
    setSaving(true);
    setError(null);
    setMessage(null);

    try {
      const editedFloorPrerequisites = form.floorsEnabled !== payload?.controls.floors.enabled
        || form.currency.trim().toUpperCase() !== payload?.controls.floors.currency;
      if (payload?.dynamicFloorsAvailability?.editable!==true && form.dynamicFloorsEnabled && (form.dynamicFloorsTouched || editedFloorPrerequisites)
        && (!form.floorsEnabled || !['EUR', 'USD'].includes(form.currency.trim().toUpperCase()))) {
        throw new Error('Keep manual floors enabled in EUR or USD, or turn the dynamic floor model off.');
      }
      const dynamicFloors = form.dynamicFloorsTouched ? normalizeDynamicFloors({
        enabled: form.dynamicFloorsEnabled, endpoint: form.dynamicFloorsEndpoint,
      }) : undefined;
      const keywordGate = form.keywordGateTouched ? normalizeKeywordGate({
        enabled: form.keywordGateEnabled,
        key: form.keywordGateKey,
        values: form.keywordGateValues.split(/\r?\n/).map(value => value.trim()).filter(Boolean),
        pauseRefresh: form.keywordGatePauseRefresh,
      }) : undefined;
      const hardFloor = floorValue(form.hardFloor, 'Global hard floor');
      const bidderFloors = numberMap(form.bidderFloors);
      const rules: Record<string, number> = {};
      for (const [index, row] of form.floorRules.entries()) {
        const key = row.key.trim();
        if (!key && !row.value.trim()) continue;
        if (!key) throw new Error(`Floor rule ${index + 1} needs a rule key.`);
        if (Object.hasOwn(rules, key)) throw new Error(`Floor rule "${key}" is duplicated. Keep one value for each rule key.`);
        rules[key] = floorValue(row.value, `Floor rule "${key}"`);
      }
      const next = await requestJson<RuntimeControlsPayload>(
        `/api/publishers/${encodeURIComponent(publisherId)}/runtime-controls`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...(dynamicFloors ? {dynamicFloors} : {}),
            ...(keywordGate ? {keywordGate} : {}),
            ...((payload?.bidViewabilityAvailability?.editable!==true || form.bidViewabilityTouched) ? {bidViewability: {
              enabled: form.bidViewabilityEnabled,
              firePixels: form.bidViewabilityFirePixels,
            }} : {}),
            sticky: {
              bottomAdUnitId: form.bottomAdUnitId || null,
              topAdUnitId: form.topAdUnitId || null,
              allowClosePortal: form.allowClosePortal,
            },
            floors: {
              enabled: form.floorsEnabled,
              currency: form.currency.trim().toUpperCase(),
              hardFloor,
              bidderFloors,
              rules,
            },
            output: {
              cleanComments: form.cleanComments,
            },
          }),
        },
      );
      if (!isCurrent(generation)) return;
      setPayload(next);
      setForm(formFromPayload(next));
      setMessage((next.unsupportedStickyControls && (next.controls.sticky.topAdUnitId || next.controls.sticky.allowClosePortal))
        || controlNeedsReview(next.bidViewabilityAvailability,Boolean(next.controls.bidViewability?.enabled || next.controls.bidViewability?.firePixels))
        || controlNeedsReview(next.dynamicFloorsAvailability,next.controls.dynamicFloors?.enabled===true)
        || Boolean(next.dynamicFloorsValidationIssue)
        || controlNeedsReview(next.keywordGateAvailability,next.controls.keywordGate?.enabled===true)
        || Boolean(next.keywordGateValidationIssue)
        ? 'Runtime controls saved. Review the marked settings before generating.'
        : [next.bidViewabilityAvailability,next.dynamicFloorsAvailability,next.keywordGateAvailability].some(value=>value?.status==='inactive')
          ? 'Runtime controls saved. Prebid options stay inactive while Prebid is off.'
          : 'Runtime controls saved. The next generated release will use these values.');
      try { await onChanged?.(); }
      catch {
        if (isCurrent(generation)) setMessage('Runtime controls saved. The site summary could not refresh; reopen this page to review it.');
      }
    } catch (requestError) {
      if (!isCurrent(generation)) return;
      setError(requestError instanceof Error ? requestError.message : 'Runtime controls could not be saved.');
    } finally {
      if (isCurrent(generation)) setSaving(false);
    }
  }

  if (loading) return <div className="config-loading">Loading runtime controls…</div>;

  if (!form || !payload) {
    return (
      <section className="runtime-controls-page">
        <div className="runtime-controls-heading">
          <div>
            <span className="panel-kicker">Reusable runtime behavior</span>
            <h2>Runtime controls</h2>
          </div>
        </div>
        <div className="form-error config-error">{error || 'Runtime controls could not be loaded.'}</div>
        <button className="button secondary" onClick={() => void load()} type="button">Retry</button>
      </section>
    );
  }

  return (
    <section className="runtime-controls-page">
      <div className="runtime-controls-heading">
        <div>
          <span className="panel-kicker">Reusable runtime behavior</span>
          <h2>Runtime controls</h2>
          <p>Choose sticky ad units, control Prebid floors and viewability feedback, and keep generated artifacts free of legacy publisher comments.</p>
        </div>
        <button className="button secondary" disabled={saving} onClick={() => void load()} type="button">Refresh</button>
      </div>

      {error ? <div ref={errorNotice} tabIndex={-1} role="alert" className="form-error config-error">{error}</div> : null}
      {message ? <div role="status" className="runtime-controls-message">{message}</div> : null}
      {!form.floorsConfigured ? (
        <div className="runtime-controls-message">
          Floor controls have not been saved for this site. The current generator template keeps its existing legacy floor behavior until you click Save runtime controls.
        </div>
      ) : null}

      <fieldset aria-label="Runtime control settings" disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <div className="runtime-controls-grid">
        <article className="runtime-controls-card">
          <div className="runtime-controls-card-heading">
            <div><span className="panel-kicker">Sticky ads</span><h3>Reusable sticky positions</h3></div>
          </div>

          {payload.unsupportedStickyControls ? <p className={`runtime-controls-compatibility${form.topAdUnitId || form.allowClosePortal ? ' needs-review' : ''}`} role="status">
            {form.topAdUnitId || form.allowClosePortal
              ? 'Saved Top Sticky or close-button portal settings are not supported by this script. Disable them before generating. Other settings can still be saved.'
              : 'Top Sticky and the close-button portal option are unavailable for this script. Bottom Sticky is managed under Ad units.'}
          </p> : null}

          <div className="runtime-controls-fields two-columns">
            <label>
              <span>Bottom sticky ad unit</span>
              <select
                disabled={payload.bottomManagedByPositions}
                onChange={(event) => setForm((current) => current ? { ...current, bottomAdUnitId: event.target.value } : current)}
                value={form.bottomAdUnitId}
              >
                <option value="">Disabled</option>
                {payload.adUnits.map((unit) => (
                  <option key={unit.code} value={unit.code}>{unit.code}{unit.enabled ? '' : ' · disabled'}</option>
                ))}
              </select>
              <small>{payload.bottomManagedByPositions ? 'Manage Bottom Sticky under Ad units → Display & loading.' : 'The selected ad unit gets the generic bottom-sticky host, close button and refresh behavior.'}</small>
            </label>

            <label>
              <span>Top sticky ad unit</span>
              <select
                disabled={saving || Boolean(payload.unsupportedStickyControls && !payload.controls.sticky.topAdUnitId)}
                onChange={(event) => setForm((current) => current ? { ...current, topAdUnitId: event.target.value } : current)}
                value={form.topAdUnitId}
              >
                <option value="">Disabled</option>
                {payload.controls.sticky.topAdUnitId && !payload.adUnits.some(unit => unit.code === payload.controls.sticky.topAdUnitId) ? <option value={payload.controls.sticky.topAdUnitId}>{payload.controls.sticky.topAdUnitId} · saved</option> : null}
                {payload.adUnits.map((unit) => (
                  <option disabled={payload.unsupportedStickyControls && unit.code !== payload.controls.sticky.topAdUnitId} key={unit.code} value={unit.code}>{unit.code}{unit.enabled ? '' : ' · disabled'}</option>
                ))}
              </select>
              <small>{payload.unsupportedStickyControls ? 'Existing values are retained until you explicitly choose Disabled and save.' : 'Leave empty unless the publisher uses a top sticky position.'}</small>
            </label>
          </div>

          <label className="runtime-controls-check">
            <input
              checked={form.allowClosePortal}
              disabled={saving || Boolean(payload.unsupportedStickyControls && !payload.controls.sticky.allowClosePortal)}
              onChange={(event) => setForm((current) => current ? { ...current, allowClosePortal: event.target.checked } : current)}
              type="checkbox"
            />
            <span>
              <strong>Allow close-button portal fallback</strong>
              <small>Move the close button outside the ad container only when the publisher layout clips it.</small>
            </span>
          </label>
        </article>

        <article className="runtime-controls-card">
          <div className="runtime-controls-card-heading">
            <div><span className="panel-kicker">Generated output</span><h3>Clean release source</h3></div>
          </div>
          <label className="runtime-controls-check">
            <input
              checked={form.cleanComments}
              onChange={(event) => setForm((current) => current ? { ...current, cleanComments: event.target.checked } : current)}
              type="checkbox"
            />
            <span>
              <strong>Remove legacy comments</strong>
              <small>Generated ads.js keeps one English release header and removes publisher-specific or non-English comments.</small>
            </span>
          </label>
          <div className="runtime-output-preview">
            <code>Prebid Professor generated runtime</code>
            <span>Site, release and generator profile metadata remain visible at the top of the file.</span>
          </div>
        </article>
      </div>

      <article className="runtime-controls-card runtime-controls-floors runtime-keyword-gate">
        <div className="runtime-controls-card-heading">
          <div>
            <span className="panel-kicker">Publisher signals</span>
            <h3>{payload.keywordGateAvailability?.mode === 'managed-gam' ? 'Key-value refresh control' : 'Skip Prebid by key-value'}</h3>
            <p>{payload.keywordGateAvailability?.mode === 'managed-gam'
              ? 'Pause automatic display refresh for matching values while keeping initial and lazy GAM requests. Configure GAM to serve only the intended self-promo campaigns.'
              : 'For matching requests, skip Prebid auctions and cached bids while keeping the GAM request. Configure GAM to serve only the intended self-promo campaigns.'}</p>
          </div>
        </div>
        <label className="runtime-controls-check">
          <input
            checked={form.keywordGateEnabled}
            disabled={!controlEditable(payload.keywordGateAvailability) && !form.keywordGateEnabled}
            onChange={(event) => setForm((current) => current ? {
              ...current, keywordGateEnabled: event.target.checked, keywordGateTouched: true,
            } : current)}
            type="checkbox"
          />
          <span>
            <strong>{payload.keywordGateAvailability?.mode === 'managed-gam' ? 'Enable key-value refresh rule' : 'Enable key-value Prebid rule'}</strong>
            <small>Off by default. Key names and matching values are case-sensitive.</small>
          </span>
        </label>
        {!payload.keywordGateAvailability?.eligible && !payload.keywordGateValidationIssue ? (
          <p className={`runtime-controls-compatibility${controlNeedsReview(payload.keywordGateAvailability,form.keywordGateEnabled) ? ' needs-review' : ''}`} role="status">
            {payload.keywordGateAvailability?.reason || 'Key-value Prebid support could not be verified. Refresh to retry.'}
            {form.keywordGateEnabled && payload.keywordGateAvailability?.editable!==true ? ' Turn the rule off or choose a compatible script before generating.' : ''}
          </p>
        ) : null}
        {payload.keywordGateValidationIssue ? (
          <div className="runtime-controls-compatibility needs-review" role="status">
            <p>Saved key-value Prebid settings need review. {payload.keywordGateValidationIssue} Unedited settings are kept when you save other controls.</p>
            <button className="button secondary" onClick={() => setForm((current) => current ? {
              ...current, keywordGateEnabled: false, keywordGateKey: '', keywordGateValues: '', keywordGatePauseRefresh: true, keywordGateTouched: true,
            } : current)} type="button">Reset key-value Prebid rule to off</button>
          </div>
        ) : null}
        <div className="runtime-controls-fields two-columns">
          <label>
            <span>Publisher key</span>
            <input
              aria-label="Publisher key"
              aria-describedby="keyword-gate-source-help"
              autoComplete="off"
              maxLength={20}
              onChange={(event) => setForm((current) => current ? {
                ...current, keywordGateKey: event.target.value, keywordGateTouched: true,
              } : current)}
              placeholder="Enter the CMS key"
              value={form.keywordGateKey}
            />
            <small>Use the exact key from the publisher page, up to 20 letters, digits, underscores or hyphens.</small>
          </label>
          <label>
            <span>Matching values</span>
            <textarea
              aria-label="Matching values"
              aria-describedby="keyword-gate-values-help"
              autoComplete="off"
              maxLength={3000}
              onChange={(event) => setForm((current) => current ? {
                ...current, keywordGateValues: event.target.value, keywordGateTouched: true,
              } : current)}
              placeholder="One exact value per line"
              rows={3}
              value={form.keywordGateValues}
            />
            <small id="keyword-gate-values-help">One value per line, up to 32 values and 40 characters each. A match to any listed value skips Prebid.</small>
          </label>
        </div>
        <label className="runtime-controls-check">
          <input
            checked={form.keywordGatePauseRefresh}
            onChange={(event) => setForm((current) => current ? {
              ...current, keywordGatePauseRefresh: event.target.checked, keywordGateTouched: true,
            } : current)}
            type="checkbox"
          />
          <span>
            <strong>Pause automatic refresh while matched</strong>
            <small>The first and lazy-loaded positions can still request GAM. Automatic refresh resumes when the signal no longer matches and the normal refresh rules allow it.</small>
          </span>
        </label>
        <p id="keyword-gate-source-help" className="runtime-keyword-gate-help">The CMS must set this key in <code>window.adsKeywords</code> before <code>ads.js</code> starts. A missing or nonmatching key keeps normal auctions. Later changes apply to subsequent requests; already sent requests cannot be recalled.</p>
        <p className="runtime-keyword-gate-help">Consent rules stay in force. This rule does not disable independently loaded partner scripts or user-sync.</p>
      </article>

      <article className="runtime-controls-card runtime-controls-floors">
        <div className="runtime-controls-card-heading">
          <div>
            <span className="panel-kicker">Prebid viewability</span>
            <h3>Bid viewability feedback</h3>
            <p>Notify supported demand partners when a verified Prebid ad becomes viewable. Unproven renders are skipped.</p>
          </div>
        </div>
        {!payload.bidViewabilityAvailability?.eligible ? <p
          className={`runtime-controls-compatibility${controlNeedsReview(payload.bidViewabilityAvailability,form.bidViewabilityEnabled || form.bidViewabilityFirePixels) ? ' needs-review' : ''}`}
          role="status"
        >
          {payload.bidViewabilityAvailability?.reason || 'Choose a compatible script and checked Prebid build before enabling feedback.'}
          {(form.bidViewabilityEnabled || form.bidViewabilityFirePixels) && payload.bidViewabilityAvailability?.editable!==true ? ' Saved feedback needs review before you generate; turn it off or choose a compatible script and build.' : ''}
        </p> : null}
        {payload.bidViewabilityAvailability?.validationIssue ? <button className="button secondary" onClick={()=>setForm(current=>current?{
          ...current,bidViewabilityEnabled:false,bidViewabilityFirePixels:false,bidViewabilityTouched:true,
        }:current)} type="button">Reset bid viewability to off</button> : null}
        <label className="runtime-controls-check">
          <input
            checked={form.bidViewabilityEnabled}
            disabled={saving || (!controlEditable(payload.bidViewabilityAvailability) && !form.bidViewabilityEnabled)}
            onChange={(event) => setForm((current) => current ? { ...current,
              bidViewabilityEnabled: event.target.checked,
              bidViewabilityFirePixels: event.target.checked && current.bidViewabilityFirePixels,
              bidViewabilityTouched: true,
            } : current)}
            type="checkbox"
          />
          <span>
            <strong>Report Prebid bid viewability</strong>
            <small>Only supported partners can use this feedback. Direct and AdX ads are excluded.</small>
          </span>
        </label>
        <label className="runtime-controls-check">
          <input
            checked={form.bidViewabilityFirePixels}
            disabled={saving || (!form.bidViewabilityEnabled && !form.bidViewabilityFirePixels)
              || (!controlEditable(payload.bidViewabilityAvailability) && !form.bidViewabilityFirePixels)}
            onChange={(event) => setForm((current) => current ? { ...current, bidViewabilityFirePixels: event.target.checked, bidViewabilityTouched:true } : current)}
            type="checkbox"
          />
          <span>
            <strong>Allow viewability tracking pixels</strong>
            <small>Allow partner-provided image and script viewability trackers. Feedback and billing callbacks may still send requests when this option is off.</small>
          </span>
        </label>
      </article>

      <article className="runtime-controls-card runtime-controls-floors">
        <div className="runtime-controls-card-heading">
          <div>
            <span className="panel-kicker">Prebid price floors</span>
            <h3>Floor configuration</h3>
            <p>A blank bidder floor inherits the global floor. Saved rules use the Prebid schema shown below.</p>
          </div>
          <label className="runtime-controls-switch">
            <input
              checked={form.floorsEnabled}
              onChange={(event) => setForm((current) => current ? { ...current, floorsEnabled: event.target.checked } : current)}
              type="checkbox"
            />
            <span>{form.floorsEnabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="runtime-controls-fields floor-basics">
          <label>
            <span>Ad server currency</span>
            <input
              maxLength={3}
              onChange={(event) => setForm((current) => current ? { ...current, currency: event.target.value.toUpperCase() } : current)}
              value={form.currency}
            />
          </label>
          <label>
            <span>Global hard floor</span>
            <input
              min="0"
              max="1000"
              onChange={(event) => setForm((current) => current ? { ...current, hardFloor: event.target.value } : current)}
              step="0.01"
              type="number"
              value={form.hardFloor}
            />
          </label>
          <div className="runtime-controls-floor-note">
            <strong>{form.floorsEnabled ? `${form.hardFloor || '0'} ${form.currency || 'EUR'}` : 'No floor enforcement'}</strong>
            <span>The Prebid build must include <code>priceFloors</code> while saved floor controls are enabled.</span>
          </div>
        </div>

        <div className="runtime-controls-subsection runtime-dynamic-floors">
          <div className="runtime-controls-subheading">
            <div><h4>Dynamic floor model</h4><p>Optionally load a public floor model while keeping manual floors as the fallback.</p></div>
          </div>
          <label className="runtime-controls-check">
            <input
              checked={form.dynamicFloorsEnabled}
              disabled={!controlEditable(payload.dynamicFloorsAvailability) && !form.dynamicFloorsEnabled}
              onChange={(event) => setForm((current) => current ? {
                ...current, dynamicFloorsEnabled: event.target.checked, dynamicFloorsTouched: true,
              } : current)}
              type="checkbox"
            />
            <span>
              <strong>Use dynamic floor model</strong>
              <small>Off by default. A valid model replaces contextual rule prices; the global hard floor and per-bidder minimums still apply.</small>
            </span>
          </label>
          {!payload.dynamicFloorsAvailability?.eligible && !payload.dynamicFloorsValidationIssue ? (
            <p className={`runtime-controls-compatibility${controlNeedsReview(payload.dynamicFloorsAvailability,form.dynamicFloorsEnabled) ? ' needs-review' : ''}`}>
              {payload.dynamicFloorsAvailability?.reason || 'Dynamic floor model support could not be verified. Refresh to retry.'}
            </p>
          ) : null}
          {payload.dynamicFloorsValidationIssue ? (
            <div className="runtime-controls-compatibility needs-review">
              <p>Saved dynamic floor settings need review. {payload.dynamicFloorsValidationIssue} Unedited settings are kept when you save other controls.</p>
              <button className="button secondary" onClick={() => setForm((current) => current ? {
                ...current, dynamicFloorsEnabled: false, dynamicFloorsEndpoint: '', dynamicFloorsTouched: true,
              } : current)} type="button">Reset dynamic floor settings to off</button>
            </div>
          ) : null}
          <div className="runtime-controls-fields">
            <label>
              <span>HTTPS model endpoint</span>
              <input
                aria-describedby="dynamic-floor-endpoint-help"
                autoComplete="off"
                maxLength={2048}
                onChange={(event) => setForm((current) => current ? {
                  ...current, dynamicFloorsEndpoint: event.target.value, dynamicFloorsTouched: true,
                } : current)}
                placeholder="https://example.com/floors.json"
                type="url"
                value={form.dynamicFloorsEndpoint}
              />
            </label>
            <small id="dynamic-floor-endpoint-help">Use a public endpoint with CORS access. Its URL is included in the generated script: do not include passwords, private tokens or other secrets, including in query parameters. Saving does not fetch or validate the remote model.</small>
            <small>Fetching never delays an auction. Requests have a 1 second full-response timeout and a 128 KiB limit; later auctions may retry a failed or expired model. Manual floors remain the fallback.</small>
          </div>
        </div>

        <div className="runtime-controls-subsection">
          <div className="runtime-controls-subheading">
            <div><h4>Per-bidder floors</h4><p>Use an override only when one bidder needs a different minimum CPM.</p></div>
          </div>
          <div className="runtime-bidder-floor-grid">
            {orderedBidders.length ? orderedBidders.map((bidder) => (
              <label key={bidder.bidder}>
                <span>{bidder.bidder}{bidder.enabled ? '' : ' · saved, excluded'}</span>
                <input
                  min="0"
                  max="1000"
                  onChange={(event) => setForm((current) => current ? {
                    ...current,
                    bidderFloors: { ...current.bidderFloors, [bidder.bidder]: event.target.value },
                  } : current)}
                  placeholder="Inherit global"
                  step="0.01"
                  type="number"
                  value={form.bidderFloors[bidder.bidder] ?? ''}
                />
              </label>
            )) : <p className="runtime-controls-empty">No saved bidders.</p>}
          </div>
        </div>

        <div className="runtime-controls-subsection">
          <div className="runtime-controls-subheading">
            <div><h4>Advanced floor rules</h4><p>Fields: {payload.floorRuleSchema.fields.join(' | ')}</p></div>
            <button
              className="button secondary"
              onClick={() => setForm((current) => current ? {
                ...current,
                floorRules: [...current.floorRules, { id: randomId(), key: '', value: '' }],
              } : current)}
              type="button"
            >
              ＋ Rule
            </button>
          </div>

          <div className="runtime-floor-rules">
            {form.floorRules.map((row, index) => (
              <div className="runtime-floor-rule-row" key={row.id}>
                <input
                  aria-label={`Floor rule ${index + 1} key`}
                  onChange={(event) => setForm((current) => current ? {
                    ...current,
                    floorRules: current.floorRules.map((candidate) => candidate.id === row.id
                      ? { ...candidate, key: event.target.value }
                      : candidate),
                  } : current)}
                  placeholder={payload.floorRuleSchema.examples[0]}
                  value={row.key}
                />
                <input
                  aria-label={`Floor rule ${index + 1} value`}
                  min="0"
                  max="1000"
                  onChange={(event) => setForm((current) => current ? {
                    ...current,
                    floorRules: current.floorRules.map((candidate) => candidate.id === row.id
                      ? { ...candidate, value: event.target.value }
                      : candidate),
                  } : current)}
                  placeholder="0.08"
                  step="0.01"
                  type="number"
                  value={row.value}
                />
                <button
                  aria-label="Remove floor rule"
                  onClick={() => setForm((current) => current ? {
                    ...current,
                    floorRules: current.floorRules.filter((candidate) => candidate.id !== row.id),
                  } : current)}
                  type="button"
                >×</button>
              </div>
            ))}
            {!form.floorRules.length ? (
              <div className="runtime-controls-empty">No custom floor rules. The global floor applies to all banner traffic.</div>
            ) : null}
          </div>

          <div className="runtime-floor-examples">
            {payload.floorRuleSchema.examples.map((example) => <code key={example}>{example}</code>)}
          </div>
        </div>
      </article>
      </fieldset>

      <div className="runtime-controls-actions">
        <button className="button secondary" disabled={saving} onClick={() => void load()} type="button">Reset</button>
        <button className="button primary" disabled={saving} onClick={() => void save()} type="button">
          {saving ? 'Saving…' : 'Save runtime controls'}
        </button>
      </div>
      <PublisherCompatibilityPanel publisherId={publisherId} onChanged={onChanged}/>
      <ContainerLayoutPanel publisherId={publisherId} onChanged={onChanged}/>
      <RevenueControls publisherId={publisherId} onChanged={onChanged}/>
    </section>
  );
}
