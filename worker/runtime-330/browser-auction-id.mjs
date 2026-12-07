/** Fresh UUIDv4 auction IDs with bounded recent-collision detection. */
export function createAdAuctionId(win) {
  // Retain only recent accepted IDs: normal cryptographic UUID uniqueness is
  // probabilistic; this detects broken/repeating sources within this window.
  var recent = Object.create(null), ring = Object.create(null), cursor = 0;
  var recentLimit = 256, attempts = 4, issuing = false;
  var uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function accept(value) {
    if (typeof value !== 'string' || !uuid.test(value)) return null;
    value = value.toLowerCase();
    if (recent[value] === true) return null;
    var retired = ring[cursor];
    if (retired) delete recent[retired];
    ring[cursor] = value;
    recent[value] = true;
    cursor = (cursor + 1) % recentLimit;
    return value;
  }
  function format(bytes) {
    var parts = [];
    for (var i = 0; i < 16; i++) parts.push(('0' + bytes[i].toString(16)).slice(-2));
    return parts.slice(0,4).join('') + '-' + parts.slice(4,6).join('') + '-' + parts.slice(6,8).join('') + '-' + parts.slice(8,10).join('') + '-' + parts.slice(10).join('');
  }
  return function nextId() {
    // Entropy accessors can reenter the controller. Decline the nested attempt
    // without allowing it to issue or replace the current allocation.
    if (issuing) return null;
    issuing = true;
    try {
      var crypto = null;
      try { crypto = win && win.crypto; } catch (_) {}
      if (!crypto) return null;
      for (var attempt = 0; attempt < attempts; attempt++) {
        var value = null;
        try {
          var native = crypto.randomUUID;
          if (typeof native === 'function') value = accept(native.call(crypto));
          if (value) return value;
        } catch (_) {}
        try {
          var randomValues = crypto.getRandomValues;
          if (typeof randomValues === 'function') {
            var bytes = new Uint8Array(16);
            randomValues.call(crypto, bytes);
            bytes[6] = (bytes[6] & 15) | 64;
            bytes[8] = (bytes[8] & 63) | 128;
            value = accept(format(bytes));
            if (value) return value;
          }
        } catch (_) {}
      }
      // Failure applies only to this opportunity. A later allocation can use
      // recovered entropy; the caller must release its normal request gates.
      return null;
    } finally {
      issuing = false;
    }
  };
}
