(() => {
  'use strict';
  if (window.__openOriginMobile) return;
  const trusted = location.protocol === 'https:' && ['openorigin.link', 'media.openorigin.link'].includes(location.hostname);
  if (!trusted) return;
  const generated = new Map();
  const blobLimit = 256 * 1024 * 1024;
  let retainedBytes = 0;
  function forget(url) {
    const blob = generated.get(url);
    if (blob) { retainedBytes -= blob.size; generated.delete(url); }
  }
  const create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (blob) {
    const url = create(blob);
    if (blob instanceof Blob && blob.size <= blobLimit) {
      generated.set(url, blob);
      retainedBytes += blob.size;
      while (generated.size > 8 || retainedBytes > blobLimit) forget(generated.keys().next().value);
      setTimeout(() => forget(url), 300000);
    }
    return url;
  };
  let appearance = 'system';
  const isForumPage = location.hostname === 'openorigin.link' && !location.pathname.startsWith('/__openorigin_android__/');
  function applyTheme(mode) {
    if (!isForumPage) return;
    appearance = ['system', 'light', 'dark'].includes(mode) ? mode : 'system';
    const dark = appearance === 'dark' || (appearance === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.add('oo-android-page');
    document.documentElement.dataset.ooAppTheme = dark ? 'dark' : 'light';
  }
  window.__openOriginMobile = Object.freeze({ applyTheme });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (appearance === 'system') applyTheme(appearance); });
  window.addEventListener('message', async event => {
    let request;
    try { request = typeof event.data === 'string' ? JSON.parse(event.data) : null; } catch { return; }
    if (!request || request.type !== 'openorigin:blob-download' || !/^[0-9a-f-]{36}$/.test(request.id) || !event.ports || event.ports.length !== 1) return;
    if (typeof request.url !== 'string' || !request.url.startsWith('blob:' + location.origin + '/')) return;
    const port = event.ports[0];
    let waiting = null;
    port.onmessage = response => {
      if (!waiting || !response.data) return;
      try {
        const data = JSON.parse(response.data);
        if (data.type === waiting.type && data.index === waiting.index) { clearTimeout(waiting.timer); const resolve = waiting.resolve; waiting = null; resolve(); }
      } catch { }
    };
    function send(type, fields, acknowledgement, index) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { waiting = null; reject(new Error('Save timeout')); }, 25000);
        waiting = { type: acknowledgement, index, resolve, timer };
        port.postMessage(JSON.stringify(Object.assign({ id: request.id, type }, fields)));
      });
    }
    try {
      const blob = generated.get(request.url) || await (await fetch(request.url)).blob();
      if (blob.size > Math.min(Number(request.limit) || 0, blobLimit)) throw new Error('File too large');
      await send('begin', { size: blob.size }, 'ready', -1);
      for (let offset = 0, index = 0; offset < blob.size; offset += 32768, index++) {
        const bytes = new Uint8Array(await blob.slice(offset, offset + 32768).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        await send('chunk', { index, data: btoa(binary) }, 'ack', index);
      }
      port.postMessage(JSON.stringify({ id: request.id, type: 'end' }));
      forget(request.url);
    } catch {
      try { port.postMessage(JSON.stringify({ id: request.id, type: 'error' })); } catch { }
    } finally {
      if (waiting) { clearTimeout(waiting.timer); waiting = null; }
      setTimeout(() => { try { port.close(); } catch { } }, 1000);
    }
  });
})();
