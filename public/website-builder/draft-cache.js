(function (root) {
  'use strict';

  const prefix = 'thanarah:clinic-website-draft:';

  function keyFor(tenantId) {
    return `${prefix}${String(tenantId || '')}`;
  }

  function read(tenantId) {
    if (!tenantId) return null;
    try {
      const raw = root.localStorage.getItem(keyFor(tenantId));
      if (!raw) return null;
      const cached = JSON.parse(raw);
      if (
        !cached ||
        !Number.isSafeInteger(cached.expectedVersion) ||
        cached.expectedVersion < 0 ||
        !cached.draft ||
        typeof cached.draft !== 'object' ||
        Array.isArray(cached.draft)
      ) {
        root.localStorage.removeItem(keyFor(tenantId));
        return null;
      }
      return cached;
    } catch (_) {
      return null;
    }
  }

  function write(tenantId, expectedVersion, draft) {
    if (!tenantId || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      return false;
    }
    try {
      root.localStorage.setItem(
        keyFor(tenantId),
        JSON.stringify({ expectedVersion, draft }),
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  function clear(tenantId) {
    if (!tenantId) return;
    try {
      root.localStorage.removeItem(keyFor(tenantId));
    } catch (_) {
      // The in-memory editor remains usable when browser storage is blocked.
    }
  }

  root.ThanarahClinicWebsiteDraftCache = { read, write, clear };
})(window);
