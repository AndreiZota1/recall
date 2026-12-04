// Împărțirea materialului, fără DOM (se testează și în node):
//  1. din cuprinsul PDF-ului (sau din titlurile găsite în text) → bucăți de citit, una după alta;
//  2. bucățile → pe zile, cât mai egal la număr de pagini;
//  3. datele din plan.
// Un titlu din cuprins: {t: text, p: pagina (de la 1), n: nivelul (1 = capitol), f: cât de jos e pe pagină (0 sus … 1 jos) sau null}.

export const GRAIN = {
  mici:     {min: 2, max: 5,  bucata: 4,  nume: 'Bucăți mici',      desc: 'în jur de 4 pagini'},
  medii:    {min: 3, max: 10, bucata: 7,  nume: 'Bucăți medii',     desc: 'în jur de 7 pagini'},
  capitole: {min: 1, max: Infinity, bucata: 15, nume: 'Capitole întregi', desc: 'cât are fiecare capitol'},
};

// ce nu se citește: bibliografia de la final, indexul, cuprinsul de la început
const RE_FINAL = /^(bibliografi|referin[țţt]e|references|reference list|bibliography|works cited|literatur[aăe]|index\b|indice\b|mul[țţt]umiri|acknowledg)/i;
const RE_CUPRINS = /^(cuprins|contents|table of contents|sumar)\b/i;

const sus = h => h.f != null && h.f < 0.12; // titlul e în capul paginii: ce e înainte se oprește la pagina anterioară
const pg = u => u.pana - u.de + 1;

/** Intervalul de citit dintr-un fișier, plus ce am lăsat deoparte (cu motiv). */
export function interval(cuprins, pagini) {
  let dela = 1, panala = pagini;
  const afara = [];
  const H = ordonat(cuprins).filter(h => h.n <= 2);
  // de la coadă: titlurile de final (bibliografie, index…) care nu mai au nimic de citit după ele
  let k = H.length - 1, prim = null;
  while (k >= 0 && RE_FINAL.test(H[k].t.trim()) && H[k].p > pagini * 0.4) { prim = H[k]; k--; }
  if (prim) {
    const pana = sus(prim) ? prim.p - 1 : prim.p;
    if (pana >= 1) {
      afara.push({t: prim.t, de: prim.p, pana: pagini});
      panala = pana;
    }
  }
  // cuprinsul de la început
  const c = H.find(h => RE_CUPRINS.test(h.t.trim()) && h.p <= Math.max(4, pagini * 0.2));
  if (c) {
    const urm = H.find(h => h !== c && (h.p > c.p || (h.p === c.p && (h.f ?? 0) > (c.f ?? 0))) && !RE_CUPRINS.test(h.t.trim()));
    if (urm && urm.p > c.p && urm.p <= panala) {
      afara.unshift({t: c.t, de: c.p, pana: urm.p - 1});
      dela = sus(urm) ? urm.p : urm.p; // pagina pe care începe primul titlu adevărat
    }
  }
  return {dela, panala, afara};
}

function ordonat(cuprins) {
  return (cuprins || []).map((h, i) => ({...h, i})).sort((a, b) => a.p - b.p || (a.f ?? 0.5) - (b.f ?? 0.5) || a.i - b.i);
}

