import {mergeRefresh, intervalText, scopeName, positionIntervalMismatches, refreshFallbacks, usesGlobalMinSeconds} from '../refresh-inheritance.ts';

const parseRule = value => {try {return typeof value === 'string' ? JSON.parse(value) : value;} catch {return {};}};
/** Describe the selected compiler input, not the editable UI defaults. No writes.
 * `basicRules` are the saved Unit rules rows, used to explain intervals the script does not use. */
export function refreshSummary(input, units, runtime, basicRules = []) {
  const warnings = [];
  if (!input) return {units: [], warnings};
  const rules = Object.assign(Object.create(null), input.core.adUnitRules);
  const blocked = [];
  const selected = ([id, version]) => (runtime?.runtimeId ?? runtime?.id) === id && (runtime?.runtimeVersion ?? runtime?.version) === version;
  // 3.16.2 checks a position without its own saved percentage against the
  // script's inherited threshold (Default refresh, else ATF refresh, else 50%).
  const inheritedViewPct = (selected(['ad-runtime-3.41.4-preview.4', '3.41.4-preview.4']) || selected(['ad-runtime-3.41.4-preview.3', '3.41.4-preview.3']) || selected(['ad-runtime-3.41.4-preview.2', '3.41.4-preview.2']) || selected(['ad-runtime-3.41.4', '3.41.4']) || selected(['ad-runtime-3.41.3', '3.41.3']) || selected(['ad-runtime-3.41.2', '3.41.2']) || selected(['ad-runtime-3.41.1', '3.41.1']) || selected(['ad-runtime-3.41.0', '3.41.0']) || selected(['ad-runtime-3.40.1', '3.40.1']) || selected(['ad-runtime-3.40.0', '3.40.0']) || selected(['ad-runtime-3.39.0', '3.39.0']) || selected(['ad-runtime-3.38.0', '3.38.0']) || selected(['ad-runtime-3.38.1', '3.38.1']) || selected(['ad-runtime-3.38.2', '3.38.2']) || selected(['tessera-3.23.0', '3.23.0']) || selected(['ad-runtime-3.35.4', '3.35.4']) || selected(['ad-runtime-3.35.3', '3.35.3']) || selected(['ad-runtime-3.35.2', '3.35.2']) || selected(['ad-runtime-3.35.1', '3.35.1']) || selected(['ad-runtime-3.35.0', '3.35.0']) || selected(['ad-runtime-3.33.0', '3.33.0']) || selected(['ad-runtime-3.32.0', '3.32.0']) || selected(['ad-runtime-3.31.0', '3.31.0']) || selected(['ad-runtime-3.30.4', '3.30.4']) || selected(['ad-runtime-3.30.3', '3.30.3']) || selected(['ad-runtime-3.30.2', '3.30.2']) || selected(['ad-runtime-3.30.1', '3.30.1']) || selected(['ad-runtime-3.30.0', '3.30.0']) || selected(['tessera-3.29.0', '3.29.0']) || selected(['tessera-3.28.0', '3.28.0']) || selected(['tessera-3.27.0', '3.27.0']) || selected(['tessera-3.26.0', '3.26.0']) || selected(['tessera-3.25.1', '3.25.1']) || selected(['tessera-3.25.0', '3.25.0']) || selected(['tessera-3.24.0', '3.24.0']) || selected(['tessera-3.22.2', '3.22.2']) || selected(['tessera-3.22.1', '3.22.1']) || selected(['tessera-3.22.0', '3.22.0']) || selected(['tessera-3.21.2', '3.21.2']) || selected(['tessera-3.21.1', '3.21.1']) || selected(['tessera-3.21.0', '3.21.0']) || selected(['tessera-3.20.1', '3.20.1']) || selected(['tessera-3.20.0', '3.20.0']) || selected(['tessera-3.19.1', '3.19.1']) || selected(['tessera-3.19.0', '3.19.0']) || selected(['tessera-3.18.0', '3.18.0']) || selected(['tessera-3.16.2', '3.16.2']) || selected(['tessera-3.17.0', '3.17.0'])) ? Number(input.core.globalRefresh.minViewPct ?? 50) : null;
  const inheritedNote = input.core.globalRefresh.minViewPct == null ? `its default ${inheritedViewPct}%`
    : `the ${inheritedViewPct}% saved in the ${rules.__DEFAULT__?.refresh != null ? 'Default' : 'ATF'} refresh rule`;
  // Version-pin capabilities are a frozen schema; the newly registered source
  // implements this behavior without changing historical descriptor validation.
  const hasWallClockGap = usesGlobalMinSeconds(runtime);
  // A position no scope gives an interval refreshes at the compiled fallback: from 3.16.1 the
  // global minimum time, before it the global minimum wall-clock gap, else the dwell time. On
  // an ATF-only site that is the ATF refresh, so a BTF position runs at the ATF interval.
  const fallbackSeconds = refreshFallbacks(input.core.globalRefresh, hasWallClockGap).minSeconds;
  const notes = Object.create(null);
  // Sentences a row keeps when an interval note replaces its first one.
  const extra = Object.create(null);
  const rows = units.map(unit => {
    const group = unit.type === 'ATF' ? '__ATF__' : '__BTF__';
    const scopes = [rules.__DEFAULT__, rules[group], rules[unit.code]].filter(Boolean);
    // Deep merge like the generated scheduler: an inherited schedule is not dropped by a child override.
    const refresh = mergeRefresh({enabled: true, minSeconds: fallbackSeconds, minViewPct: 50}, ...scopes.map(scope => scope.refresh));
    let timeout = unit.type === 'ATF' ? input.core.atfTimeout : input.core.btfTimeout;
    for (const scope of scopes) if (scope.timeout !== undefined) timeout = scope.timeout;
    const result = (label, detail, enabled) => ({code: unit.code, label, detail, enabled, timeout});
    if (!unit.enabled || unit.type === 'DRAFT') return result('Disabled', 'This ad unit is disabled or a draft.', false);
    if (input.overlay?.code === unit.code) return result('Disabled', 'TakeOver uses its own display frequency.', false);
    if (input.outstream?.disabledRefreshCodes?.includes(unit.code)) return result('Disabled', 'Automatic refresh is disabled for this video-enabled position.', false);
    if (!refresh.enabled) return result('Disabled', 'Disabled by the resolved refresh rule.', false);
    // Same whole-rule merge as the generated getAdUnitRuntimeRule, without the editor baseline.
    const own = mergeRefresh(...scopes).refresh?.minViewPct;
    const viewPct = inheritedViewPct == null ? refresh.minViewPct : own == null ? inheritedViewPct : Number(own);
    if (inheritedViewPct != null && own == null) notes[unit.code] = ` No in-view percentage is saved for this position in Default, group or ad unit settings, so the script checks ${inheritedNote} at refresh time.`;
    if (input.options.sticky.bottomAdUnitId === unit.code) {
      // 3.16.2 also applies the percentage to a filled Sticky (an empty one keeps retrying).
      // Its timer only ticks while more than half of the Sticky is in view, so a lower
      // percentage never decides.
      if (inheritedViewPct == null) return result('Sticky timer', 'Uses the selected script’s separate Sticky refresh timer.', true);
      extra[unit.code] = viewPct > 50 ? ` A filled Sticky refreshes only while at least ${viewPct}% of it is in view.`
        : ` A filled Sticky refreshes only while more than half of it is in view; that check is stricter than the ${viewPct}% this position resolves to.`;
      return result(viewPct > 50 ? `Sticky timer · ${viewPct}%` : 'Sticky timer · over 50%', `Uses the selected script’s separate Sticky refresh timer.${extra[unit.code]}${notes[unit.code] ?? ''}`, true);
    }
    if (input.core.globalRefresh.enabled === false) {
      blocked.push(unit.code);
      return result('Disabled', 'The selected script’s global refresh switch is off; this position’s enabled refresh rule is not applied.', false);
    }
    const schedule = refresh.schedule;
    // 3.16.2 applies the percentage to every content schedule, so it is shown for all of them.
    const shown = inheritedViewPct == null ? '' : ` · ${viewPct}%`;
    const label = schedule?.mode === 'sequence' ? `Sequence schedule${shown}` : schedule?.mode === 'percentage' ? `Growing interval${shown}` : `${intervalText(refresh)} · ${viewPct}%`;
    if (inheritedViewPct != null && viewPct === 0) {
      // 0% skips the check when a refresh is due, but the dwell timer still waits for the
      // script's device entry percentage before it counts (getEntryPct in 3.16.2).
      const desktop = inheritedViewPct || 50, mobile = inheritedViewPct || 40;
      extra[unit.code] = ` With 0% the script does not check visibility when a refresh is due, but its dwell timer starts counting only once ${desktop === mobile ? `${desktop}% of the position is in view on desktop and mobile` : `${desktop}% of the position is in view on desktop and ${mobile}% on mobile`}.`;
    }
    return result(label, `Resolved from the selected script’s Default, group and ad unit settings.${extra[unit.code] ?? ''}${notes[unit.code] ?? ''}`, true);
  });
  if (blocked.length) warnings.push(`Refresh is disabled by this script’s global switch for: ${blocked.join(', ')}. Enable Default refresh in Refresh schedules and disable the groups or positions that should not refresh, or choose a script version that supports independent position rules.`);
  if (!hasWallClockGap) {
    const gaps = Object.entries(rules).filter(([, rule]) => Number(rule?.refresh?.minGapSeconds) > 0).map(([key]) => key);
    if (gaps.length) warnings.push(`Minimum wall-clock gap is saved for: ${gaps.join(', ')}, but this script version does not enforce it. Choose a script version with wall-clock gap support before relying on this setting.`);
  }
  // An inherited Refresh schedule can replace a Unit rules interval: base-rule
  // group presets usually just follow the site schedule, while data saved before
  // exact intervals were kept can disagree. Only positions whose refresh the
  // script actually applies are checked; data is unchanged.
  const basic = Object.fromEntries(basicRules.map(row => [row.rule_key, parseRule(row.rule_json)]));
  const types = Object.fromEntries(units.map(unit => [unit.code, unit.type]));
  // Sticky follows inherited schedules from 3.16.1, the release that added wall-clock
  // gaps; older scripts time it from its own rule's minimum time instead.
  const applied = rows.filter(row => row.enabled && !(row.code === input.options.sticky.bottomAdUnitId && !hasWallClockGap)).map(row => row.code);
  const unused = positionIntervalMismatches(rules, basic, types, applied);
  for (const item of unused) {
    const row = rows.find(candidate => candidate.code === item.code);
    row.detail = `Uses ${item.source} (${item.used}); the ${item.savedSeconds}s interval saved for ${scopeName(item.key)} in Unit rules is not used.${extra[item.code] ?? ''}${notes[item.code] ?? ''}`;
  }
  // A position's own refresh override is an explicit choice, so a mismatch there is reported.
  const exact = unused.filter(item => item.key === item.code);
  const inherited = exact.some(item => item.source.startsWith('the inherited'));
  if (exact.length) warnings.push(`The refresh interval saved in Unit rules is not used for: ${exact.map(item => `${item.code} (${item.savedSeconds}s; the script uses ${item.source}: ${item.used})`).join(', ')}. ${inherited ? 'If the inherited schedule is intended, remove the refresh override from that rule in Unit rules. ' : ''}To use the saved interval, edit and save the rule in Unit rules, or set “Same every time” for it in Refresh schedules.`);
  return {units: rows, warnings};
}
