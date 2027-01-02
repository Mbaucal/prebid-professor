import { useEffect, useId, useRef, useState } from 'react';
import { htmlDeliveryNote, isReactDivRuntime, isStickyTimerRuntime, isDualHtmlRuntime, publicRuntimeChoices, publicRuntimeHistory, runtimeIntegrationSuffix, runtimeLabel } from '../site-workspace/runtime-labels';
import { runtimeNotice, runtimeNoticeSuffix, runtimeNoticeText } from '../site-workspace/runtime-notices';
import { integrationRuntimeProfile } from '../../shared/integration-kit/profiles.mjs';
import '../site-workspace/runtime.css';

type Pin = { runtimeId: string; runtimeSha256: string; runtimeVersion: string; capabilities?: readonly string[] };
type Runtime = { version: string; channel?: string; pin: Pin };
type State = {
  revision: string; selected: Pin | null; enablePrebid: boolean; validationIssue: string | null;
  prebid: { status: string; message: string; setupComplete?: boolean };
  userSyncWarning?: string | null;
  refreshSummary?: {warnings: string[]};
  currentRuntime?: Runtime | null;
  runtimes: Runtime[];
  history: Array<{ version: string; title: string; date: string; codeSha256: string; changes: string[] }>;
};

function samePin(left: Pin | null, right: Pin | null) {
  return left === right || Boolean(left && right && left.runtimeSha256 === right.runtimeSha256 && left.runtimeVersion === right.runtimeVersion);
}

function pinKey(pin: Pin) {
  return `${pin.runtimeVersion}:${pin.runtimeSha256}`;
}

function currentRuntime(state: State) {
  const current = state.currentRuntime;
  if (!current?.pin || !current.version || current.pin.runtimeVersion !== current.version) return undefined;
  return state.runtimes.find(item => item.version === current.version && samePin(item.pin, current.pin));
}
type Props = {
  publisherId: string; endpoint?: string; onChanged?: () => void | Promise<void>;
  onOpenPrebid?: () => void; onContinue?: () => void;
  refreshKey?: number; onDirtyChange?: (dirty:boolean) => void; preserveChoicesOnReload?: boolean;
};

export default function ScriptSetupPanel(props: Props) {
  return <SetupEditor key={`${props.publisherId}:${props.endpoint ?? 'site'}`} {...props} />;
}

