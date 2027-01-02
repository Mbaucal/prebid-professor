import { integrationRuntimeProfile } from '../../shared/integration-kit/profiles.mjs';

// Public labels only. Stored version identities, hashes and release files stay exact.
export function runtimeLabel(version: unknown) {
  if (typeof version !== 'string' || !version.trim()) return 'Invalid saved version';
  const value = version.trim();
  if (value === '3.41.4-preview.2' || value === '3.41.4-preview.3' || value === '3.41.4-preview.4') return '3.41.4';
  return /^(\d+\.\d+\.\d+)-(?:tessera|revenue)\.preview\.\d+$/.exec(value)?.[1] ?? value;
}

// A/B source lists do not also render the Script setup integration suffix.
export function runtimeVersionDisplay(version: unknown) {
  return runtimeLabel(version) + (version === '3.41.4-preview.4' ? ' Preview4' : version === '3.41.4-preview.3' ? ' Preview3' : version === '3.41.4-preview.2' ? ' Preview2' : '');
}

export function abReportingKey(loaderVersion: unknown) {
  return ['1.2.0','1.3.0','1.4.0','1.4.1','1.5.0','1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.10','1.7.11'].includes(String(loaderVersion)) ? 'VersionId' : 'TestId';
}

export function isHtmlWithoutCountryVersion(version: unknown) {
  return version === '3.30.1' || version === '3.30.2' || version === '3.30.3' || version === '3.30.4' || version === '3.37.0' || version === '3.37.1' || version === '3.37.2' || version === '3.37.3' || version === '3.37.4';
}

function htmlWithoutCountryVersion(pin: unknown) {
  if (typeof pin !== 'object' || !pin || !('runtimeVersion' in pin) || !('runtimeId' in pin)) return null;
  const { runtimeVersion, runtimeId } = pin;
  return isHtmlWithoutCountryVersion(runtimeVersion) && runtimeId === `ad-runtime-${runtimeVersion}` ? runtimeVersion : null;
}

export function isReactDivRuntime(pin: unknown) {
  return htmlWithoutCountryVersion(pin) === '3.30.4';
}

function isPublisherCompatibilityRuntime(pin: unknown) {
  return typeof pin === 'object' && pin !== null && 'runtimeId' in pin && 'runtimeVersion' in pin
    && ((pin.runtimeId === 'ad-runtime-3.37.0' && pin.runtimeVersion === '3.37.0')
      || (pin.runtimeId === 'ad-runtime-3.37.1' && pin.runtimeVersion === '3.37.1')
      || (pin.runtimeId === 'ad-runtime-3.37.2' && pin.runtimeVersion === '3.37.2')
      || (pin.runtimeId === 'ad-runtime-3.37.3' && pin.runtimeVersion === '3.37.3'));
}

export function isStickyTimerRuntime(pin: unknown) {
  return typeof pin === 'object' && pin !== null && 'runtimeId' in pin && 'runtimeVersion' in pin
    && pin.runtimeId === 'ad-runtime-3.40.1' && pin.runtimeVersion === '3.40.1';
}

export function isDualHtmlRuntime(pin: unknown) {
  return typeof pin === 'object' && pin !== null && 'runtimeId' in pin && 'runtimeVersion' in pin
    && ['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'].includes(String(pin.runtimeVersion)) && pin.runtimeId === `ad-runtime-${pin.runtimeVersion}`;
}

