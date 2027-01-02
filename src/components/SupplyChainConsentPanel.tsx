import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConsentLifecycleSettings } from '../../shared/consent-lifecycle/settings.mjs';

type Props = {
  publisherId: string;
  onChanged?: () => void | Promise<void>;
  endpoint?: string;
};

type SchainNode = {
  id: string;
  asi: string;
  sid: string;
  hp: '0' | '1';
  rid: string;
  name: string;
  domain: string;
};

type Payload = {
  ok: true;
  revision: string;
  integrations: {
    schain: {
      configured: boolean;
      enabled: boolean;
      version: string;
      complete: 0 | 1;
      nodes: Array<{
        asi: string;
        sid: string;
        hp: 0 | 1;
        rid?: string;
        name?: string;
        domain?: string;
      }>;
    };
    consent: {
      mode: 'cmp' | 'contextual-test';
    };
    consentLifecycle?: ConsentLifecycleSettings | null;
  };
  consentLifecycleValidationIssue?: string | null;
  inheritedFromTemplate: boolean;
  consentGuard: {
    contextualTestIsStagingOnly: boolean;
    contextualTestDisablesDeviceAccess: boolean;
    contextualTestDisablesUserSync: boolean;
  };
};

type FormState = {
  schainEnabled: boolean;
  version: string;
  complete: '0' | '1';
  nodes: SchainNode[];
  consentMode: 'cmp' | 'contextual-test';
  consentLifecycleChoice: 'default' | 'recover' | 'observe' | 'invalid';
  consentStallAfterMs: number;
};

type ApiFailure = { error?: string; details?: unknown };