function SetupEditor({ publisherId, endpoint, onChanged, onOpenPrebid, onContinue, refreshKey=0, onDirtyChange, preserveChoicesOnReload=false }: Props) {
  const url = endpoint ?? `/api/publishers/${encodeURIComponent(publisherId)}/builtin-site-settings`;
  const [state, setState] = useState<State | null>(null);
  const [prebid, setPrebid] = useState(false);
  const [selection, setSelection] = useState<Pin | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const noticeId = useId();
  const deliveryId = useId();
  const summaryId = useId();
  const loaded=useRef(false);

  async function request(body?: unknown): Promise<State> {
    const response = await fetch(url, {
      method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json() as State & { error?: string };
    if (!response.ok) throw new Error(data.error || 'Script setup could not be loaded.');
    return data;
  }
  function accept(next: State,preserve=false) {
    loaded.current=true;
    setState(next); setPrebid(previous=>preserve?previous:next.enablePrebid);
    setSelection(previous=>preserve&&previous?previous:next.selected ?? currentRuntime(next)?.pin ?? null);
    setStale(false);
  }
  useEffect(() => {
    let active = true;
    setLoading(true);setError('');
    request().then(next => { if (active) accept(next,loaded.current); }).catch(e => { if (active) setError(e.message); }).finally(()=>{if(active)setLoading(false);});
    return () => { active = false; };
  }, [url,refreshKey]);
  const current = state ? currentRuntime(state) : undefined;
  const choices = state ? publicRuntimeChoices(state.runtimes) : [];
  const savedRuntime = state?.selected && state.runtimes.find(item => samePin(item.pin, state.selected));
  const savedEarlierBuild = Boolean(state?.selected && !choices.some(item => samePin(item.pin, state.selected)));
  const savedOption = state?.selected && savedEarlierBuild
    ? savedRuntime ?? { version: state.selected.runtimeVersion, pin: state.selected }
    : undefined;
  const versionOptions = savedOption ? [savedOption, ...choices] : choices;
  const selected = state?.runtimes.find(item => samePin(item.pin, selection));
  const integration = integrationRuntimeProfile(selection);
  const reactDivs = isReactDivRuntime(selection);
  const gamOnly = reactDivs || isStickyTimerRuntime(selection);
  const dualHtml = isDualHtmlRuntime(selection);
  const deliveryNote = state?.selected && !savedRuntime && samePin(selection,state.selected)
    ? state.validationIssue || 'This saved script version is unavailable for new packages. Choose an available version explicitly; existing packages remain available.'
    : htmlDeliveryNote(selection, prebid);
  const notice = runtimeNotice(selection);
  const unavailable = Boolean(state && !current);
  const isCurrent = Boolean(current && samePin(selection, current.pin));
  const earlierBuild = Boolean(selection && current && !isCurrent && runtimeLabel(selection.runtimeVersion) === runtimeLabel(current.version));
  const changedVersion = Boolean(state && !samePin(selection, state.selected));
  const blockedBuild = prebid && (gamOnly || (!dualHtml && (state?.prebid.status === 'missing' || state?.prebid.status === 'ambiguous')));
  const dirty = state && (prebid !== state.enablePrebid || changedVersion);
  useEffect(()=>{onDirtyChange?.(Boolean(dirty||busy||stale||loading||!state));},[dirty,busy,stale,loading,state,onDirtyChange]);
  async function save() {
    if (!state || !selected || unavailable || busy || blockedBuild) return;
    setBusy(true); setError(''); setMessage('');
    try {
      // Older servers may omit channel even for numeric preview versions.
      const allowPreview = selected.channel !== 'stable';
      await request({ action: 'setup', revision: state.revision, runtime: selected.pin, allowPreview, enablePrebid: prebid });
      const next = await request();
      accept(next);
      setMessage(next.validationIssue ? 'Script setup saved. Review the configuration issue before generating.'
        : next.enablePrebid && next.prebid.setupComplete === false
          ? 'Script setup saved. Complete your Prebid setup, then generate your script.'
          : 'Script setup saved. You can now generate your script.');
      await onChanged?.();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save script setup.'); setStale(true); }
    finally { setBusy(false); }
  }
  async function reload() {
    setBusy(true); setError(''); setMessage('');
    try { accept(await request(),preserveChoicesOnReload);if(preserveChoicesOnReload){setMessage('Saved setup reloaded. Your requested script version and mode are kept; review them before saving.');await onChanged?.();} } catch (e) { setError(e instanceof Error ? e.message : 'Could not reload.'); }
    finally { setBusy(false); }
  }
  return <section className="site-runtime-panel script-setup" aria-label="Script setup">
    <span className="script-setup-kicker">1. Choose your script</span>
    <h2>Script setup</h2>
    <p>Choose your script version and how ads are requested. Tessera uses your saved site settings.</p>
    {error ? <p role="alert" className="runtime-error">{error}</p> : null}
    {message ? <p role="status" className="runtime-message">{message}</p> : null}
    {!state && !error ? <p>Loading script setup…</p> : null}
    {state ? <>
      {unavailable ? <p role="alert" className="runtime-error">The current script version is unavailable. Reload script setup before saving.</p> : null}
      <div className="script-mode-options" role="radiogroup" aria-label="Script mode">
        <label className={!prebid ? 'selected' : ''}>
          <input type="radio" name={`script-mode-${publisherId}`} checked={!prebid} disabled={busy} onChange={() => setPrebid(false)} />
          <span><strong>GAM / AdX only</strong><span>Google ads, responsive sizes, lazy loading and refresh. No Prebid file needed.</span></span>
        </label>
        <label className={prebid ? 'selected' : ''}>
          <input type="radio" name={`script-mode-${publisherId}`} checked={prebid} disabled={busy} onChange={() => setPrebid(true)} />
          <span><strong>GAM + Prebid</strong><span>Google ads plus your configured bidders. Requires a Prebid.js build.</span></span>
        </label>
      </div>
      <label>Script version
        <select aria-label="Script version" aria-describedby={[summaryId, notice && noticeId, deliveryNote && deliveryId].filter(Boolean).join(' ')} value={selection ? pinKey(selection) : ''} disabled={busy || stale || unavailable} onChange={event => {
          const next = versionOptions.find(item => pinKey(item.pin) === event.target.value);
          if (next) { setSelection(next.pin); setMessage(''); }
        }}>
          {!selection ? <option value="">Unavailable</option> : null}
          {/* Keep the closed select legible on phones. The linked summary always includes preview and saved status. */}
          {versionOptions.map(item => {
            const selectedHere = samePin(item.pin, selection);
            const preview = item.channel === 'preview';
            const namedPreview = item.version === '3.41.4-preview.2' || item.version === '3.41.4-preview.3' || item.version === '3.41.4-preview.4';
            const shortLabel = selectedHere && (preview || runtimeNotice(item.pin) || deliveryNote);
            return <option key={pinKey(item.pin)} value={pinKey(item.pin)} disabled={item === savedOption && !savedRuntime}>
              {runtimeLabel(item.version)}{runtimeIntegrationSuffix(item.pin, selectedHere)}{preview && !namedPreview ? ' · Preview' : ''}{runtimeNoticeSuffix(item.pin)}{samePin(item.pin, current?.pin ?? null) ? ' · Current version' : item === savedOption ? savedRuntime ? ' · Saved earlier build' : ' · Saved version unavailable' : samePin(item.pin, state.selected) && !shortLabel ? ' · Saved version' : ''}
            </option>;
          })}
        </select>
      </label>
      <div className="script-version-summary">
        <span id={summaryId}>Script version <strong>{selection ? runtimeLabel(selected?.version ?? selection.runtimeVersion) : 'Unavailable'}</strong>{runtimeIntegrationSuffix(selection)}{selected?.channel === 'preview' && selection?.runtimeVersion !== '3.41.4-preview.2' && selection?.runtimeVersion !== '3.41.4-preview.3' && selection?.runtimeVersion !== '3.41.4-preview.4' ? ' · Preview' : ''}{!selection ? '' : !state.selected && isCurrent ? ' · Current version for new scripts' : changedVersion ? ' · Unsaved version change' : isCurrent ? ' · Current version' : earlierBuild ? ' · Saved earlier build' : ' · Saved version'}</span>
        {current && !isCurrent ? <button type="button" disabled={busy || stale} onClick={() => { setSelection(current.pin); setMessage(''); }}>Use stable version {runtimeLabel(current.version)}</button> : null}
      </div>
      {current && !isCurrent ? <p className="script-prebid-note">Preview versions require an explicit choice from Script version. The stable-version button selects {runtimeLabel(current.version)}.</p> : null}
      {selected?.channel === 'preview' ? <p className="script-prebid-note" role="note">Preview version selected. Save explicitly and verify a generated package on TEST before using it on a live site.</p> : null}
      {deliveryNote ? <p id={deliveryId} className={gamOnly && prebid ? 'runtime-error' : 'script-prebid-note'} role="note">{deliveryNote}</p> : null}
      {integration ? <p className="script-prebid-note" role="note">
        {integration.demand === 'gam' ? 'HTML and React display pilot. Choose GAM / AdX only and ordinary display positions. Prebid and special formats are outside this pilot.' : 'HTML and React with the full ad wrapper. GAM / AdX works on its own; Prebid, Sticky and other supported formats are available when configured.'} Use the supplied integration kit; replacing an earlier ads.js alone is not sufficient.
      </p> : null}
      {/* Described by the select, so screen readers hear the warning with the version, not only when reading the page. */}
      {notice ? <p id={noticeId} className="script-prebid-note" role="note">{runtimeNoticeText(notice, choices, current)}</p> : null}
      <p className="script-prebid-note">Changing the script version keeps your ad units, size maps, bidders and other site settings. Save the setup, then generate a new package to apply it.</p>
      {selected?.pin.capabilities?.includes('consent-readiness') ? <p className="script-prebid-note">
        Waits for your CMP decision before requesting ads.{prebid && !gamOnly ? ' If Prebid fails to load, Google ads are requested only after consent is resolved.' : ''}
      </p> : null}
      {deliveryNote ? null : selected?.pin.capabilities?.includes('country-rules') ? <p className="script-prebid-note">Country detection supplies geo_country to GAM and to conditional size-map and slot rules. Only positions with a country condition wait for the result, for up to 1.5 seconds. Other positions continue normally. Unknown country follows the saved rules; the Only Serbia preset keeps the position off when country is unknown. Consent requirements stay the same.</p> : selected?.pin.capabilities?.includes('country-signal') ? <p className="script-prebid-note">Country detection runs in the background once per page. If the country is unavailable, ads continue normally. The country is available for diagnostics; it does not change consent or ad delivery.</p> : null}
      {selected?.pin.capabilities?.includes('gam-request-reporting') ? <p className="script-prebid-note">
        GAM reporting: refresh count, bucket, interval and policy. {reactDivs ? 'The first request for a renewed position uses refresh_policy=user_action.' : prebid && !gamOnly ? 'Also includes current-auction bid counts and timeout.' : 'No Prebid auction values are sent in GAM / AdX only mode.'} Key definitions are included in the downloaded package. Enable key-value reporting in GAM to use them in reports.
      </p> : null}
      {prebid && !gamOnly ? <div className={blockedBuild ? 'runtime-error' : 'script-prebid-note'}>
        <p>{state.prebid.status === 'off'
          ? dualHtml ? 'You can save Prebid as enabled now. Choose a build and configure bidders before generating.' : 'Select a current Prebid.js build before enabling bidders.'
          : state.prebid.message}</p>
        {onOpenPrebid ? <button type="button" onClick={onOpenPrebid}>Open Prebid.js</button> : null}
      </div> : null}
      {state.validationIssue && state.validationIssue !== deliveryNote && !dirty ? <p className="runtime-error">{state.validationIssue}</p> : null}
      {prebid && !gamOnly && state.userSyncWarning ? <p role="status" className="script-prebid-note">{state.userSyncWarning}</p> : null}
      {state.refreshSummary?.warnings.map(warning => <p role="status" className="script-prebid-note" key={warning}>{warning}</p>)}
      <div className="runtime-actions">
        <button type="button" disabled={busy || stale || unavailable || !selected || blockedBuild || (!dirty && !state.validationIssue)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save script setup'}</button>
        {onContinue && state.selected && !dirty && !state.validationIssue && (!state.enablePrebid || state.prebid.setupComplete !== false) ? <button type="button" disabled={busy || unavailable} onClick={onContinue}>Continue to Generate</button> : null}
        {stale || error || unavailable ? <button type="button" disabled={busy} onClick={() => void reload()}>Reload script setup</button> : null}
      </div>
      <p className="script-setup-footnote">Applies to your next generated script. Existing settings, generated packages and published versions are kept.</p>
      <details className="script-history"><summary>Version history</summary>
        {publicRuntimeHistory(state.history).map(item => <article className="runtime-release" key={item.codeSha256}><strong>{runtimeLabel(item.version)}{item.version === '3.41.4-preview.4' ? ' · Preview4' : item.version === '3.41.4-preview.3' ? ' · Preview3' : item.version === '3.41.4-preview.2' ? ' · Preview2' : ''} · {item.date}</strong><p>{item.title}</p><ul>{item.changes.map(change => <li key={change}>{change}</li>)}</ul></article>)}
      </details>
    </> : error ? <button disabled={busy} onClick={() => void reload()}>Reload script setup</button> : null}
  </section>;
}
