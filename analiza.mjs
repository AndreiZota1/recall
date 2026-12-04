// Citirea unui PDF cu pdf.js: câte pagini are și unde încep capitolele.
// Întâi cuprinsul din PDF (semnele de carte); dacă nu are, titlurile din text (literă mai mare decât textul).
// Merge și în browser, și în node (pentru teste).
import {titluriDinRanduri} from './impartire.mjs';

const curata = t => String(t || '').replace(/\s+/g, ' ').replace(/\s*[.·…]{2,}\s*\d*\s*$/, '').trim();

export async function analizeaza(doc, progres = () => {}) {
  const n = doc.numPages;
  const vederi = {};
  const vedere = async p => { if (!vederi[p]) vederi[p] = (await doc.getPage(p)).view; return vederi[p]; };
  let cuprins = [];
  try { cuprins = await dinCuprins(doc, vedere); } catch (e) { cuprins = []; }
  if (cuprins.length >= 2) return {pagini: n, cuprins, sursa: 'cuprins'};
  const r = await dinText(doc, progres);
  return {pagini: n, cuprins: r.titluri, sursa: r.scan ? 'scan' : r.titluri.length >= 2 ? 'titluri' : 'pagini'};
}

async function dinCuprins(doc, vedere) {
  const out = await doc.getOutline();
  if (!out || !out.length) return [];
  const r = [];
  const umbla = async (items, nivel) => {
    for (const it of items) {
      if (r.length >= 3000) return;
      let p = null, f = null;
      try {
        let d = it.dest;
        if (typeof d === 'string') d = await doc.getDestination(d);
        if (Array.isArray(d) && d.length) {
          const ref = d[0];
          if (ref && typeof ref === 'object') p = (await doc.getPageIndex(ref)) + 1;
          else if (Number.isInteger(ref)) p = ref + 1;
          if (p) {
            const v = await vedere(p), H = v[3] - v[1];
            const tip = d[1] && d[1].name;
            const y = tip === 'XYZ' ? d[3] : (tip === 'FitH' || tip === 'FitBH') ? d[2] : null;
            if (typeof y === 'number' && H > 0) f = Math.min(1, Math.max(0, (v[3] - y) / H));
          }
        }
      } catch (e) { /* o destinație stricată: titlul fără pagină se sare */ }
      const t = curata(it.title);
      if (p && p >= 1 && p <= doc.numPages && t) r.push({t, p, n: nivel, f});
      if (it.items && it.items.length) await umbla(it.items, nivel + 1);
    }
  };
  await umbla(out, 1);
  return r;
}

async function dinText(doc, progres) {
  const n = doc.numPages;
  const randuri = [];
  const marimi = new Map();
  let total = 0;
  for (let p = 1; p <= n; p++) {
    progres(p, n);
    const pg = await doc.getPage(p);
    const tc = await pg.getTextContent();
    const v = pg.view, H = (v[3] - v[1]) || 1;
    const linii = [];
    for (const it of tc.items) {
      if (typeof it.str !== 'string' || !it.str.trim()) continue;
      const tr = it.transform;
      const sz = Math.round(Math.hypot(tr[2], tr[3]) * 2) / 2;
      if (!sz) continue;
      const x = tr[4], y = tr[5];
      let L = null;
      for (let k = linii.length - 1; k >= Math.max(0, linii.length - 4); k--) {
        if (Math.abs(linii[k].y - y) <= Math.max(1.5, sz * 0.35)) { L = linii[k]; break; }
      }
      if (!L) { L = {y, t: '', x1: -1e9, mar: {}}; linii.push(L); }
      if (L.t && x - L.x1 > sz * 0.2 && !L.t.endsWith(' ') && !it.str.startsWith(' ')) L.t += ' ';
      L.t += it.str;
      L.x1 = x + (it.width || 0);
      L.mar[sz] = (L.mar[sz] || 0) + it.str.length;
      marimi.set(sz, (marimi.get(sz) || 0) + it.str.length);
      total += it.str.length;
    }
    for (const L of linii) {
      let sz = 0, c = -1;
      for (const k in L.mar) if (L.mar[k] > c) { c = L.mar[k]; sz = Number(k); }
      randuri.push({p, sz, t: L.t.replace(/\s+/g, ' ').trim(), y: v[3] - L.y, f: Math.min(1, Math.max(0, (v[3] - L.y) / H))});
    }
    pg.cleanup();
  }
  return titluriDinRanduri(randuri, marimi, total, n);
}

// ---------- textul unei pagini, așezat pentru telefon (paragrafe, titluri, note mici) ----------
const CLITIC = /(^|[^\p{L}])(într|dintr|printr|într|s|n|l|m|v|ț|ţ|c|d|ș|ş|ne|le|să|că|nu|de|pe|ce|la|mi|ți|ţi|și|şi|ți|i|o)$/iu;