function rowId(): string {
  return `schain-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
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

function formFromPayload(payload: Payload): FormState {
  return {
    schainEnabled: payload.integrations.schain.enabled,
    version: payload.integrations.schain.version,
    complete: String(payload.integrations.schain.complete) as '0' | '1',
    nodes: payload.integrations.schain.nodes.map((node) => ({
      id: rowId(),
      asi: node.asi,
      sid: node.sid,
      hp: String(node.hp) as '0' | '1',
      rid: node.rid ?? '',
      name: node.name ?? '',
      domain: node.domain ?? '',
    })),
    consentMode: payload.integrations.consent.mode,
    consentLifecycleChoice: payload.consentLifecycleValidationIssue ? 'invalid' : payload.integrations.consentLifecycle?.mode ?? 'default',
    consentStallAfterMs: payload.integrations.consentLifecycle?.stallAfterMs ?? 30000,
  };
}

function emptyNode(): SchainNode {
  return { id: rowId(), asi: '', sid: '', hp: '1', rid: '', name: '', domain: '' };
}

export default function SupplyChainConsentPanel(props: Props) {
  return <ConsentScope key={`${props.publisherId}:${props.endpoint ?? ''}`} {...props} />;
}

function ConsentScope({ publisherId, onChanged, endpoint }: Props) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const activeSite = useRef(publisherId);
  const siteGeneration = useRef(0);
  if (activeSite.current !== publisherId) {
    activeSite.current = publisherId;
    siteGeneration.current += 1;
  }
  const loadSequence = useRef(0);
  useEffect(() => () => {
    siteGeneration.current += 1;
    loadSequence.current += 1;
  }, []);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    const current = () => activeSite.current === publisherId && loadSequence.current === sequence;
    setLoading(true);
    setSaving(false);
    setError(null);
    try {
      const next = await requestJson<Payload>(
        endpoint ?? `/api/publishers/${encodeURIComponent(publisherId)}/runtime-integrations`,
      );
      if (!current()) return;
      setPayload(next);
      setForm(formFromPayload(next));
      setMessage(null);
    } catch (requestError) {
      if (!current()) return;
      setPayload(null);
      setForm(null);
      setError(requestError instanceof Error ? requestError.message : 'Supply-chain settings could not be loaded.');
    } finally {
      if (current()) setLoading(false);
    }
  }, [publisherId, endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeNodes = useMemo(
    () => form?.nodes.filter((node) => node.asi.trim() || node.sid.trim()) ?? [],
    [form],
  );

  function updateNode(id: string, patch: Partial<SchainNode>): void {
    setForm((current) => current ? {
      ...current,
      nodes: current.nodes.map((node) => node.id === id ? { ...node, ...patch } : node),
    } : current);
  }

  async function save(): Promise<void> {
    if (!form || !payload || form.consentLifecycleChoice === 'invalid') return;
    const siteId = publisherId;
    const generation = siteGeneration.current;
    const current = () => activeSite.current === siteId && siteGeneration.current === generation;
    setSaving(true);
    setError(null);
    setMessage(null);

    if (form.schainEnabled && activeNodes.length === 0) {
      setSaving(false);
      setError('Add at least one SChain node or disable SChain.');
      return;
    }

    try {
      const next = await requestJson<Payload>(
        endpoint ?? `/api/publishers/${encodeURIComponent(publisherId)}/runtime-integrations`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            expectedRevision: payload.revision,
            schain: {
              enabled: form.schainEnabled,
              version: form.version.trim(),
              complete: Number(form.complete),
              nodes: activeNodes.map((node) => ({
                asi: node.asi.trim().toLowerCase(),
                sid: node.sid.trim(),
                hp: Number(node.hp),
                ...(node.rid.trim() ? { rid: node.rid.trim() } : {}),
                ...(node.name.trim() ? { name: node.name.trim() } : {}),
                ...(node.domain.trim() ? { domain: node.domain.trim().toLowerCase() } : {}),
              })),
            },
            consent: {
              mode: form.consentMode,
            },
            consentLifecycle: form.consentLifecycleChoice === 'default' ? null : {
              mode: form.consentLifecycleChoice,
              stallAfterMs: form.consentStallAfterMs,
            },
          }),
        },
      );
      if (!current()) return;
      setPayload(next);
      setForm(formFromPayload(next));
      setMessage('Supply-chain and consent settings saved. Generate a new release to apply them.');
      await onChanged?.();
    } catch (requestError) {
      if (!current()) return;
      setError(requestError instanceof Error ? requestError.message : 'Supply-chain settings could not be saved.');
    } finally {
      if (current()) setSaving(false);
    }
  }

  if (loading) return <div className="config-loading" role="status">Loading supply-chain and consent settings…</div>;

  if (!payload || !form) {
    return (
      <section className="supply-consent-page">
        <div className="supply-consent-heading">
          <div><span className="panel-kicker">OpenRTB and privacy testing</span><h2>Supply chain & consent</h2></div>
        </div>
        <div className="form-error config-error" role="alert">{error || 'Supply-chain settings could not be loaded.'}</div>
        <button className="button secondary" onClick={() => void load()} type="button">Retry</button>
      </section>
    );
  }

  return (
    <section className="supply-consent-page">
      <div className="supply-consent-heading">
        <div>
          <span className="panel-kicker">OpenRTB and privacy testing</span>
          <h2>Supply chain & consent</h2>
          <p>Manage the site-level SupplyChain object, CMP recovery, and a staging-only contextual test mode for sites without a CMP.</p>
        </div>
        <button className="button secondary" disabled={saving} onClick={() => void load()} type="button">Refresh</button>
      </div>

      {error ? <div className="form-error config-error" role="alert">{error}</div> : null}
      {message ? <div className="supply-consent-success" role="status">✓ {message}</div> : null}
      {payload.inheritedFromTemplate && !payload.integrations.schain.configured ? (
        <div className="supply-consent-info">
          The values below were read from the selected generator template. Save this page once to make SChain fully controlled by the dashboard.
        </div>
      ) : null}

      <article className="supply-consent-card">
        <div className="supply-consent-card-heading">
          <div>
            <span className="panel-kicker">OpenRTB SupplyChain</span>
            <h3>SChain configuration</h3>
            <p>ASI identifies the advertising system, SID identifies the seller account and HP indicates whether the node participates in payment.</p>
          </div>
          <label className="supply-consent-switch">
            <input
              checked={form.schainEnabled}
              onChange={(event) => setForm((current) => current ? { ...current, schainEnabled: event.target.checked } : current)}
              type="checkbox"
            />
            <span>{form.schainEnabled ? 'Enabled' : 'Disabled'}</span>
          </label>
        </div>

        <div className="supply-consent-basics">
          <label>
            <span>Version</span>
            <input
              onChange={(event) => setForm((current) => current ? { ...current, version: event.target.value } : current)}
              placeholder="1.0"
              value={form.version}
            />
          </label>
          <label>
            <span>Complete</span>
            <select
              onChange={(event) => setForm((current) => current ? { ...current, complete: event.target.value as '0' | '1' } : current)}
              value={form.complete}
            >
              <option value="1">1 · complete chain</option>
              <option value="0">0 · chain may be incomplete</option>
            </select>
          </label>
          <div className="supply-consent-summary">
            <strong>{activeNodes.length} node(s)</strong>
            <span>Nodes are sent through <code>ortb2.source.schain</code>.</span>
          </div>
        </div>

        <div className="schain-table-heading">
          <div><h4>Nodes</h4><p>ASI, SID and HP are the required fields.</p></div>
          <button
            className="button secondary"
            onClick={() => setForm((current) => current ? { ...current, nodes: [...current.nodes, emptyNode()] } : current)}
            type="button"
          >
            ＋ Node
          </button>
        </div>

        <div className="schain-node-list">
          {form.nodes.map((node, index) => (
            <div className="schain-node" key={node.id}>
              <div className="schain-node-number">{index + 1}</div>
              <label>
                <span>ASI</span>
                <input onChange={(event) => updateNode(node.id, { asi: event.target.value })} placeholder="seller.example" value={node.asi} />
              </label>
              <label>
                <span>SID</span>
                <input onChange={(event) => updateNode(node.id, { sid: event.target.value })} placeholder="seller-account-id" value={node.sid} />
              </label>
              <label>
                <span>HP</span>
                <select onChange={(event) => updateNode(node.id, { hp: event.target.value as '0' | '1' })} value={node.hp}>
                  <option value="1">1</option>
                  <option value="0">0</option>
                </select>
              </label>
              <label>
                <span>RID · optional</span>
                <input onChange={(event) => updateNode(node.id, { rid: event.target.value })} value={node.rid} />
              </label>
              <label>
                <span>Name · optional</span>
                <input onChange={(event) => updateNode(node.id, { name: event.target.value })} value={node.name} />
              </label>
              <label>
                <span>Domain · optional</span>
                <input onChange={(event) => updateNode(node.id, { domain: event.target.value })} value={node.domain} />
              </label>
              <button
                aria-label={`Remove SChain node ${index + 1}`}
                className="schain-remove"
                onClick={() => setForm((current) => current ? { ...current, nodes: current.nodes.filter((candidate) => candidate.id !== node.id) } : current)}
                type="button"
              >
                ×
              </button>
            </div>
          ))}
          {!form.nodes.length ? <div className="supply-consent-empty">No SChain nodes. Add a node or leave SChain disabled.</div> : null}
        </div>
      </article>

      <article className="supply-consent-card consent-test-card">
        <div className="supply-consent-card-heading">
          <div>
            <span className="panel-kicker">Consent behavior</span>
            <h3>CMP mode</h3>
            <p>Standard mode uses the CMP. Contextual test mode is only for controlled staging diagnostics.</p>
          </div>
        </div>

        <div className="consent-mode-options">
          <label className={form.consentMode === 'cmp' ? 'selected' : ''}>
            <input
              checked={form.consentMode === 'cmp'}
              name="consent-mode"
              onChange={() => setForm((current) => current ? { ...current, consentMode: 'cmp' } : current)}
              type="radio"
            />
            <span>
              <strong>Standard CMP</strong>
              <small>Wait for the configured CMP and keep the existing consent-management flow.</small>
            </span>
          </label>
          <label className={`contextual-test ${form.consentMode === 'contextual-test' ? 'selected' : ''}`}>
            <input
              checked={form.consentMode === 'contextual-test'}
              name="consent-mode"
              onChange={() => setForm((current) => current ? { ...current, consentMode: 'contextual-test' } : current)}
              type="radio"
            />
            <span>
              <strong>Contextual test without CMP</strong>
              <small>Bypasses the CMP wait, disables Prebid device access and user sync, and forces non-personalized GPT behavior.</small>
            </span>
          </label>
        </div>

        {form.consentMode === 'contextual-test' ? (
          <div className="consent-test-warning">
            <strong>Testing only · staging channel</strong>
            <span>This mode cannot be published to production. It helps confirm that Prebid can make contextual requests when a CMP is absent; bidder policies can still limit demand.</span>
          </div>
        ) : null}
      </article>

      <article className="supply-consent-card" aria-labelledby="cmp-recovery-title">
        <div className="supply-consent-card-heading">
          <div>
            <h3 id="cmp-recovery-title">CMP detection & recovery</h3>
            <p>HTML 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4 support the same saved settings for GAM / AdX with optional Prebid, CMP recovery, layout and article tag options. Scripts 3.39.0, 3.40.0 and 3.40.1 support GAM / AdX only. For React, keep an available script that supports your integration. Save your choice, then select the script before generating a new release.</p>
          </div>
        </div>
        {payload.consentLifecycleValidationIssue ? <p className="form-error" role="alert">{payload.consentLifecycleValidationIssue} Choose a recovery setting before saving.</p> : null}
        <div className="supply-consent-basics cmp-recovery-setting">
          <label>
            <span>When the CMP is unavailable</span>
            <select aria-describedby="cmp-recovery-help" disabled={saving} onChange={event => setForm(current => current ? {...current, consentLifecycleChoice:event.target.value as FormState['consentLifecycleChoice']} : current)} value={form.consentLifecycleChoice}>
              {form.consentLifecycleChoice === 'invalid' ? <option disabled value="invalid">Review saved setting</option> : null}
              <option value="default">Use selected script default</option>
              <option value="recover">Recover when safe</option>
              <option value="observe">Monitor and wait</option>
            </select>
          </label>
        </div>
        <p className="cmp-recovery-help" id="cmp-recovery-help">Recover when safe reconnects during supported CMP startup. Monitor and wait keeps the initial connection. Scripts 3.39.0, 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4 use recovery by default.</p>
        <p className="cmp-recovery-help">Load the CMP stub first, this wrapper next, and ad libraries after it to support safe startup recovery.</p>
        <p className="cmp-recovery-help">Both choices wait for the CMP’s actual decision. Loading after {form.consentStallAfterMs / 1000} seconds appears in diagnostics; an open banner means the user is still choosing. Later CMP replacements can require a page reload.</p>
      </article>

      <div className="supply-consent-actions">
        <button className="button secondary" disabled={saving} onClick={() => void load()} type="button">Reset</button>
        <button className="button primary" disabled={saving || form.consentLifecycleChoice === 'invalid'} onClick={() => void save()} type="button">
          {saving ? 'Saving…' : 'Save supply & consent'}
        </button>
      </div>
    </section>
  );
}
