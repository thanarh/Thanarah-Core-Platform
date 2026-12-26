// Runs inside the old system's page after the user presses start. It only reads the
// lists the page itself loads: no requests of its own, no passwords, no headers.
(() => {
  if (window.__thanarahPull) return;
  const SECRET = /pass|pwd|token|secret|otp|authorization|(^|_)pin($|_)/i;
  const MAX_ROWS = 100000;
  const sets = new Map();
  let total = 0;
  const badge = document.createElement('div');
  badge.style.cssText =
    'position:fixed;z-index:2147483647;bottom:12px;left:12px;background:#1f5c48;color:#fff;padding:10px 14px;border-radius:10px;font:14px Tahoma,sans-serif;direction:rtl;pointer-events:none';
  const show = () => {
    badge.textContent = `ثنارة تقرأ: ${sets.size} قوائم · ${total} سجل${total >= MAX_ROWS ? ' (بلغ الحد الأقصى)' : ''}`;
    if (document.body && !badge.isConnected) document.body.appendChild(badge);
  };
  const clean = (row) =>
    Object.fromEntries(
      Object.entries(row).filter(
        ([key, value]) => !SECRET.test(key) && (value === null || typeof value !== 'object'),
      ),
    );
  const isRow = (row) => row && typeof row === 'object' && !Array.isArray(row);

  function collect(url, body) {
    let data = body;
    try {
      if (typeof data === 'string') data = JSON.parse(data);
    } catch {
      return;
    }
    if (isRow(data) && !Array.isArray(data)) {
      data = Object.values(data).find((value) => Array.isArray(value) && value.some(isRow));
    }
    if (!Array.isArray(data)) return;
    // The last path segment is usually a branch or record id, so group by the list name.
    const name = new URL(url, location.href).pathname
      .split('/')
      .filter((part) => part && !/^(api|v\d+|\d+)$/i.test(part) && !/^[0-9a-f-]{16,}$/i.test(part))
      .join('/');
    if (!name) return;
    const rows = sets.get(name) || new Map();
    for (const row of data) {
      if (!isRow(row) || total >= MAX_ROWS) continue;
      const safe = clean(row);
      const key = JSON.stringify(safe);
      if (key === '{}' || rows.has(key)) continue;
      rows.set(key, safe);
      total += 1;
    }
    if (rows.size) sets.set(name, rows);
    show();
  }

  const proto = window.XMLHttpRequest.prototype;
  const open = proto.open;
  const send = proto.send;
  proto.open = function (method, url, ...rest) {
    this.__thanarah = String(method).toUpperCase() === 'GET' ? String(url) : null;
    return open.call(this, method, url, ...rest);
  };
  proto.send = function (...args) {
    const url = this.__thanarah;
    if (url) {
      this.addEventListener('load', () => {
        if (this.status !== 200) return;
        if (this.responseType === 'json') collect(url, this.response);
        else if (!this.responseType || this.responseType === 'text') collect(url, this.responseText);
      });
    }
    return send.apply(this, args);
  };
  const nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = async function (input, init) {
      const response = await nativeFetch.call(this, input, init);
      const method = (init?.method || input?.method || 'GET').toUpperCase();
      if (method === 'GET' && response.ok && /json/i.test(response.headers.get('content-type') || '')) {
        const url = typeof input === 'string' ? input : input.url || String(input);
        response.clone().text().then((text) => collect(url, text), () => {});
      }
      return response;
    };
  }

  window.__thanarahPull = {
    summary: () => ({ lists: sets.size, rows: total }),
    file: () => ({
      format: 'thanarah-pull',
      version: 1,
      source: location.origin,
      datasets: [...sets].map(([name, rows]) => ({ name, rows: [...rows.values()] })),
    }),
  };
  show();
})();