const nrm = t => String(t || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Blocurile de text ale paginii p: [{tip: 'h' | 'p' | 'mic', t}], de sus în jos.
 * titluri = titlurile din cuprins care încep pe pagina asta (le marcăm ca titluri chiar dacă litera nu e mai mare);
 * corpDoc = mărimea textului obișnuit din PDF (pentru paginile cu puțin text).
 */
export async function textPagina(doc, p, titluri = [], corpDoc = 0) {
  const pg = await doc.getPage(p);
  const tc = await pg.getTextContent();
  const v = pg.view, H = (v[3] - v[1]) || 1;
  const dom = m => { let s = 0, c = -1; for (const k in m) if (m[k] > c) { c = m[k]; s = Number(k); } return s; };
  const marime = it => Math.hypot(it.transform[2], it.transform[3]);
  // întâi mărimea textului obișnuit de pe pagină
  const mar = {};
  for (const it of tc.items) {
    if (typeof it.str !== 'string' || !it.str.trim()) continue;
    const k = Math.round(marime(it) * 2) / 2;
    mar[k] = (mar[k] || 0) + it.str.length;
  }
  let corp = dom(mar);
  if (corpDoc && Object.values(mar).reduce((a, b) => a + b, 0) < 400) corp = corpDoc;
  // rândurile: bucățile cu același y, apoi în ordinea de la stânga la dreapta
  const linii = [];
  for (const it of tc.items) {
    if (typeof it.str !== 'string' || !it.str.trim()) continue;
    const sz = marime(it);
    if (!sz) continue;
    // numerele de pagină din margine, bara „|” a paginii originale, trimiterile la note: mici și fără litere
    if (sz < corp * 0.85 && /^[\s\d|¦*†‡]+$/.test(it.str)) continue;
    const x = it.transform[4], y = it.transform[5];
    let L = null;
    for (let k = linii.length - 1; k >= Math.max(0, linii.length - 4); k--) {
      if (Math.abs(linii[k].y - y) <= Math.max(1.5, sz * 0.35)) { L = linii[k]; break; }
    }
    if (!L) { L = {y, its: []}; linii.push(L); }
    L.its.push({x, w: it.width || 0, s: it.str, sz});
  }
  pg.cleanup();
  for (const L of linii) {
    L.its.sort((a, b) => a.x - b.x);
    let t = '', x1 = -1e9;
    const m = {};
    for (const i of L.its) {
      if (t && i.x - x1 > i.sz * 0.2 && !t.endsWith(' ') && !i.s.startsWith(' ')) t += ' ';
      t += i.s;
      x1 = Math.max(x1, i.x + i.w);
      const k = Math.round(i.sz * 2) / 2;
      m[k] = (m[k] || 0) + i.s.length;
    }
    L.t = t.replace(/\s+/g, ' ').trim();
    L.x0 = L.its.length ? L.its[0].x : 0;
    L.x1 = x1;
    L.sz = dom(m);
    L.f = (v[3] - L.y) / H;
  }
  linii.sort((a, b) => b.y - a.y);
  const corpuri = linii.filter(L => Math.abs(L.sz - corp) < 0.6);
  const xs0 = corpuri.map(L => L.x0).sort((a, b) => a - b), xs1 = corpuri.map(L => L.x1).sort((a, b) => a - b);
  const stanga = xs0.length ? xs0[Math.floor(xs0.length * 0.1)] : v[0];
  const dreapta = xs1.length ? xs1[Math.floor(xs1.length * 0.9)] : v[2];
  const pasi = [];
  for (let i = 1; i < corpuri.length; i++) { const d = corpuri[i - 1].y - corpuri[i].y; if (d > 0 && d < corp * 3) pasi.push(d); }
  pasi.sort((a, b) => a - b);
  const pas = pasi.length ? pasi[Math.floor(pasi.length / 2)] : corp * 1.3;
  const asteptate = titluri.map(nrm).filter(Boolean);
  const eTitlu = t => { const a = nrm(t); return a.length >= 3 && asteptate.some(h => h === a || (a.length >= 8 && h.startsWith(a)) || (h.length >= 8 && a.startsWith(h))); };
  const blocuri = [];
  let cur = null, prev = null;
  for (const L of linii) {
    if (!L.t) continue;
    if (/^[\d\s]{1,5}$/.test(L.t) && (L.f < 0.1 || L.f > 0.9 || L.sz < corp * 0.9)) continue; // numărul paginii, cifre de notă
    if ((L.f < 0.07 || L.f > 0.95) && L.sz < corp * 0.95 && L.t.length < 120) continue; // antetul și subsolul paginii
    // continuarea unui titlu din cuprins pe rândul următor
    if (cur && cur.tip === 'h' && cur.cuprins && asteptate.some(h => h.startsWith(nrm(cur.t + ' ' + L.t)) && h.length > nrm(cur.t).length)) { cur.t += ' ' + L.t; prev = L; continue; }
    const dinCuprins = eTitlu(L.t);
    const tip = dinCuprins || L.sz >= corp * 1.1 ? 'h' : L.sz <= corp * 0.88 ? 'mic' : 'p';
    let nou = !cur || cur.tip !== tip || dinCuprins;
    if (!nou && prev) {
      const gol = prev.y - L.y;
      if (gol > Math.max(pas, L.sz) * 1.45) nou = true;
      else if (tip !== 'h' && L.x0 > stanga + corp * 0.9 && L.x0 - prev.x0 > corp * 0.9) nou = true; // alineat
      else if (tip !== 'h' && prev.x1 < dreapta - (dreapta - stanga) * 0.12 && /[.!?:;”"»)]$/.test(prev.t)) nou = true;
    }
    if (nou) { cur = {tip, t: L.t}; if (dinCuprins) cur.cuprins = true; blocuri.push(cur); }
    else if (/\p{L}[-‐­]$/u.test(cur.t) && /^\p{Ll}/u.test(L.t)) {
      const fara = cur.t.slice(0, -1);
      cur.t = CLITIC.test(fara) ? fara + '-' + L.t : fara + L.t; // „într-o” rămâne, „execu-tive” se lipește
    } else cur.t += ' ' + L.t;
    prev = L;
  }
  return blocuri.map(b => ({tip: b.tip, t: b.t}));
}