/** Bucățile unui singur fișier (în ordinea din fișier). Fiecare: {de, pana, titluri:[…], par}. */
export function unitati(fis, gk = 'medii') {
  const G = GRAIN[gk] || GRAIN.medii;
  const {dela, panala} = fis;
  const H = ordonat(fis.cuprins).filter(h => h.p >= dela && h.p <= panala && h.t && h.t.trim());
  if (H.length < 2) return peBucati(dela, panala, G.bucata);

  // arborele titlurilor
  const rad = {n: 0, copii: [], i: -1};
  const stiva = [rad];
  for (const h of H) {
    const nod = {...h, copii: []};
    while (stiva.length > 1 && stiva[stiva.length - 1].n >= nod.n) stiva.pop();
    nod.par = stiva[stiva.length - 1].i;
    stiva[stiva.length - 1].copii.push(nod);
    stiva.push(nod);
  }
  const plat = [];
  (function f(n) { for (const c of n.copii) { plat.push(c); f(c); } })(rad);
  for (let k = 0; k < plat.length; k++) {
    const a = plat[k];
    let urm = null;
    for (let j = k + 1; j < plat.length; j++) if (plat[j].n <= a.n) { urm = plat[j]; break; }
    a.end = urm ? Math.max(a.p, sus(urm) ? urm.p - 1 : urm.p) : panala;
  }
  const marime = n => n.end - n.p + 1;
  const intro = (nod, fc) => fc.p > nod.p || (nod.f != null && fc.f != null && fc.f - nod.f > 0.35);
  const taie = nod => {
    if (!nod.copii.length || marime(nod) <= G.max) return [{de: nod.p, pana: nod.end, titluri: [nod.t], par: nod.par}];
    const fc = nod.copii[0];
    const r = [];
    if (intro(nod, fc)) r.push({de: nod.p, pana: Math.max(nod.p, sus(fc) ? fc.p - 1 : fc.p), titluri: [nod.t], par: nod.i});
    for (const c of nod.copii) r.push(...taie(c));
    return r;
  };

  let U = [];
  const prim = rad.copii[0];
  if (prim.p > dela) {
    const pre = sus(prim) ? prim.p - 1 : prim.p;
    const nPre = pre - dela + 1;
    // coperta / pagina de titlu (1–2 pagini înainte de primul titlu) nu e bucată de citit
    if (!(prim.p <= dela + 2 && nPre <= 2) && pre >= dela) U.push({de: dela, pana: pre, titluri: ['Început'], par: -2});
  }
  let lista = rad.copii;
  if (G.max === Infinity) {
    // „capitole”: dacă tot PDF-ul e sub un singur titlu (titlul cursului), capitolele sunt copiii lui
    while (lista.length === 1 && lista[0].copii.length) {
      const r = lista[0], fc = r.copii[0];
      if (intro(r, fc)) U.push({de: r.p, pana: Math.max(r.p, sus(fc) ? fc.p - 1 : fc.p), titluri: [r.t], par: r.i});
      lista = r.copii;
    }
  }
  for (const n of lista) U.push(...taie(n));

  // bucățile prea mici se lipesc de vecina din același capitol (sau de cea mai mică vecină)
  while (U.length > 1) {
    let k = -1;
    for (let j = 0; j < U.length; j++) if (pg(U[j]) < G.min && (k < 0 || pg(U[j]) < pg(U[k]))) k = j;
    if (k < 0) break;
    const scor = v => (v.par === U[k].par ? 0 : 1000) + pg(v);
    const st = U[k - 1], dr = U[k + 1];
    const cu = st && dr ? (scor(st) <= scor(dr) ? k - 1 : k + 1) : st ? k - 1 : k + 1;
    const a = Math.min(k, cu), b = a + 1;
    U.splice(a, 2, {de: Math.min(U[a].de, U[b].de), pana: Math.max(U[a].pana, U[b].pana), titluri: [...U[a].titluri, ...U[b].titluri], par: U[a].par === U[b].par ? U[a].par : U[b].par});
  }
  return U.map(u => ({de: u.de, pana: u.pana, titluri: u.titluri}));
}

/** Fără cuprins și fără titluri: bucăți egale de pagini. */
export function peBucati(de, pana, marime) {
  const n = pana - de + 1;
  const k = Math.max(1, Math.round(n / marime));
  const r = [];
  for (let i = 0; i < k; i++) {
    const a = de + Math.round(i * n / k), b = de + Math.round((i + 1) * n / k) - 1;
    if (b >= a) r.push({de: a, pana: b, titluri: []});
  }
  return r;
}

/** Bucățile unei materii (toate fișierele, în ordine); dacă sunt mai puține decât zilele, le taie pe cele mai mari. */
export function bucatiPentru(fisiere, gk, minN = 1) {
  const U = [];
  for (const f of fisiere) for (const u of unitati(f, gk)) U.push({...u, fid: f.id});
  return completeaza(U, minN);
}

export function completeaza(U, minN) {
  U = U.slice();
  while (U.length < minN) {
    let k = -1;
    for (let j = 0; j < U.length; j++) if (pg(U[j]) >= 2 && (k < 0 || pg(U[j]) > pg(U[k]))) k = j;
    if (k < 0) break;
    const u = U[k], mij = u.de + Math.floor(pg(u) / 2) - 1;
    const t = u.titluri.length ? [u.titluri[0]] : [];
    U.splice(k, 1, {...u, pana: mij, titluri: u.titluri}, {...u, de: mij + 1, titluri: t.length ? [t[0] + ' (continuare)'] : []});
  }
  return U;
}

/**
 * Împarte greutățile w (pagini pe bucată), în ordine, în k zile: cea mai grea zi cât mai ușoară,
 * apoi zilele cât mai egale. Întoarce, pentru fiecare bucată, indicele zilei (0…k-1).
 */
