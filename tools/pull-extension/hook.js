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
  const isRow = (row) => row && typeof row === 'object' && !Array.isArray(row);
  // Nested details become "patient.name" style columns; secrets are dropped at every level.
  const strip = (value, depth) => {
    if (depth > 4) return null;
    if (Array.isArray(value)) return value.map((item) => strip(item, depth + 1));
    if (!isRow(value)) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !SECRET.test(key))
        .map(([key, item]) => [key, strip(item, depth + 1)]),
    );
  };
  const flatten = (row, prefix = '', out = {}) => {
    for (const [key, value] of Object.entries(row)) {
      if (isRow(value)) flatten(value, `${prefix}${key}.`, out);
      else if (Array.isArray(value)) {
        if (value.length) out[prefix + key] = JSON.stringify(value);
      } else out[prefix + key] = value;
    }
    return out;
  };
  const clean = (row) => flatten(strip(row, 0));
  // Every list of records in a reply, including ones wrapped or listed side by side.
  const lists = (data, path = [], found = []) => {
    if (Array.isArray(data)) {
      if (data.some(isRow)) found.push([path.filter((k) => !/^(data|items|results?|rows|records)$/i.test(k)).join('.'), data]);
    } else if (isRow(data) && path.length < 3) {
      for (const [key, value] of Object.entries(data)) lists(value, [...path, key], found);
    }
    return found;
  };

  function collect(url, body) {
    let data = body;
    try {
      if (typeof data === 'string') data = JSON.parse(data);
    } catch {
      return;
    }
    // The last path segment is usually a branch or record id, so group by the list name.
    const name = new URL(url, location.href).pathname
      .split('/')
      .filter((part) => part && !/^(api|v\d+|\d+)$/i.test(part) && !/^[0-9a-f-]{16,}$/i.test(part))
      .join('/');
    if (!name) return;
    for (const [key, list] of lists(data)) {
      const id = key ? `${name}:${key}` : name;
      const rows = sets.get(id) || new Map();
      for (const row of list) {
        if (!isRow(row) || total >= MAX_ROWS) continue;
        const safe = clean(row);
        const mark = JSON.stringify(safe);
        if (mark === '{}' || rows.has(mark)) continue;
        rows.set(mark, safe);
        total += 1;
      }
      if (rows.size) sets.set(id, rows);
    }
    show();
  }

  // Only field names that look like code, never values, so it is safe to send for setup.
  const plain = (text) => /^[A-Za-z_][A-Za-z0-9_./:-]{0,80}$/.test(text) && !/\d{5}/.test(text);
  const structure = () => ({
    format: 'thanarah-structure',
    version: 1,
    source: location.origin,
    datasets: [...sets].map(([name, rows]) => ({
      name: plain(name) ? name : '(hidden)',
      count: rows.size,
      columns: [...new Set([...rows.values()].flatMap((row) => Object.keys(row)))].filter(plain),
    })),
  });

  const proto = window.XMLHttpRequest.prototype;
  const open = proto.open;
  const send = proto.send;
  proto.open = function (method, url, ...rest) {
    this.__thanarah = /^(GET|POST)$/i.test(method) ? String(url) : null;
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
      if (/^(GET|POST)$/.test(method) && response.ok && /json/i.test(response.headers.get('content-type') || '')) {
        const url = typeof input === 'string' ? input : input.url || String(input);
        response.clone().text().then((text) => collect(url, text), () => {});
      }
      return response;
    };
  }

  window.__thanarahPull = {
    summary: () => ({ lists: sets.size, rows: total }),
    structure,
    file: () => ({
      format: 'thanarah-pull',
      version: 1,
      source: location.origin,
      datasets: [...sets].map(([name, rows]) => ({ name, rows: [...rows.values()] })),
    }),
  };
  show();
})();
