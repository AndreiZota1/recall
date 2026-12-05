// Recall ca pagină web (iPad, iPhone, browser): merge și fără internet.
// La instalare păstrează fișierele aplicației în Cache Storage; restul (cmaps, fonturile Google) le ține pe măsură ce sunt cerute.
// publica-web.sh înlocuiește la publicare rândurile VERSIUNE și FISIERE (amprenta fișierelor și lista lor completă).
// Nu se înregistrează în APK: acolo fișierele sunt deja în aplicație (vezi sfârșitul lui app.mjs).
const VERSIUNE = "recall-a011ae9795d5";
const FISIERE = ["./", "./analiza.mjs", "./app.mjs", "./grile-incluse.json", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./impartire.mjs", "./index.html", "./manifest.webmanifest", "./pdfjs/iccs/CGATS001Compat-v2-micro.icc", "./pdfjs/pdf.min.mjs", "./pdfjs/pdf.worker.min.mjs", "./pdfjs/standard_fonts/FoxitDingbats.pfb", "./pdfjs/standard_fonts/FoxitFixed.pfb", "./pdfjs/standard_fonts/FoxitFixedBold.pfb", "./pdfjs/standard_fonts/FoxitFixedBoldItalic.pfb", "./pdfjs/standard_fonts/FoxitFixedItalic.pfb", "./pdfjs/standard_fonts/FoxitSerif.pfb", "./pdfjs/standard_fonts/FoxitSerifBold.pfb", "./pdfjs/standard_fonts/FoxitSerifBoldItalic.pfb", "./pdfjs/standard_fonts/FoxitSerifItalic.pfb", "./pdfjs/standard_fonts/FoxitSymbol.pfb", "./pdfjs/standard_fonts/LiberationSans-Bold.ttf", "./pdfjs/standard_fonts/LiberationSans-BoldItalic.ttf", "./pdfjs/standard_fonts/LiberationSans-Italic.ttf", "./pdfjs/standard_fonts/LiberationSans-Regular.ttf", "./pdfjs/wasm/jbig2.wasm", "./pdfjs/wasm/jbig2_nowasm_fallback.js", "./pdfjs/wasm/openjpeg.wasm", "./pdfjs/wasm/openjpeg_nowasm_fallback.js", "./pdfjs/wasm/qcms_bg.wasm"];
const FONTURI = 'recall-fonturi';

self.addEventListener('install', e => {
  // „reload”: luate de pe server, nu din memoria browserului (GitHub Pages ține fișierele 10 minute)
  e.waitUntil(caches.open(VERSIUNE)
    .then(c => c.addAll(FISIERE.map(u => new Request(u, {cache: 'reload'}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('recall-') && k !== VERSIUNE && k !== FONTURI).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) { e.respondWith(alAplicatiei(r)); return; }
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') e.respondWith(font(r));
});

async function alAplicatiei(r) {
  const c = await caches.open(VERSIUNE);
  const gasit = await c.match(r, {ignoreSearch: true});
  if (gasit) return gasit;
  try {
    const raspuns = await fetch(r);
    if (raspuns.ok && raspuns.type === 'basic') c.put(r, raspuns.clone()).catch(() => {});
    return raspuns;
  } catch (err) {
    // fără internet: orice adresă din aplicație deschide aplicația
    if (r.mode === 'navigate') { const pagina = await c.match('./'); if (pagina) return pagina; }
    throw err;
  }
}

// fonturile: din cache dacă le avem, și le împrospătăm în spate când e internet
async function font(r) {
  const c = await caches.open(FONTURI);
  const gasit = await c.match(r);
  const nou = fetch(r).then(x => { if (x.ok || x.type === 'opaque') c.put(r, x.clone()).catch(() => {}); return x; });
  if (gasit) { nou.catch(() => {}); return gasit; }
  return nou;
}
