/** A page-local auction-ID factory; no storage, timers or user identity. */
export function createAdAuctionId(win) {
  var nativeLast = null, randomLast = null, returnedLast = null, fallback = null;
  var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function valid(value) { return typeof value === 'string' && uuid.test(value); }
  function format(bytes) {
    var parts = [];
    for (var i = 0; i < 16; i++) parts.push(('0' + bytes[i].toString(16)).slice(-2));
    return parts.slice(0,4).join('') + '-' + parts.slice(4,6).join('') + '-' + parts.slice(6,8).join('') + '-' + parts.slice(8,10).join('') + '-' + parts.slice(10).join('');
  }
  function advance(bytes) {
    // Increment only the 122 payload bits; keep the UUID version and variant.
    for (var i = 15; i >= 0; i--) {
      var low = i === 6 ? 64 : i === 8 ? 128 : 0;
      var high = i === 6 ? 79 : i === 8 ? 191 : 255;
      if (bytes[i] < high) { bytes[i]++; return; }
      bytes[i] = low;
    }
  }
  function seed() {
    fallback = [];
    if (valid(returnedLast)) {
      var previous = returnedLast.replace(/-/g,'');
      for (var p = 0; p < 16; p++) fallback.push(parseInt(previous.slice(p*2,p*2+2),16));
      advance(fallback);
      return;
    }
    var now = 0;
    try { now = Number((win && win.Date || Date).now()); } catch (_) {}
    if (!isFinite(now)) now = 0;
    now = Math.abs(Math.floor(now));
    for (var i = 0; i < 16; i++) {
      var random = 0;
      try { random = Number((win && win.Math || Math).random()); } catch (_) {}
      if (!(random >= 0 && random < 1)) random = 0;
      fallback.push((Math.floor(random*256) + now % 256) % 256);
      now = Math.floor(now/256);
    }
    fallback[6] = (fallback[6] & 15) | 64;
    fallback[8] = (fallback[8] & 63) | 128;
  }
  function local() {
    // This is a non-cryptographic fallback. Its monotonic payload prevents
    // repeated IDs when both the clock and Math.random are fixed or unavailable.
    if (fallback === null) seed(); else advance(fallback);
    var value = format(fallback);
    if (value === returnedLast) { advance(fallback); value = format(fallback); }
    return value;
  }
  return function nextId() {
    var crypto = null, value = null;
    try { crypto = win && win.crypto; } catch (_) {}
    try {
      if (crypto && typeof crypto.randomUUID === 'function') value = crypto.randomUUID();
      if (valid(value)) {
        value = value.toLowerCase();
        if (value !== nativeLast && value !== returnedLast) { nativeLast = value; returnedLast = value; return value; }
      }
    } catch (_) {}
    try {
      if (crypto && typeof crypto.getRandomValues === 'function') {
        var bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        value = format(bytes);
        if (value !== randomLast && value !== returnedLast) { randomLast = value; returnedLast = value; return value; }
      }
    } catch (_) {}
    value = local(); returnedLast = value; return value;
  };
}