export function runtimeIntegrationSuffix(pin: unknown, compact = false) {
  if (isDualHtmlRuntime(pin) && typeof pin === 'object' && pin && 'runtimeVersion' in pin && pin.runtimeVersion === '3.41.4-preview.4') return compact ? ' · HTML · Preview4' : ' · HTML · Preview4 · GPT targeting';
  if (isDualHtmlRuntime(pin) && typeof pin === 'object' && pin && 'runtimeVersion' in pin && pin.runtimeVersion === '3.41.4-preview.3') return compact ? ' · HTML · Preview3' : ' · HTML · Preview3 · Sticky refresh fix';
  if (isDualHtmlRuntime(pin) && typeof pin === 'object' && pin && 'runtimeVersion' in pin && pin.runtimeVersion === '3.41.4-preview.2') return ' · HTML · Preview2';
  if (isDualHtmlRuntime(pin)) return ' · HTML';
  if (isStickyTimerRuntime(pin)) return compact ? ' · Revenue optimization' : ' · Revenue optimization · Sticky timer fix · GAM only';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin && pin.runtimeId === 'ad-runtime-3.40.0' && pin.runtimeVersion === '3.40.0') return compact ? ' · Revenue optimization' : ' · Revenue optimization · GAM only';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin && pin.runtimeId === 'ad-runtime-3.39.0' && pin.runtimeVersion === '3.39.0') return compact ? ' · Branding, tags & CMP' : ' · Branding, tags & CMP · GAM only';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin
    && pin.runtimeId === 'ad-runtime-3.38.0' && pin.runtimeVersion === '3.38.0') return compact ? ' · CMP recovery' : ' · CMP recovery · GAM only';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin
    && pin.runtimeId === 'ad-runtime-3.38.1' && pin.runtimeVersion === '3.38.1') return compact ? ' · CMP recovery' : ' · CMP recovery · HTML + React';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin
    && pin.runtimeId === 'ad-runtime-3.38.2' && pin.runtimeVersion === '3.38.2') return compact ? ' · CMP recovery' : ' · CMP recovery · Standard HTML';
  if (htmlWithoutCountryVersion(pin) === '3.37.4') return compact ? ' · Container recovery' : ' · Container recovery · GAM only';
  if (isPublisherCompatibilityRuntime(pin)) return compact ? ' · Publisher integration' : ' · Publisher integration · GAM only';
  const version = htmlWithoutCountryVersion(pin);
  if (version === '3.30.4') return compact ? ' · React · HTML divs' : ' · React · HTML divs · GAM only · No GEO';
  if ((version === '3.30.2' || version === '3.30.3') && !compact) return ' · HTML · No GEO · Modular';
  if (version) return ' · HTML · No GEO';
  return integrationRuntimeProfile(pin) ? ' · HTML + React' : '';
}

export function htmlDeliveryNote(pin: unknown, prebid: boolean) {
  if (isDualHtmlRuntime(pin)) return prebid
    ? 'Keep your saved HTML inventory and settings. Host the generated prebid.js next to your chosen ads.js or ads.min.js; the wrapper loads that verified file. When installing the new package, replace the older wrapper and remove any separate prebid.js script tag to avoid loading two SDKs. Complete bidder and build setup before generating.'
    : 'Uses your saved GAM inventory, layout, tags, CMP and refresh settings. Prebid preferences remain saved for later; this package loads no Prebid file and waits for no auction. When installing it, replace the older wrapper and remove any separate prebid.js script tag.';
  if (isStickyTimerRuntime(pin)) return (prebid ? 'Switch to GAM / AdX only before saving. ' : '')
    + 'When refresh is off for all standard ad units, the Sticky timer now counts only time in the foreground. All 3.40.0 revenue settings remain available.';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin && pin.runtimeId === 'ad-runtime-3.40.0' && pin.runtimeVersion === '3.40.0') return (prebid ? 'Switch to GAM / AdX only before generating. ' : '') + 'Recheck automatic refresh before sending. Configure grouping time, device loading distances, exclusions and local diagnostics. Includes layout, tags and safe CMP recovery.';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin && pin.runtimeId === 'ad-runtime-3.39.0' && pin.runtimeVersion === '3.39.0') return (prebid ? 'Switch to GAM / AdX only before generating. ' : '') + 'Choose per-position centering and fixed-parent recovery under Container layout, and article tag values under Publisher integration. This Preview also includes CMP detection and safe recovery. Save your settings and explicitly generate a new package; previous packages and active site scripts stay unchanged.';
  if (typeof pin === 'object' && pin && 'runtimeId' in pin && 'runtimeVersion' in pin
    && ['3.38.0','3.38.1','3.38.2'].includes(String(pin.runtimeVersion)) && pin.runtimeId === `ad-runtime-${pin.runtimeVersion}`) return 'CMP detection and safe recovery are available for every publisher. Choose recovery behavior under Supply chain & consent. A pending decision keeps ads waiting; replacing the CMP after ad libraries start requires a page reload. Select this preview explicitly and verify the generated package on TEST.';
  if (htmlWithoutCountryVersion(pin) === '3.37.4') return (prebid ? 'Switch to GAM / AdX only before generating this version. ' : '') + 'Recover existing ad containers on any publisher. Optional layout rules are off by default under Sticky & floors → Container layout; selecting this version does not copy older layout adjustments. Keep GPT and the approved CMP in place and verify the package on TEST.';
  if (isPublisherCompatibilityRuntime(pin)) return (prebid ? 'Switch to GAM / AdX only before generating this version. ' : '')
    + 'Publisher integration uses existing HTML containers and the saved GAM mapping. Enable compatibility options under Sticky & floors → Publisher integration. Select this preview explicitly and verify the generated package on TEST.';
  const version = htmlWithoutCountryVersion(pin);
  if (!version) return '';
  if (version === '3.30.4') {
    const mode = prebid
      ? 'Switch to GAM / AdX only or choose another version to use Prebid.'
      : 'Use standard display slots with stable, unique IDs.';
    return `${mode} React can render ordinary HTML divs. The script automatically detects added, removed and replaced containers. Keep Google Publisher Tag (GPT) and your CMP in place. No React component kit or GEO lookup is required.`;
  }
  const build = version === '3.30.2' || version === '3.30.3'
    ? 'The modular build automatically omits code for unused formats such as TakeOver. '
    : '';
  const mode = prebid
    ? 'Prebid requires Prebid.js with the currency module and an external exchange rate feed.'
    : 'In GAM / AdX only mode, ads.js loads no extra scripts or currency feed.';
  return `${build}This HTML version skips country lookup and omits geo_country. Choose a different version if you need country rules. ${mode} Keep Google Publisher Tag (GPT) and your CMP in place.`;
}