export function partitie(w, k) {
  const n = w.length;
  if (!n) return [];
  k = Math.max(1, Math.min(k, n));
  const pre = [0];
  for (const x of w) pre.push(pre[pre.length - 1] + x);
  const medie = pre[n] / k;
  const INF = [Infinity, Infinity];
  const mai = (a, b) => a[0] < b[0] - 1e-9 || (Math.abs(a[0] - b[0]) <= 1e-9 && a[1] < b[1] - 1e-9);
  const dp = Array.from({length: k + 1}, () => new Array(n + 1).fill(INF));
  const din = Array.from({length: k + 1}, () => new Array(n + 1).fill(0));
  dp[0][0] = [0, 0];
  for (let j = 1; j <= k; j++) {
    for (let i = j; i <= n - (k - j); i++) {
      for (let t = j - 1; t < i; t++) {
        const prev = dp[j - 1][t];
        if (prev === INF) continue;
        const s = pre[i] - pre[t];
        const v = [Math.max(prev[0], s), prev[1] + (s - medie) * (s - medie)];
        if (mai(v, dp[j][i])) { dp[j][i] = v; din[j][i] = t; }
      }
    }
  }
  const g = new Array(n);
  let i = n;
  for (let j = k; j >= 1; j--) {
    const t = din[j][i];
    for (let x = t; x < i; x++) g[x] = j - 1;
    i = t;
  }
  return g;
}

// ---------- date (YYYY-MM-DD, ora locală) ----------
export function dataLocala(d) {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
export function plusZile(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  return dataLocala(new Date(y, m - 1, d + n));
}
export function zileIntre(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 864e5);
}

/**
 * Dă date bucăților care n-au fost începute: de la max(start, azi) până la ultima zi a planului
 * (start + zile − 1), cel puțin o zi. Bucățile începute își păstrează data.
 */
export function refaPlan(bucati, start, zile, azi, inceputa) {
  const ultima = plusZile(start, zile - 1);
  const prima = start > azi ? start : azi;
  const nz = Math.max(1, zileIntre(prima, ultima) + 1);
  const libere = bucati.filter(b => !inceputa(b));
  const g = partitie(libere.map(b => pg(b)), nz);
  libere.forEach((b, i) => { b.data = plusZile(prima, g[i]); });
  return bucati;
}

// ---------- titluri găsite în text (când PDF-ul n-are cuprins) ----------
/**
 * randuri: [{p, sz (mărimea literei), t, y (puncte de sus), f (0…1 de sus)}], în ordinea din pagini.
 * marimi: Map mărime → câte litere; total: câte litere are tot PDF-ul; n: câte pagini.
 */
export function titluriDinRanduri(randuri, marimi, total, n) {
  if (total < 25 * n) return {titluri: [], scan: true};
  let corp = 0, max = 0;
  for (const [s, c] of marimi) if (c > max) { max = c; corp = s; }
  const norm = t => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const pePagini = new Map();
  for (const r of randuri) {
    const k = norm(r.t);
    if (!pePagini.has(k)) pePagini.set(k, new Set());
    pePagini.get(k).add(r.p);
  }
  const repetat = t => { const s = pePagini.get(norm(t)); return !!s && s.size >= 3 && s.size >= n * 0.2; };
  const cand = randuri.filter(r => r.sz >= corp * 1.15 && r.t.length >= 3 && r.t.length <= 140
    && /\p{L}{2}/u.test(r.t) && r.t.split(/\s+/).length <= 20 && !repetat(r.t));
  const H = [];
  for (const r of cand) {
    const prev = H[H.length - 1];
    if (prev && prev.p === r.p && Math.abs(prev.sz - r.sz) < 0.6 && r.y - prev.yEnd > 0 && r.y - prev.yEnd < r.sz * 1.9) {
      prev.t += ' ' + r.t; prev.yEnd = r.y; continue;
    }
    H.push({...r, yEnd: r.y});
  }
  // nivelurile: mărimile distincte, de la mare la mic (cele apropiate, împreună)
  const marimiT = [...new Set(H.map(h => h.sz))].sort((a, b) => b - a);
  const nivel = new Map();
  let lvl = 0, ult = null;
  for (const s of marimiT) { if (ult == null || ult - s > 0.6) lvl++; nivel.set(s, Math.min(lvl, 4)); ult = s; }
  // un nivel cu titluri pe aproape fiecare rând nu e de titluri (ex.: tot textul e mare)
  const cate = new Map();
  for (const h of H) cate.set(nivel.get(h.sz), (cate.get(nivel.get(h.sz)) || 0) + 1);
  const bun = h => (cate.get(nivel.get(h.sz)) || 0) <= Math.max(6, n * 3);
  const titluri = H.filter(bun).map(h => ({t: h.t.replace(/\s+/g, ' ').trim().slice(0, 160), p: h.p, n: nivel.get(h.sz), f: h.f}));
  return {titluri, scan: false};
}
