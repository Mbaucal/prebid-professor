"""Clock ownership and bounded, read-only evidence for the GAM browser driver."""
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from time import monotonic


# Python Playwright takes datetime or seconds, whereas the original value was
# a JavaScript millisecond timestamp. Start paused before any application code:
# auto realtime and manual run_for must not race each other's clock targets.
CLOCK_START = datetime.fromtimestamp(1790164800, tz=timezone.utc)
CLOCK_EPOCH_MS = 1790164800000


def install_clock(page):
    page.clock.install(time=CLOCK_START - timedelta(seconds=1))
    page.clock.pause_at(CLOCK_START)
    observed = page.evaluate("Date.now()")
    if observed != CLOCK_EPOCH_MS:
        raise AssertionError(f"Wrong paused clock epoch: {observed}; expected {CLOCK_EPOCH_MS}")


TRACE_HOOK = r"""(() => {
  const events = [], limit = 256;
  let omitted = 0;
  const push = (kind, fields = {}) => {
    if (events.length >= limit) { omitted++; return; }
    events.push({kind, at: Date.now(), virtualMs: performance.now(),
      scrollY, visibility: document.visibilityState, focus: document.hasFocus(), ...fields});
  };
  for (const kind of ['blur', 'focus', 'scroll'])
    window.addEventListener(kind, () => push(kind), {passive: true});
  document.addEventListener('visibilitychange', () => push('visibilitychange'));
  for (const kind of ['slotRequested', 'slotRenderEnded', 'slotVisibilityChanged'])
    __testAds.service.addEventListener(kind, event => push(kind, {
      id: event.slot && event.slot.id, viewPct: event.inViewPercentage,
      isEmpty: event.isEmpty
    }));
  window.__reportingDriverTrace = {events, omitted: () => omitted};
})();"""

SNAPSHOT = r"""() => {
  let report = {};
  // The existing public read-only debugger logs its result. Suppress only that
  // synchronous diagnostic read, restoring both methods before application work.
  const log = console.log, table = console.table;
  try {
    console.log = console.table = () => {};
    if (window.adopsDebug) report = adopsDebug.slot('Billboard');
  } finally { console.log = log; console.table = table; }
  const state = report.state || {};
  const node = document.getElementById('Billboard');
  const rect = node && node.getBoundingClientRect();
  return {at: Date.now(), virtualMs: performance.now(),
    visibility: document.visibilityState, hidden: document.hidden,
    focus: document.hasFocus(), scrollY, viewPct: report.viewPctNow,
    rect: rect ? {top: rect.top, bottom: rect.bottom, height: rect.height, width: rect.width} : null,
    dwell: {observed: Object.prototype.hasOwnProperty.call(state, 'inView'),
      inView: state.inView, timer: state.dwellTimer,
      deadline: state.dwellDeadline, remainingMs: state.dwellRemainingMs,
      guardTimer: state.refreshGuardTimer},
    requests: window.__testAds ? __testAds.observations.requests
      .filter(request => request.id === 'Billboard').map(request => request.at) : []};
}"""


class DriverTrace:
    """Finite scalar snapshots; no serving decisions or additional ad requests."""
    def __init__(self, page, directory, name, engine, extension, mode, empty):
        self.page = page
        self.directory = Path(directory)
        self.started = monotonic()
        self.filename = f"{name}-{engine}-{mode}-{empty}{extension}.json"
        self.data = {"case": name, "engine": engine, "extension": extension,
                     "mode": mode, "empty": empty, "clockEpochMs": CLOCK_EPOCH_MS,
                     "clockMode": "paused-manual", "timeline": [], "errors": []}

    def record(self, phase):
        try:
            if len(self.data["timeline"]) < 64:
                snapshot = {"phase": phase,
                    "wallMs": round((monotonic() - self.started) * 1000, 3),
                    **self.page.evaluate(SNAPSHOT)}
                self.data["timeline"].append(snapshot)
                return snapshot
        except Exception as error:
            self.data["errors"].append(f"Snapshot {phase}: {error}")
        return None

    def finish(self, passed):
        self.record("final")
        self.data["passed"] = passed
        try:
            self.data.update(self.page.evaluate("""() => ({
              events: window.__reportingDriverTrace?.events || [],
              omittedEvents: window.__reportingDriverTrace?.omitted() || 0})"""))
        except Exception as error:
            self.data["errors"].append(f"Events: {error}")
        self.directory.mkdir(parents=True, exist_ok=True)
        (self.directory / self.filename).write_text(json.dumps(self.data, indent=2) + "\n")