// Offer supported numeric releases without relabeling a development generator.
// A saved earlier build is handled separately by the UI and keeps its exact pin.
export function publicRuntimeChoices<T extends { version: string; channel?: string }>(runtimes: readonly T[]): T[] {
  const releases = new Map<string, T>();
  for (const runtime of runtimes) {
    if (!/^\d+\.\d+\.\d+$/.test(runtime.version) && runtime.version !== '3.41.4-preview.2' && runtime.version !== '3.41.4-preview.3' && runtime.version !== '3.41.4-preview.4') continue;
    const previous = releases.get(runtime.version);
    if (!previous || (runtime.channel === 'stable' && previous.channel !== 'stable')) {
      releases.set(runtime.version, runtime);
    }
  }
  return [...releases.values()].sort((left, right) => {
    const a = runtimeLabel(left.version).split('.').map(Number);
    const b = runtimeLabel(right.version).split('.').map(Number);
    // Order named previews newest first, ahead of the numeric release.
    const preview = (version: string) => version === '3.41.4-preview.4' ? 3 : version === '3.41.4-preview.3' ? 2 : version === '3.41.4-preview.2' ? 1 : 0;
    return b[0] - a[0] || b[1] - a[1] || b[2] - a[2] || preview(right.version) - preview(left.version);
  });
}

// Keep one public entry per release, preferring its stable notes over earlier builds.
// Return original records without changing the code-owned history or saved pins.
export function publicRuntimeHistory<T extends { version: string }>(history: readonly T[]): T[] {
  const entries: T[] = [];
  const versions = new Map<string, number>();
  for (const entry of history) {
    const label = entry.version === '3.41.4-preview.2' || entry.version === '3.41.4-preview.3' || entry.version === '3.41.4-preview.4' ? entry.version : runtimeLabel(entry.version);
    const previous = /^\d+\.\d+\.\d+$/.test(label) ? versions.get(label) : undefined;
    if (previous === undefined) {
      versions.set(label, entries.length);
      entries.push(entry);
    } else if (entry.version === label && entries[previous].version !== label) {
      entries[previous] = entry;
    }
  }
  return entries;
}

// Server-provided version labels as one choice: "3.22.2 (Preview) or 3.26.0 (Preview)".
export function versionChoice(labels: readonly string[], word = 'or') {
  return labels.length < 2 ? labels[0] ?? '' : `${labels.slice(0, -1).join(', ')} ${word} ${labels.at(-1)}`;
}
