// Sunucu kodu tarayıcıda çalışırken aradığı ortam.
(() => {
  const text = (bytes) => ({ toString: () => new TextDecoder().decode(bytes) });
  window.process = { env: {}, cwd: () => "/" };
  window.Buffer = { from: (s, enc) => text(enc === "latin1" ? Uint8Array.from(s, (c) => c.charCodeAt(0)) : new TextEncoder().encode(s)) };
})();
