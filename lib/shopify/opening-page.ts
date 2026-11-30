function escapeAttr(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

export function openingClubHtml(nextPath: string) {
  const next = JSON.stringify(nextPath);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Opening your club…</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FDF8EE;color:#17352A;font-family:ui-sans-serif,system-ui,sans-serif}.card{text-align:center}img{width:56px;height:auto}p{margin:.75rem 0 0;font-size:1.25rem;font-weight:700}.spin{width:28px;height:28px;margin:16px auto 0;border:3px solid #eadfce;border-top-color:#306A51;border-radius:50%;animation:s .8s linear infinite}@keyframes s{to{transform:rotate(360deg)}}</style><noscript><meta http-equiv="refresh" content="0;url=${escapeAttr(nextPath)}"></noscript></head><body><div class="card"><img src="/brand/bulb.png" alt=""><p>Opening your club…</p><div class="spin"></div></div><script>location.replace(${next})</script></body></html>`;
}
