// Recall: citești o bucată, închizi, scrii ce ții minte, verifici; recapitulările vin la ~2 zile, ~o săptămână, ~6 săptămâni.
// Metoda „Read and Recall” (Tom Watchman, Zero to Finals), cu materialul împărțit pe zile.
// Totul stă pe dispozitiv: starea în localStorage, PDF-urile în IndexedDB. În APK, puntea nativă e window.RecallNativ;
// ca pagină web (iPad, iPhone) merge și fără internet prin sw.js, după ce e pusă pe ecranul principal.
import {GRAIN, interval, bucatiPentru, refaPlan, dataLocala, plusZile, zileIntre} from './impartire.mjs';
import {analizeaza, textPagina} from './analiza.mjs';

const VIEW = document.getElementById('view');
const NATIV = window.RecallNativ || null;
// iPad / iPhone (iPadOS-ul nou se dă drept Mac, dar are ecran tactil)
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const APARAT = /iPhone|iPod/.test(navigator.userAgent) ? 'iPhone' : 'iPad';
// deschisă de pe ecranul principal, ca aplicație (nu într-o filă de browser)
const ECRAN = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const LOC = NATIV ? 'pe acest telefon' : ECRAN ? 'pe acest aparat' : 'în acest browser';
// pe telefon și pe iPad: foaia de partajare a sistemului (WhatsApp, Notițe, Mail…); pe calculator: copiere
const PARTAJ = !NATIV && typeof navigator.share === 'function' && (IOS || matchMedia('(pointer: coarse)').matches);
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const azi = () => dataLocala(new Date());
const COL = new Intl.Collator('ro', {numeric: true, sensitivity: 'base'});
// datele în română, scrise de mână (nu toate WebView-urile au datele de limbă pentru ro)
const ZILE = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
const LUNI = ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sept.', 'oct.', 'nov.', 'dec.'];
const dt = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const scurt = s => { const d = dt(s); return `${d.getDate()} ${LUNI[d.getMonth()]}`; };
const ziLunga = s => `${ZILE[dt(s).getDay()]}, ${scurt(s)}`;
function cand(s) {
  const k = zileIntre(azi(), s);
  return k === 0 ? 'azi' : k === 1 ? 'mâine' : k === -1 ? 'ieri' : k > 1 && k < 7 ? ZILE[dt(s).getDay()] : scurt(s);
}
const interv = (a, b) => a === b ? scurt(a) : `${scurt(a)} – ${scurt(b)}`;
const plural = (n, unu, mai) => n === 1 ? `1 ${unu}` : `${n} ${n % 100 >= 20 || (n > 0 && n % 100 === 0) ? 'de ' : ''}${mai}`;
const punct = t => /[.!?]$/.test(t) ? t : t + '.';

// ---------- starea ----------
const LK = 'recall:v1';
const STARE0 = () => ({v: 1, materii: [], pref: {fs: 18, mod: 'text', masca: false, noapte: false, mt: 0, z: 1}});
let S = (() => {
  try {
    const o = JSON.parse(localStorage.getItem(LK));
    if (o && o.v === 1 && Array.isArray(o.materii)) return {...STARE0(), ...o, pref: {...STARE0().pref, ...(o.pref || {})}};
  } catch (e) { /* stare stricată: pornim curat */ }
  return STARE0();
})();
let tSalv = 0;
function salveaza(acum) {
  clearTimeout(tSalv);
  const f = () => {
    try { localStorage.setItem(LK, JSON.stringify(S)); chip(true); } catch (e) { chip(false); toast('Nu am putut salva: memoria aplicației e plină.'); }
  };
  if (acum) f(); else tSalv = setTimeout(f, 250);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') salveaza(true); });
addEventListener('pagehide', () => salveaza(true));
function chip(ok) { const c = $('#stare'); c.textContent = ok ? 'Salvat ' + LOC : 'Nu s-a salvat'; c.classList.toggle('bad', !ok); }

// ---------- PDF-urile, în IndexedDB ----------
const IDB = (() => {
  let p = null;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('recall', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pdf');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const tx = async (mod, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('pdf', mod);
      const r = fn(t.objectStore('pdf'));
      t.oncomplete = () => res(r && r.result);
      t.onerror = t.onabort = () => rej(t.error);
    });
  };
  return {put: (k, v) => tx('readwrite', s => s.put(v, k)), get: k => tx('readonly', s => s.get(k)), del: k => tx('readwrite', s => s.delete(k))};
})();

// ---------- pdf.js ----------
let LIB = null;
async function pdfjs() {
  if (!LIB) {
    LIB = await import('./pdfjs/pdf.min.mjs');
    LIB.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  }
  return LIB;
}
const u = p => new URL(p, import.meta.url).href;
// ca pagină web, datele binare (cmaps, fonturi, wasm) se cer din pagină, nu din worker: așa le dă sigur sw.js și fără internet
const OPT = () => ({...(NATIV ? {} : {useWorkerFetch: false}), cMapUrl: u('./pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: u('./pdfjs/standard_fonts/'), wasmUrl: u('./pdfjs/wasm/'), iccUrl: u('./pdfjs/iccs/'), enableXfa: false, verbosity: 0});
let DOC = null;
async function docPentru(fid) {
  if (DOC && DOC.fid === fid) return DOC.doc;
  if (DOC) { try { await DOC.doc.destroy(); } catch (e) {} DOC = null; }
  const blob = await IDB.get(fid);
  if (!blob) throw new Error('lipsa');
  const L = await pdfjs();
  const doc = await L.getDocument({...OPT(), data: new Uint8Array(await blob.arrayBuffer())}).promise;
  DOC = {fid, doc};
  return doc;
}

// ---------- modelul ----------
const materie = id => S.materii.find(m => m.id === id);
const fisier = (m, fid) => m.fisiere.find(f => f.id === fid);
const pagini = b => b.pana - b.de + 1;
function paginiUnice(lista) {
  const per = new Map();
  for (const b of lista) { if (!per.has(b.fid)) per.set(b.fid, new Set()); const z = per.get(b.fid); for (let p = b.de; p <= b.pana; p++) z.add(p); }
  let n = 0; for (const z of per.values()) n += z.size; return n;
}
const inceputa = b => !!(b.pas0 || b.inainte || b.citit || b.recall || b.adaugat || b.gata);
const curata = t => String(t || '').replace(/ \(continuare\)$/, '');
function titlu(b) {
  const t = b.titluri || [];
  if (!t.length) return `Paginile ${b.de}–${b.pana}`;
  if (t.length === 1) return t[0];
  return `${t[0]} · ${t[1]}${t.length > 2 ? ` (+${t.length - 2})` : ''}`;
}
const INC = {1: 'puțin', 2: 'mediu', 3: 'bine'};
const FERESTRE = [[2, 4], [7, 10], [35, 49]]; // zile după trecerea anterioară: ~48 de ore, ~o săptămână, ~6 săptămâni
function ultimaTrecere(b) {
  const r = b.rec || [];
  if (r.length) return r[r.length - 1];
  return b.gata ? {data: b.gataData, inc: b.inc} : null;
}
function urmRecap(b) {
  if (!b.gata) return null;
  const n = (b.rec || []).length;
  const t = ultimaTrecere(b);
  if (n >= FERESTRE.length && t.inc !== 1) return null;
  const [a, z] = t.inc === 1 ? FERESTRE[0] : FERESTRE[Math.min(n, FERESTRE.length - 1)];
  return {nr: n + 1, de: plusZile(t.data, a), pana: plusZile(t.data, z)};
}
const deRecapitulat = b => { const r = urmRecap(b); return r && r.de <= azi() ? r : null; };
const ziua = (m, b) => zileIntre(m.start, b.data) + 1;
const ordinePlan = m => m.bucati.map((b, i) => ({b, i})).sort((x, y) => (x.b.data || '').localeCompare(y.b.data || '') || x.i - y.i).map(x => x.b);
const urmatoarea = (m, dupa) => { const o = ordinePlan(m).filter(b => !b.gata && b !== dupa); return o[0] || null; };
const nouaBucata = x => ({id: uid(), fid: x.fid, de: x.de, pana: x.pana, titluri: x.titluri, data: ''});
const SURSA = {cuprins: 'împărțit după cuprinsul PDF-ului', titluri: 'împărțit după titlurile din text', pagini: 'n-am găsit capitole, l-am împărțit pe pagini', scan: 'e scanat (doar imagini), l-am împărțit pe pagini'};

function replanifica(m) {
  refaPlan(m.bucati, m.start, m.zile, azi(), inceputa);
}

// ---------- rute ----------
function ruta() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [v, a, b, c] = h.split('/');
  return {v: v || 'acasa', a, b, c};
}
function mergi(h) { if (location.hash.replace(/^#/, '') === h) randeaza(); else location.hash = h; }
addEventListener('hashchange', () => randeaza());

let CONF = null;   // confirmarea deschisă (ștergeri)
let EDIT = false;  // redenumirea materiei
let TINTA = null;  // materia în care intră PDF-urile alese
let IMP = null;    // importul în curs

function randeaza() {
  const r = ruta();
  inchideCititor();
  const m = r.a ? materie(r.a) : null;
  const b = m && r.b ? m.bucati.find(x => x.id === r.b) : null;
  document.body.dataset.v = r.v;
  $('#vp').setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1');
  if (r.v !== 'c') scrollTo(0, 0);
  if (r.v !== 'm') { CONF = null; EDIT = false; }
  try {
    if (r.v === 'nou') return vNou();
    if (r.v === 'm' && m) return vMaterie(m);
    if (r.v === 'b' && b) return vBucata(m, b);
    if (r.v === 'r' && b) return urmRecap(b) || b.recCur ? vRecap(m, b) : mergi(`b/${m.id}/${b.id}`);
    if (r.v === 'c' && b) return vCititor(m, b, r.c || 'c');
    if (r.v === 'n' && m) return vNotite(m);
    if (r.v === 'p' && m) return vPlan(m);
    if (r.v !== 'acasa') return mergi('');
    vAcasa();
  } finally {
    $('#foot-txt').textContent = `PDF-urile și notițele stau ${LOC}. ${NATIV ? 'Dacă dezinstalezi aplicația, se pierd.' : ECRAN ? 'Dacă ștergi aplicația de pe ecran, se pierd.' : 'Dacă ștergi datele browserului, se pierd.'}`;
  }
}

// ---------- acasă ----------
function metoda() {
  return `<ol class="metoda">
    <li><b>1</b><div><h3>Ce știi deja?</h3><p>Înainte să citești, scrii repede ce știi sau ce crezi că o să găsești. Pui „?” unde ai dubii.</p></div></li>
    <li><b>2</b><div><h3>Citește activ</h3><p>Descoperi textul puțin câte puțin, cu masca. La fiecare subtitlu te întrebi întâi ce urmează. Fără subliniat, fără notițe.</p></div></li>
    <li><b>3</b><div><h3>Închide și scrie</h3><p>Pe o pagină goală, tot ce ții minte: cuvinte cheie, bucăți scurte, săgeți între idei. Nu fraze frumoase.</p></div></li>
    <li><b>4</b><div><h3>Verifică</h3><p>Deschizi textul și completezi ce ți-a scăpat. Apoi închizi iar și îți spui din memorie ce lipsea.</p></div></li>
    <li><b>5</b><div><h3>Revino</h3><p>Peste ~2 zile, ~o săptămână și ~6 săptămâni o iei de la capăt: întâi din memorie, apoi cu textul. De fiecare dată prinzi mai multe detalii.</p></div></li>
  </ol>`;
}
function vAcasa() {
  document.title = 'Recall';
  if (!S.materii.length) {
    VIEW.innerHTML = `<div class="wrap hello">
      <p class="kick">Read &amp; Recall</p>
      <h1>Citești o bucată. Închizi. Scrii ce ții minte.</h1>
      <p class="lead">Pui PDF-urile fiecărei materii și alegi în câte zile vrei să le citești. Aplicația le împarte pe zile, după capitole. După fiecare bucată scrii din memorie ce ai învățat, apoi verifici. Recapitulările vin singure.</p>
      ${bannerEcran()}
      <div class="btns"><button class="btn" data-act="nouMaterie">Adaugă prima materie</button></div>
      ${bannerVechi()}
      ${metoda()}
    </div>`;
    return;
  }
  const A = azi();
  const rec = [], cit = [];
  for (const m of S.materii) {
    for (const b of m.bucati) { const r = deRecapitulat(b); if (r) rec.push({m, b, r}); }
    const lista = ordinePlan(m).filter(b => !b.gata && b.data <= A);
    if (lista.length) cit.push({m, lista});
  }
  rec.sort((x, y) => x.r.pana.localeCompare(y.r.pana));
  let viitor = null;
  if (!rec.length && !cit.length) {
    const c = [];
    for (const m of S.materii) {
      const b = urmatoarea(m);
      if (b) c.push({d: b.data, txt: `Următoarea bucată de citit e ${cand(b.data)}: „${esc(titlu(b))}”.`});
      for (const x of m.bucati) { const r = urmRecap(x); if (r) c.push({d: r.de, txt: `Urmează o recapitulare ${cand(r.de)}: „${esc(titlu(x))}”.`}); }
    }
    c.sort((a, b) => a.d.localeCompare(b.d));
    viitor = c[0] || null;
  }
  VIEW.innerHTML = `<div class="wrap">${bannerEcran()}
    <p class="kick">Azi</p>
    <h1>${esc(ziLunga(A))}</h1>
    ${!rec.length && !cit.length ? `<p class="lead">Azi n-ai nimic de făcut.${viitor ? ' ' + viitor.txt : ''}</p>` : ''}
    ${rec.length ? `<section class="sect"><h2 class="h2s">De recapitulat <span class="cnt">${rec.length}</span></h2><ul class="cards">${rec.map(({m, b, r}) => `
      <li class="card rec"><span class="kick">${esc(m.nume)} · recapitularea ${r.nr}</span><h3>${esc(titlu(b))}</h3>
      <p class="hint">${r.pana < A ? 'Fereastra a trecut, dar nu-i nimic: o faci acum.' : `Până ${cand(r.pana)}`} · p. ${b.de}–${b.pana}</p>
      <a class="btn acc small" href="#r/${m.id}/${b.id}">Recapitulează</a></li>`).join('')}</ul></section>` : ''}
    ${cit.length ? `<section class="sect"><h2 class="h2s">De citit</h2><ul class="cards">${cit.map(({m, lista}) => {
      const b = lista[0], rest = lista.filter(x => x.data < A).length;
      return `<li class="card"><span class="kick">${esc(m.nume)} · ziua ${ziua(m, lista[lista.length - 1])} din ${m.zile}</span><h3>${esc(titlu(b))}</h3>
      <p class="hint">${plural(lista.length, 'bucată', 'bucăți')} azi · ${plural(paginiUnice(lista), 'pagină', 'pagini')}${rest ? ` · ${rest} rămase din zilele trecute` : ''}</p>
      <a class="btn small" href="#b/${m.id}/${b.id}">${inceputa(b) ? 'Continuă' : 'Începe'}</a></li>`;
    }).join('')}</ul></section>` : ''}
    <section class="sect"><h2 class="h2s">Materiile tale</h2><ul class="mlist">${S.materii.map(m => {
      const n = m.bucati.length, g = m.bucati.filter(b => b.gata).length;
      return `<li><a class="mrow" href="#m/${m.id}"><b>${esc(m.nume)}</b><span class="hint">${n ? `${g} din ${plural(n, 'bucată', 'bucăți')} citite · ${plural(m.fisiere.length, 'PDF', 'PDF-uri')}` : 'fără PDF-uri încă'}</span>${n ? `<span class="bar"><i style="width:${Math.round(100 * g / n)}%"></i></span>` : ''}</a></li>`;
    }).join('')}</ul>
    <div class="btns"><button class="btn" data-act="nouMaterie">Materie nouă</button><button class="btn ghost" data-act="folderNou">Adaugă un folder</button></div></section>
    ${bannerVechi()}
    <details class="cum"><summary>Cum funcționează metoda</summary>${metoda()}</details>
  </div>`;
}

// ---------- notițele rămase din „Straturi” (versiunea 1 a aplicației) ----------
const SECT_VECHI = {harta: 'Harta', citire: 'Citire', intrebari: 'Întrebări', fise: 'Fișe', explica: 'Explică cuiva', recap: 'Recapitulare'};
function notiteVechi() {
  let o = null;
  try { o = JSON.parse(localStorage.getItem('efStraturi:v1:local') || 'null'); } catch (e) { o = null; }
  if (!o || !o.S) return '';
  const L = [];
  const umbla = (x, cale) => {
    if (typeof x === 'string') {
      const t = x.trim();
      if (t.length >= 3 && !/^\d{4}-\d\d-\d\d/.test(t) && !/^(gata|citit|scris|inteles|nou|ok|h|f|da|nu)$/i.test(t)) L.push(`${cale}:\n${t}`);
      return;
    }
    if (x && typeof x === 'object') for (const k of Object.keys(x)) umbla(x[k], cale ? `${cale} › ${k}` : (SECT_VECHI[k] || k));
  };
  umbla(o.S, '');
  return L.length ? 'Notițele din aplicația „Straturi” (funcția executivă)\n\n' + L.join('\n\n') : '';
}
// în Safari pe iPad/iPhone: datele rămân sigur (și aplicația merge fără internet) doar dacă e pusă pe ecranul principal
function bannerEcran() {
  if (NATIV || ECRAN || !IOS || S.pref.ecranGata) return '';
  return `<section class="panel sect ecran"><h3>Pune aplicația pe ecranul principal</h3>
    <p class="hint" style="margin-top:6px">În Safari apeși butonul de partajare (pătratul cu săgeata în sus; dacă nu-l vezi, e în meniul „…”) și alegi „Adaugă pe ecranul principal” („Add to Home Screen”). Apoi deschizi Recall doar de pe iconiță: așa rămân PDF-urile și notițele pe ${APARAT} și merge și fără internet. Ce pui aici, în Safari, nu apare în aplicația de pe ecran.</p>
    <div class="btns"><button class="btn small ghost" data-act="ecranGata">Am înțeles</button></div></section>`;
}

function bannerVechi() {
  if (S.pref.vechiGata || !notiteVechi()) return '';
  return `<section class="panel sect"><h3>Ai notițe din aplicația veche, „Straturi”</h3>
    <p class="hint" style="margin-top:6px">Aplicația nouă nu le mai folosește, dar nu le-am șters. Trimite-ți-le, ca să le ai.</p>
    <div class="btns"><button class="btn small" data-act="vechiTrimite">${NATIV || PARTAJ ? 'Trimite-mi-le' : 'Copiază-le'}</button><button class="btn small ghost" data-act="vechiGata">Ascunde</button></div></section>`;
}

// ---------- materie nouă ----------
function stepper(id, v, min = 1, max = 60) {
  return `<span class="stepper" id="${id}" data-v="${v}" data-min="${min}" data-max="${max}"><button class="ibtn" data-act="step" data-d="-1" aria-label="Mai puține">−</button><output>${v}</output><button class="ibtn" data-act="step" data-d="1" aria-label="Mai multe">+</button></span>`;
}
const grains = (sel, blocat) => Object.entries(GRAIN).map(([k, g]) => `<button data-act="seg" data-v="${k}" aria-pressed="${k === sel}"${blocat && k !== sel ? ' disabled' : ''}>${g.nume}<small>${g.desc}</small></button>`).join('');
function vNou() {
  document.title = 'Materie nouă · Recall';
  VIEW.innerHTML = `<div class="wrap">
    <a class="back" href="#">‹ Acasă</a>
    <h1>Materie nouă</h1>
    <div class="form">
      <label class="fl"><span>Cum se numește?</span><input id="fNume" maxlength="80" placeholder="de exemplu, Psihologia dezvoltării" autocomplete="off"></label>
      <div class="fl"><span>În câte zile vrei s-o citești toată?</span>${stepper('fZile', 4)}</div>
      <div class="fl"><span>Când începi?</span><div class="seg" id="fStart"><button data-act="seg" data-v="azi" aria-pressed="true">Azi</button><button data-act="seg" data-v="maine" aria-pressed="false">Mâine</button></div></div>
      <div class="fl"><span>Cât de mari să fie bucățile după care scrii?</span><div class="seg" id="fGrain">${grains('medii')}</div>
        <p class="hint">Bucățile urmează capitolele și subcapitolele din PDF. Le poți schimba până începi prima bucată.</p></div>
      <div class="fl"><span>Acum alegi materialul</span>
        <div class="btns" style="margin-top:0"><button class="btn" data-act="creeaza" data-cu="pdf">Alege PDF-urile</button><button class="btn ghost" data-act="creeaza" data-cu="folder">Alege un folder</button></div>
        <p class="hint">Din folder iau toate PDF-urile, în ordinea numelor. Dacă n-ai scris un nume, materia se numește ca folderul.</p></div>
    </div></div>`;
}
const segVal = id => $(`#${id} [aria-pressed=true]`)?.dataset.v;

// ---------- o materie ----------
function vMaterie(m) {
  document.title = m.nume + ' · Recall';
  const A = azi();
  const n = m.bucati.length;
  const ultima = plusZile(m.start, m.zile - 1);
  const tot = paginiUnice(m.bucati);
  const importa = IMP && IMP.mid === m.id;
  VIEW.innerHTML = `<div class="wrap">
    <a class="back" href="#">‹ Toate materiile</a>
    ${EDIT ? `<div class="fl"><input id="mNume" value="${esc(m.nume)}" maxlength="80"><div class="btns" style="margin-top:0"><button class="btn small" data-act="numeOk">Salvează</button><button class="btn small ghost" data-act="numeNu">Renunță</button></div></div>`
      : `<h1>${esc(m.nume)}</h1>`}
    <p class="sub">${n ? `${plural(m.zile, 'zi', 'zile')}, ${interv(m.start, ultima)} · ${plural(n, 'bucată', 'bucăți')} · ${plural(tot, 'pagină', 'pagini')}` : 'Încă n-ai pus niciun PDF.'}</p>
    <div id="imp">${htmlImport()}</div>
    ${!m.fisiere.length && !importa ? `<section class="sect panel"><h3>Pune PDF-urile materiei</h3><p class="hint" style="margin-top:6px">Le împart singur pe ${plural(m.zile, 'zi', 'zile')}, după capitole.</p><div class="btns"><button class="btn" data-act="adaugaPdf">Alege PDF-uri</button><button class="btn ghost" data-act="folder">Alege un folder</button></div></section>` : ''}
    ${n ? sectAzi(m) : ''}
    ${n ? sectPlan(m) : ''}
    ${m.fisiere.length ? sectFisiere(m) : ''}
    ${m.fisiere.length ? sectGrile(m) : ''}
    <section class="sect"><div class="btns">
      ${n ? `<a class="btn ghost" href="#n/${m.id}">Notițele mele</a><a class="btn ghost" href="#p/${m.id}">Schimbă planul</a>` : ''}
      <button class="btn ghost" data-act="numeEdit">Schimbă numele</button></div>
      ${CONF && CONF.tip === 'materie' ? `<div class="danger"><p>Ștergi materia „${esc(m.nume)}”, cu PDF-urile și notițele ei? Nu se mai pot recupera.</p><div class="btns" style="margin-top:0"><button class="btn acc" data-act="stergeMDa">Da, șterge</button><button class="btn ghost" data-act="confNu">Nu</button></div></div>`
      : `<button class="linkbtn" data-act="stergeM">Șterge materia</button>`}
    </section></div>`;
}
function sectAzi(m) {
  const A = azi();
  const lista = ordinePlan(m).filter(b => !b.gata && b.data <= A);
  const rest = lista.filter(b => b.data < A);
  const rec = m.bucati.map(b => ({b, r: deRecapitulat(b)})).filter(x => x.r);
  const urm = urmatoarea(m);
  let corp;
  if (!urm) corp = `<p class="lead">Ai citit tot materialul. Rămân recapitulările, fiecare când îi vine fereastra.</p>`;
  else if (!lista.length) corp = `<p class="lead">${m.start > A ? punct(`Începi ${cand(m.start)}`) : 'Pentru azi ai terminat.'} Următoarea bucată: „${esc(titlu(urm))}”, ${punct(cand(urm.data))}</p><div class="btns"><a class="btn ghost" href="#b/${m.id}/${urm.id}">Citește-o de pe acum</a></div>`;
  else corp = `<div class="card now"><span class="kick">Următoarea · ${plural(lista.length, 'bucată', 'bucăți')} azi, ${plural(paginiUnice(lista), 'pagină', 'pagini')}</span>
      <h3>${esc(titlu(lista[0]))}</h3><p class="hint">p. ${lista[0].de}–${lista[0].pana} · ${plural(pagini(lista[0]), 'pagină', 'pagini')}</p>
      <a class="btn" href="#b/${m.id}/${lista[0].id}">${inceputa(lista[0]) ? 'Continuă' : 'Începe'}</a></div>
    ${rest.length ? `<div class="panel" style="margin-top:12px"><p>${plural(rest.length, 'bucată a rămas', 'bucăți au rămas')} din zilele trecute. Dacă azi nu le mai prinzi pe toate, mută planul.</p><div class="btns"><button class="btn small ghost" data-act="amana">Mută ce a rămas, începând de azi</button></div></div>` : ''}`;
  const ziN = lista.length ? ziua(m, lista[lista.length - 1]) : null;
  return `<section class="sect"><h2 class="h2s">Azi${ziN ? `, ziua ${ziN} din ${m.zile}` : ''}</h2>${corp}
    ${rec.length ? `<h3 style="margin-top:18px">De recapitulat <span class="cnt">${rec.length}</span></h3><ul class="blist">${rec.map(({b, r}) => `<li><a class="brow" href="#r/${m.id}/${b.id}"><span class="st"></span><span class="bt">${esc(titlu(b))}</span><span class="bp">Recapitularea ${r.nr} · ${r.pana < A ? 'fereastra a trecut' : `până ${cand(r.pana)}`}</span></a></li>`).join('')}</ul>` : ''}
  </section>`;
}
function stBucata(b) { return b.gata ? 'f' : inceputa(b) ? 'h' : ''; }
function rand(m, b) {
  const f = m.fisiere.length > 1 ? fisier(m, b.fid) : null;
  return `<li><a class="brow" href="#b/${m.id}/${b.id}"><span class="st ${stBucata(b)}"></span><span class="bt">${esc(titlu(b))}</span><span class="bp">p. ${b.de}–${b.pana} · ${plural(pagini(b), 'pagină', 'pagini')}${f ? ' · ' + esc(f.nume) : ''}</span>${b.gata ? pastile(b) : ''}</a></li>`;
}
function pastile(b) {
  const out = [`<span class="pill c${b.inc || 2}" title="Cât de bine o știai: ${INC[b.inc] || '–'}">Citit ${scurt(b.gataData)}</span>`];
  const r = b.rec || [], urm = urmRecap(b);
  const tot = Math.max(FERESTRE.length, r.length + (urm ? 1 : 0));
  for (let i = 0; i < tot; i++) {
    if (r[i]) out.push(`<span class="pill c${r[i].inc}" title="${INC[r[i].inc]}">R${i + 1} ${scurt(r[i].data)}</span>`);
    else if (urm && urm.nr === i + 1) out.push(`<span class="pill win${urm.de <= azi() ? ' due' : ''}">R${i + 1} ${interv(urm.de, urm.pana)}</span>`);
    else out.push(`<span class="pill off">R${i + 1}</span>`);
  }
  return `<span class="pills">${out.join('')}</span>`;
}
function sectPlan(m) {
  const A = azi();
  const zile = new Map();
  for (const b of ordinePlan(m)) { if (!zile.has(b.data)) zile.set(b.data, []); zile.get(b.data).push(b); }
  return `<section class="sect"><h2 class="h2s">Planul</h2>
    <p class="hint">Bulina plină = citită. Sub ea: cât de bine o știai (roșu puțin, galben mediu, verde bine) și recapitulările R1–R3.</p>
    ${[...zile].map(([d, L]) => `<div class="day"><div class="dayh"><b>Ziua ${zileIntre(m.start, d) + 1}</b><span class="hint">${esc(ziLunga(d))} · ${plural(paginiUnice(L), 'pagină', 'pagini')}</span>${d === A ? '<span class="tag">azi</span>' : ''}</div>
      <ul class="blist">${L.map(b => rand(m, b)).join('')}</ul></div>`).join('')}
  </section>`;
}
function sectFisiere(m) {
  const cit = f => { const U = m.bucati.filter(b => b.fid === f.id); return U.length ? `${Math.min(...U.map(b => b.de))}–${Math.max(...U.map(b => b.pana))}` : `${f.dela}–${f.panala}`; };
  return `<section class="sect"><h2 class="h2s">PDF-urile</h2><ul class="flist">${m.fisiere.map(f => `<li><div><b>${esc(f.nume)}</b>
      <span class="hint">${plural(f.pagini, 'pagină', 'pagini')} · citești ${cit(f)}${f.afara && f.afara.length ? ` (fără ${esc(f.afara.map(a => a.t).join(', '))})` : ''} · ${SURSA[f.sursa] || ''}</span></div>
      ${CONF && CONF.tip === 'fis' && CONF.id === f.id ? `<span class="btns" style="margin:0"><button class="btn small acc" data-act="stergeFDa" data-f="${f.id}">Scoate-l</button><button class="btn small ghost" data-act="confNu">Nu</button></span>`
        : `<button class="linkbtn" data-act="stergeF" data-f="${f.id}">Scoate</button>`}</li>`).join('')}</ul>
    ${CONF && CONF.tip === 'fis' ? `<p class="hint" style="margin-top:8px">Se șterg și bucățile lui din plan, cu tot ce ai scris la ele.</p>` : ''}
    <div class="btns"><button class="btn small" data-act="adaugaPdf">Adaugă PDF-uri</button><button class="btn small ghost" data-act="folder">Adaugă un folder</button></div></section>`;
}
function htmlImport() {
  if (!IMP || IMP.mid !== ruta().a) return '';
  return `<div class="panel imp sect"><h3>${IMP.gata ? 'Am terminat' : 'Pregătesc PDF-urile…'}</h3><ul>${IMP.linii.map(l => `<li class="${l.ok === true ? 'ok' : l.ok === false ? 'bad' : ''}"><b>${esc(l.nume)}</b> · <span>${esc(l.stare)}</span></li>`).join('')}</ul>
    ${IMP.gata ? `<button class="linkbtn" data-act="impOk">Închide</button>` : ''}</div>`;
}
function deseneazaImport() { const el = $('#imp'); if (el) el.innerHTML = htmlImport(); }

// ---------- importul ----------
async function importa(mid, fisiere, numeFolder) {
  let m = mid ? materie(mid) : null;
  if (!m) {
    m = {id: uid(), nume: numeFolder || 'Materie nouă', creat: Date.now(), zile: 4, start: azi(), grain: 'medii', fisiere: [], bucati: []};
    S.materii.push(m);
  } else if (m.numeDinFolder && (numeFolder || fisiere.length)) {
    m.nume = numeFolder || String(fisiere[0].nume).replace(/\.pdf$/i, '');
  }
  delete m.numeDinFolder;
  fisiere = fisiere.slice().sort((a, b) => COL.compare(a.cale || a.nume, b.cale || b.nume));
  IMP = {mid: m.id, gata: false, ng: 0, nd: 0, linii: fisiere.map(f => ({nume: f.nume, stare: 'în așteptare'}))};
  salveaza(true);
  mergi(`m/${m.id}`);
  deseneazaImport();
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(() => {}); } catch (e) {}
  const noi = [];
  let L;
  try { L = await pdfjs(); } catch (e) { IMP.linii.forEach(l => { l.stare = 'nu pot deschide PDF-uri aici'; l.ok = false; }); IMP.gata = true; deseneazaImport(); return; }
  for (let i = 0; i < fisiere.length; i++) {
    const f = fisiere[i], lin = IMP.linii[i];
    if (m.fisiere.some(x => x.nume === f.nume.replace(/\.pdf$/i, '') && x.marime === f.marime)) { lin.stare = 'e deja în materie'; lin.ok = true; deseneazaImport(); continue; }
    let id = null;
    try {
      lin.stare = 'îl citesc…'; deseneazaImport();
      const buf = await f.ia();
      const u8 = new Uint8Array(buf);
      if (!String.fromCharCode(...u8.slice(0, 1024)).includes('%PDF')) throw new Error('nu e PDF');
      id = uid();
      await IDB.put(id, new Blob([u8], {type: 'application/pdf'}));
      // amprenta PDF-ului (pentru grilele incluse), înainte ca pdf.js să ia octeții în worker
      const sha = window.crypto && crypto.subtle ? hexa(await sha256(u8)) : null;
      lin.stare = 'caut capitolele…'; deseneazaImport();
      const doc = await L.getDocument({...OPT(), data: u8}).promise;
      const a = await analizeaza(doc, (p, n) => { if (p % 4 === 1 || p === n) { lin.stare = `caut titlurile… ${p}/${n}`; deseneazaImport(); } });
      await doc.destroy();
      const iv = interval(a.cuprins, a.pagini);
      const fis = {id, nume: f.nume.replace(/\.pdf$/i, ''), marime: f.marime || u8.length, pagini: a.pagini, cuprins: a.cuprins, sursa: a.sursa, dela: iv.dela, panala: iv.panala, afara: iv.afara, adaugat: Date.now(), ...(sha ? {sha} : {})};
      m.fisiere.push(fis);
      noi.push(fis);
      const gi = await grileIncluse(fis);
      IMP.ng += gi.ng; IMP.nd += gi.nd;
      lin.stare = `${plural(a.pagini, 'pagină', 'pagini')}, ${SURSA[a.sursa]}${gi.ng + gi.nd ? `, cu ${plural(gi.ng, 'grilă', 'grile')} și ${plural(gi.nd, 'întrebare', 'întrebări')}` : ''}`; lin.ok = true;
    } catch (e) {
      if (id) IDB.del(id).catch(() => {});
      lin.stare = e && e.name === 'PasswordException' ? 'e protejat cu parolă, nu-l pot deschide' : e && e.message === 'nu e PDF' ? 'nu e PDF' : 'nu l-am putut deschide';
      lin.ok = false;
    }
    deseneazaImport();
  }
  if (noi.length) {
    if (!m.bucati.some(inceputa)) m.bucati = bucatiPentru(m.fisiere, m.grain, m.zile).map(nouaBucata);
    else m.bucati.push(...bucatiPentru(noi, m.grain, 1).map(nouaBucata));
    replanifica(m);
  }
  IMP.gata = true;
  salveaza(true);
  if (ruta().a === m.id && ruta().v === 'm') randeaza();
  if (noi.length) toast(`Am împărțit ${plural(m.bucati.length, 'bucată', 'bucăți')} pe ${plural(m.zile, 'zi', 'zile')}${IMP.ng + IMP.nd ? `. Grilele sunt deja puse` : ''}.`);
}
$('#fpdf').addEventListener('change', e => {
  const fs = [...e.target.files];
  e.target.value = '';
  if (fs.length) importa(TINTA, fs.map(f => ({nume: f.name, marime: f.size, ia: () => f.arrayBuffer()})));
});
$('#fdir').addEventListener('change', e => {
  const fs = [...e.target.files].filter(f => /\.pdf$/i.test(f.name));
  const nume = (e.target.files[0] && e.target.files[0].webkitRelativePath || '').split('/')[0] || '';
  e.target.value = '';
  if (!fs.length) return toast('În folderul ăsta n-am găsit PDF-uri.');
  importa(TINTA, fs.map(f => ({nume: f.name, cale: f.webkitRelativePath, marime: f.size, ia: () => f.arrayBuffer()})), nume);
});
// răspunsul punții native după ce se alege un folder (APK)
window.__recallFolder = async r => {
  if (!r) return;
  if (r.eroare) { toast('Nu am putut citi folderul.'); return; }
  const fs = (r.fisiere || []).map(x => ({nume: String(x.nume).split('/').pop(), cale: x.nume, marime: x.marime, ia: () => fetch(x.url).then(z => { if (!z.ok) throw new Error('lipsa'); return z.arrayBuffer(); })}));
  if (!fs.length) { toast('În folderul ăsta n-am găsit PDF-uri.'); try { NATIV && NATIV.golesteImport(); } catch (e) {} return; }
  await importa(TINTA, fs, r.nume);
  try { NATIV && NATIV.golesteImport(); } catch (e) {}
};
function alegeFolder() {
  if (NATIV && NATIV.alegeFolder) NATIV.alegeFolder();
  else $('#fdir').click();
}

// ---------- o bucată: prima trecere ----------
function pas(nr, titluStep, stare, corp, opt) {
  return `<section class="step ${stare}"><div class="sh"><span class="sn">${stare === 'done' ? '✓' : nr}</span><h3>${titluStep}</h3>${opt ? `<span class="opt">${opt}</span>` : ''}</div>${corp || ''}</section>`;
}
function vBucata(m, b) {
  document.title = titlu(b) + ' · Recall';
  const f = fisier(m, b.fid);
  const ord = ordinePlan(m), i = ord.indexOf(b) + 1;
  const acum = b.gata ? 5 : !b.pas0 && !b.citit ? 1 : !b.citit ? 2 : !b.scris ? 3 : 4;
  const st = k => k < acum ? 'done' : k === acum ? 'now' : 'later';
  const win = urmRecap(b);
  const urm = urmatoarea(m, b);
  const titluri = (b.titluri || []).length > 1 ? `<ul class="cuprinde">${b.titluri.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
  VIEW.innerHTML = `<div class="wrap">
    <a class="back" href="#m/${m.id}">‹ ${esc(m.nume)}</a>
    <div class="uhead"><span class="kick">Ziua ${ziua(m, b)} · bucata ${i} din ${ord.length}</span><h1>${esc(titlu(b))}</h1>
      <p class="pages">Paginile ${b.de}–${b.pana}${m.fisiere.length > 1 && f ? ` · ${esc(f.nume)}` : ''}</p>${titluri}</div>

    ${pas(1, 'Ce știi deja?', st(1), acum === 1 ? `
      <p class="hint">Un minut, fără să deschizi textul: ce știi sau ce crezi că o să găsești aici. Cuvinte cheie, cu „?” unde ai dubii. Ajută chiar dacă nu știi nimic.</p>
      <textarea data-b="inainte" placeholder="de exemplu: inhibiție? memoria de lucru… copiii mici mai impulsivi?">${esc(b.inainte || '')}</textarea>
      <div class="btns" style="margin-top:0"><button class="btn" data-act="pas0">Mai departe</button><button class="btn ghost" data-act="pas0">Sar peste</button></div>`
      : b.inainte ? `<div class="mine dim">${esc(b.inainte)}</div>` : '', 'opțional')}

    ${pas(2, 'Citește activ', st(2), acum === 2 ? `
      <ul class="tips"><li>Pune masca: descoperi textul puțin câte puțin, derulând.</li><li>La fiecare subtitlu, întreabă-te întâi: ce crezi că scrie aici?</li><li>Fără subliniat și fără notițe. Nu-ți fie frică dacă nu înțelegi tot din prima.</li></ul>
      <div class="btns" style="margin-top:0"><a class="btn" href="#c/${m.id}/${b.id}/c">Deschide textul</a></div>
      <button class="linkbtn" data-act="citAltundeva">Am citit din carte sau de pe laptop</button>`
      : acum > 2 ? `<p class="hint">Citit. <a href="#c/${m.id}/${b.id}/c">Recitește textul</a></p>` : '')}

    ${pas(3, 'Închide și scrie ce ai învățat', st(3), acum === 3 ? `
      <p class="hint">Pagina e goală, textul e închis. Tot ce ții minte: cuvinte cheie, bucăți scurte, săgeți (→) între idei. Nu fraze frumoase și nu copiat. Ce nu-ți vine, sari. Poți dicta cu microfonul de pe tastatură.</p>
      <textarea class="big" data-b="recall" placeholder="ce ții minte…">${esc(b.recall || '')}</textarea>
      <div class="btns" style="margin-top:0"><button class="btn" data-act="scris"${(b.recall || '').trim() ? '' : ' disabled'}>Gata, verific</button></div>`
      : acum > 3 && b.recall ? `<div class="mine">${esc(b.recall)}</div>` : '')}

    ${pas(4, 'Verifică și completează', st(4), acum === 4 ? `
      <p class="hint">Deschide textul și caută ce ți-a scăpat sau ce ai greșit. Scrie aici, separat, ce adaugi. Apoi închide iar textul și spune-ți din memorie ce îți lipsea.</p>
      <div class="btns" style="margin-top:0"><a class="btn ghost" href="#c/${m.id}/${b.id}/v">Deschide textul ca să compari</a></div>
      <textarea class="add" data-b="adaugat" placeholder="ce am adăugat după ce m-am uitat…">${esc(b.adaugat || '')}</textarea>
      <details><summary>Întrebări pentru recapitulare (opțional)</summary><p class="hint">Câteva întrebări scurte despre ce e esențial, câte una pe rând. Le primești întâi la recapitulări.</p><textarea data-b="intrebari" placeholder="Care sunt cele trei componente ale EF?">${esc(b.intrebari || '')}</textarea></details>
      <div class="fl"><span>Cât de bine o știi acum?</span><div class="seg inc">${[1, 2, 3].map(v => `<button data-act="inc" data-v="${v}">${INC[v][0].toUpperCase() + INC[v].slice(1)}</button>`).join('')}</div>
      <p class="hint">Când alegi, bucata e gata. Dacă o știi puțin, recapitularea vine mai repede.</p></div>`
      : acum > 4 ? `${b.adaugat ? `<div class="mine add">${esc(b.adaugat)}</div>` : '<p class="hint">Nimic de adăugat.</p>'}` : '')}

    ${b.gata ? `<div class="doneBox"><h3>Gata bucata.</h3>
      <p>${win ? `Recapitularea ${win.nr}: între ${esc(ziLunga(win.de))} și ${esc(punct(ziLunga(win.pana)))} O găsești la „Azi” când vine fereastra.` : 'Ai făcut toate recapitulările.'}</p>
      ${nrTest(m, b) ? `<p><a href="#test" data-act="laTest">Testează-te: ${nrTest(m, b)}</a>, mai jos.</p>` : ''}
      <div class="btns" style="margin-top:4px">${urm ? `<a class="btn" href="#b/${m.id}/${urm.id}">Bucata următoare: ${esc(titlu(urm))}</a>` : ''}<a class="btn ghost" href="#c/${m.id}/${b.id}/c">Recitește bucata</a><a class="btn ghost" href="#m/${m.id}">Înapoi la plan</a></div>
      <details><summary>Modifică ce ai scris</summary>
        <div class="fl"><span>Ce știai dinainte</span><textarea data-b="inainte">${esc(b.inainte || '')}</textarea></div>
        <div class="fl"><span>Ce ai învățat (din memorie)</span><textarea data-b="recall">${esc(b.recall || '')}</textarea></div>
        <div class="fl"><span>Ce ai adăugat după verificare</span><textarea class="add" data-b="adaugat">${esc(b.adaugat || '')}</textarea></div>
        <div class="fl"><span>Întrebări pentru recapitulare</span><textarea data-b="intrebari">${esc(b.intrebari || '')}</textarea></div>
      </details></div>` : ''}
    ${b.gata ? testHtml(m, b, 'b') : ''}
  </div>`;
}

// ---------- o bucată: recapitularea ----------
function vRecap(m, b) {
  document.title = 'Recapitulare · ' + titlu(b);
  const r = urmRecap(b);
  if (!b.recCur) b.recCur = {};
  const c = b.recCur;
  if (!c.t0) c.t0 = Date.now(); // de aici încolo grilele se socotesc ca trecere nouă
  const acum = !c.pas ? 1 : 2;
  const st = k => k < acum ? 'done' : k === acum ? 'now' : 'later';
  const qs = (b.intrebari || '').split('\n').map(x => x.trim()).filter(Boolean);
  const t = ultimaTrecere(b);
  VIEW.innerHTML = `<div class="wrap">
    <a class="back" href="#m/${m.id}">‹ ${esc(m.nume)}</a>
    <div class="uhead"><span class="kick">Recapitularea ${r ? r.nr : (b.rec || []).length + 1} · ultima dată ${t ? cand(t.data) : '–'}</span><h1>${esc(titlu(b))}</h1><p class="pages">Paginile ${b.de}–${b.pana}</p></div>
    ${pas(1, 'Întâi din memorie, cu textul închis', st(1), acum === 1 ? `
      ${testHtml(m, b, 'r')}
      ${qs.length ? `<p class="hint">Răspunde-ți întâi la întrebările tale:</p><ol class="q">${qs.map(q => `<li>${esc(q)}</li>`).join('')}</ol>` : ''}
      <p class="hint">Apoi scrie tot ce-ți amintești despre bucata asta: cuvinte cheie, săgeți. Nu te uita la ce ai scris data trecută.</p>
      <textarea class="big" data-b="text" placeholder="ce ții minte…">${esc(c.text || '')}</textarea>
      <div class="btns" style="margin-top:0"><button class="btn" data-act="recPas">Mai departe</button></div>`
      : c.text ? `<div class="mine">${esc(c.text)}</div>` : '')}
    ${pas(2, 'Citește din nou și completează', st(2), acum === 2 ? `
      <p class="hint">Citește iar bucata, activ, cu masca. Caută ce ți-a scăpat și încă 2–3 detalii noi față de data trecută. Scrie-le aici.</p>
      <div class="btns" style="margin-top:0"><a class="btn ghost" href="#c/${m.id}/${b.id}/r">Deschide textul</a></div>
      <textarea class="add" data-b="adaugat" placeholder="ce am adăugat…">${esc(c.adaugat || '')}</textarea>
      <details><summary>Ce scriseseși data trecută</summary>${(() => { const prev = (b.rec || []).length ? b.rec[b.rec.length - 1] : {text: b.recall, adaugat: b.adaugat}; return `${prev.text ? `<div class="mine">${esc(prev.text)}</div>` : ''}${prev.adaugat ? `<div class="mine add" style="margin-top:8px">${esc(prev.adaugat)}</div>` : ''}`; })()}</details>
      <div class="fl"><span>Cât de bine o știi acum?</span><div class="seg inc">${[1, 2, 3].map(v => `<button data-act="recInc" data-v="${v}">${INC[v][0].toUpperCase() + INC[v].slice(1)}</button>`).join('')}</div></div>
      <button class="linkbtn" data-act="recInapoi">Înapoi la pasul 1</button>` : '')}
  </div>`;
}

// ---------- cititorul ----------
let CIT = null;
function inchideCititor() {
  if (!CIT) return;
  clearInterval(CIT.ceas);
  if (CIT.io) CIT.io.disconnect();
  CIT.urls.forEach(x => URL.revokeObjectURL(x));
  CIT = null;
}
const nrm = t => String(t || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const potriveste = (a, t) => { const x = nrm(a), y = nrm(t); return !!y && (x === y || x.startsWith(y.slice(0, 40)) || y.startsWith(x)); };
async function vCititor(m, b, mod) {
  const f = fisier(m, b.fid);
  const P = S.pref;
  const text = P.mod !== 'pagina' && f && f.sursa !== 'scan';
  const inapoi = mod === 'r' ? `#r/${m.id}/${b.id}` : `#b/${m.id}/${b.id}`;
  document.title = titlu(b) + ' · citești';
  if (!text) $('#vp').setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=5');
  CIT = {urls: [], io: null, t0: Date.now(), ceas: 0};
  VIEW.innerHTML = `<div class="wrap">
    <div class="rhead">
      <div class="rrow"><a class="ibtn" href="${inapoi}" aria-label="Înapoi">‹</a><div class="rt"><b>${esc(titlu(b))}</b><small>p. ${b.de}–${b.pana}${mod === 'v' ? ' · verifici' : mod === 'r' ? ' · recapitulezi' : ''}</small></div><span class="ceas" id="ceas">0 min</span></div>
      <div class="rtools">
        ${f && f.sursa !== 'scan' ? `<div class="seg"><button data-act="mod" data-v="text" aria-pressed="${text}">Text</button><button data-act="mod" data-v="pagina" aria-pressed="${!text}">Pagina</button></div>` : ''}
        <button class="ibtn" data-act="fs" data-d="-1" aria-label="Mai mic">A−</button><button class="ibtn" data-act="fs" data-d="1" aria-label="Mai mare">A+</button>
        <button class="ibtn" data-act="masca" aria-pressed="${!!P.masca}">Mască</button>
        <button class="ibtn" data-act="noapte" aria-pressed="${!!P.noapte}" aria-label="Fundal închis">◐</button>
      </div>
    </div>
    ${mod === 'v' && b.recall ? `<details class="scris"><summary>Ce ai scris din memorie</summary><div class="mine">${esc(b.recall)}</div></details>` : ''}
    ${mod === 'r' && b.recCur && b.recCur.text ? `<details class="scris"><summary>Ce ai scris acum din memorie</summary><div class="mine">${esc(b.recCur.text)}</div></details>` : ''}
    <div id="cont" class="${text ? 'txt' : 'pgs'}${P.noapte ? ' noapte' : ''}" style="--fs:${P.fs}px;--z:${P.z}"><p class="loading">Se deschide…</p></div>
    <div class="rend">${mod === 'c' && b.citit ? `<a class="btn wide" href="#b/${m.id}/${b.id}">Înapoi la bucată</a>`
      : mod === 'c' ? `<button class="btn wide" data-act="amCitit">Am terminat de citit</button><p class="hint">Apoi închizi textul și scrii ce ții minte.</p>`
      : `<a class="btn wide" href="${inapoi}">${mod === 'v' ? 'Înapoi la ce ai scris' : 'Înapoi la recapitulare'}</a>`}</div>
    ${P.masca ? mascaHtml() : ''}
  </div>`;
  const ceas = () => { const el = $('#ceas'); if (el && CIT) el.textContent = Math.floor((Date.now() - CIT.t0) / 60000) + ' min'; };
  CIT.ceas = setInterval(ceas, 15000);
  legaMasca();
  const cont = $('#cont');
  const eu = CIT;
  try {
    if (!f) throw new Error('lipsa');
    const doc = await docPentru(f.id);
    if (CIT !== eu) return;
    if (text) await randeazaText(doc, m, b, f, cont, eu);
    else await randeazaPagini(doc, b, cont, eu);
    if (CIT === eu) revinoLaPagina(cont);
  } catch (e) {
    if (CIT !== eu) return;
    cont.innerHTML = `<p class="hint" style="padding:20px">${e && e.message === 'lipsa' ? 'Nu mai găsesc PDF-ul pe telefon. Scoate-l din materie și pune-l din nou.' : 'Nu am putut deschide PDF-ul.'}</p>`;
  }
}
async function randeazaText(doc, m, b, f, cont, eu) {
  const parti = [];
  for (let p = b.de; p <= b.pana; p++) {
    const bl = await textPagina(doc, p, f.cuprins.filter(h => h.p === p).map(h => h.t));
    if (CIT !== eu) return;
    parti.push({p, bl});
  }
  // bucata poate începe sau se poate termina în mijlocul paginii: tăiem la titluri
  const t0 = curata((b.titluri || [])[0]);
  if (t0 && t0 !== 'Început' && !/\(continuare\)$/.test((b.titluri || [])[0])) {
    const x = parti[0].bl.findIndex(z => z.tip === 'h' && potriveste(z.t, t0));
    if (x > 0) parti[0].bl = parti[0].bl.slice(x);
  }
  const fr = m.bucati.filter(x => x.fid === b.fid);
  const urm = fr[fr.indexOf(b) + 1];
  if (urm && urm.de === b.pana && (urm.titluri || [])[0] && !/\(continuare\)$/.test(urm.titluri[0])) {
    const ult = parti[parti.length - 1];
    const x = ult.bl.findIndex(z => z.tip === 'h' && potriveste(z.t, urm.titluri[0]));
    if (x >= 0) ult.bl = ult.bl.slice(0, x);
  }
  cont.innerHTML = parti.map(({p, bl}) => `<div class="pnr" data-p="${p}">p. ${p}</div>` + (bl.length ? bl.map(z => z.tip === 'h' ? `<h4>${esc(z.t)}</h4>` : `<p${z.tip === 'mic' ? ' class="mic"' : ''}>${esc(z.t)}</p>`).join('')
    : `<p class="goala">Pe pagina asta nu e text (poate o figură sau un tabel). Treci pe „Pagina” ca s-o vezi.</p>`)).join('');
}
async function randeazaPagini(doc, b, cont, eu) {
  const figs = [];
  for (let p = b.de; p <= b.pana; p++) {
    const v = (await doc.getPage(p)).getViewport({scale: 1});
    if (CIT !== eu) return;
    figs.push(`<figure data-p="${p}" style="aspect-ratio:${v.width.toFixed(1)}/${v.height.toFixed(1)}"><img alt="Pagina ${p}"><figcaption>p. ${p}</figcaption></figure>`);
  }
  cont.innerHTML = figs.join('');
  const io = new IntersectionObserver(ents => {
    for (const e of ents) if (e.isIntersecting) { io.unobserve(e.target); deseneaza(doc, e.target, eu).catch(() => {}); }
  }, {rootMargin: '700px 0px'});
  cont.querySelectorAll('figure').forEach(x => io.observe(x));
  eu.io = io;
}
// Safari nu scrie WebP din canvas (ar ieși PNG, de câteva ori mai mare): acolo JPEG
const TIP_IMG = (() => { try { const c = document.createElement('canvas'); c.width = c.height = 1; return c.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg'; } catch (e) { return 'image/jpeg'; } })();
async function deseneaza(doc, fig, eu) {
  const p = Number(fig.dataset.p);
  const pg = await doc.getPage(p);
  const w = fig.clientWidth || 360;
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const v1 = pg.getViewport({scale: 1});
  const scale = Math.min(2600 / v1.width, (w * dpr * 1.3) / v1.width, Math.sqrt(16e6 / (v1.width * v1.height))); // iOS: canvas de cel mult ~16 milioane de pixeli
  const vp = pg.getViewport({scale});
  const c = document.createElement('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  await pg.render({canvasContext: c.getContext('2d', {alpha: false}), viewport: vp, background: 'rgb(255,255,255)'}).promise;
  const blob = await new Promise(r => c.toBlob(r, TIP_IMG, 0.9));
  c.width = c.height = 0;
  pg.cleanup();
  if (CIT !== eu || !blob) return;
  const url = URL.createObjectURL(blob);
  eu.urls.push(url);
  fig.querySelector('img').src = url;
}
const mascaHtml = () => `<div class="masca" id="masca" style="--mt:${S.pref.mt || Math.round(innerHeight * 0.55)}px"><div class="maner" id="maner" aria-label="Trage masca">⇕</div><p class="mtip">Derulează ca să descoperi textul. Trage de mâner ca s-o muți.</p></div>`;
function puneMasca(on) {
  const v = $('#masca');
  if (v) v.remove();
  if (on) { VIEW.querySelector('.wrap').insertAdjacentHTML('beforeend', mascaHtml()); legaMasca(); }
}
let POZ = null; // pagina la care citea, ca s-o regăsim după o schimbare care redesenează textul
function paginaCurenta() {
  const sus = ($('.rhead') || {getBoundingClientRect: () => ({bottom: 0})}).getBoundingClientRect().bottom + 12;
  let p = null;
  for (const el of document.querySelectorAll('#cont [data-p]')) { if (el.getBoundingClientRect().top <= sus) p = el.dataset.p; else break; }
  return p;
}
function revinoLaPagina(cont) {
  if (!POZ) return;
  const el = cont.querySelector(`[data-p="${POZ}"]`);
  POZ = null;
  if (!el) return;
  const h = ($('.rhead') || {offsetHeight: 0}).offsetHeight;
  scrollTo(0, el.getBoundingClientRect().top + scrollY - h - 6);
}
function legaMasca() {
  const h = $('#maner'), mk = $('#masca');
  if (!h || !mk) return;
  let trag = false;
  h.addEventListener('pointerdown', e => { trag = true; h.setPointerCapture(e.pointerId); e.preventDefault(); });
  h.addEventListener('pointermove', e => {
    if (!trag) return;
    const y = Math.max(140, Math.min(innerHeight - 80, e.clientY + 20));
    mk.style.setProperty('--mt', y + 'px');
    S.pref.mt = y;
  });
  const gata = () => { if (trag) { trag = false; salveaza(); } };
  h.addEventListener('pointerup', gata);
  h.addEventListener('pointercancel', gata);
}

// ---------- notițele ----------
function textNotite(m) {
  const L = [m.nume, ''];
  for (const b of ordinePlan(m)) {
    if (!(b.inainte || b.recall || b.adaugat || b.intrebari || (b.rec || []).length)) continue;
    L.push(`== ${titlu(b)} (p. ${b.de}–${b.pana}) ==`);
    if (b.inainte) L.push('Ce știam dinainte:', b.inainte, '');
    if (b.recall) L.push('Din memorie:', b.recall, '');
    if (b.adaugat) L.push('Adăugat după verificare:', b.adaugat, '');
    if (b.intrebari) L.push('Întrebări:', b.intrebari, '');
    (b.rec || []).forEach((r, i) => { L.push(`Recapitularea ${i + 1} (${scurt(r.data)}, ${INC[r.inc]}):`); if (r.text) L.push(r.text); if (r.adaugat) L.push('+ ' + r.adaugat); L.push(''); });
    L.push('');
  }
  return L.join('\n');
}
function vNotite(m) {
  document.title = 'Notițele · ' + m.nume;
  const cu = ordinePlan(m).filter(b => b.inainte || b.recall || b.adaugat || b.intrebari || (b.rec || []).length);
  VIEW.innerHTML = `<div class="wrap">
    <a class="back" href="#m/${m.id}">‹ ${esc(m.nume)}</a>
    <h1>Notițele mele</h1>
    <p class="sub">Albastru: ce ai scris din memorie. Verde: ce ai adăugat după ce te-ai uitat în text.</p>
    ${cu.length ? `<div class="btns"><button class="btn" data-act="trimite">${NATIV ? 'Trimite-le (WhatsApp, Drive…)' : PARTAJ ? 'Trimite-le (WhatsApp, Notițe…)' : 'Copiază-le pe toate'}</button></div>` : '<p class="lead">Încă n-ai scris nimic la materia asta.</p>'}
    <div class="sect">${cu.map(b => `<article class="nota"><h3>${esc(titlu(b))}</h3><p class="hint">p. ${b.de}–${b.pana} · ziua ${ziua(m, b)}${b.gata ? ` · ${INC[b.inc] || ''}` : ''}</p>
      ${b.inainte ? `<h4>Ce știai dinainte</h4><div class="mine dim">${esc(b.inainte)}</div>` : ''}
      ${b.recall ? `<h4>Din memorie</h4><div class="mine">${esc(b.recall)}</div>` : ''}
      ${b.adaugat ? `<h4>Adăugat după verificare</h4><div class="mine add">${esc(b.adaugat)}</div>` : ''}
      ${b.intrebari ? `<h4>Întrebări</h4><div class="mine dim">${esc(b.intrebari)}</div>` : ''}
      ${(b.rec || []).map((r, i) => `<h4>Recapitularea ${i + 1} · ${scurt(r.data)} · ${INC[r.inc]}</h4>${r.text ? `<div class="mine">${esc(r.text)}</div>` : ''}${r.adaugat ? `<div class="mine add">${esc(r.adaugat)}</div>` : ''}`).join('')}
    </article>`).join('')}</div></div>`;
}

// ---------- planul ----------
function vPlan(m) {
  document.title = 'Planul · ' + m.nume;
  const progres = m.bucati.some(inceputa);
  const cuProgres = fid => m.bucati.some(b => b.fid === fid && inceputa(b));
  VIEW.innerHTML = `<div class="wrap">
    <a class="back" href="#m/${m.id}">‹ ${esc(m.nume)}</a>
    <h1>Schimbă planul</h1>
    <div class="form">
      <div class="fl"><span>În câte zile citești tot?</span>${stepper('pZile', m.zile)}
        <p class="hint">Bucățile pe care nu le-ai început se reîmpart ${progres ? 'de azi' : 'de la prima zi'} până la ultima zi. Cele începute rămân unde sunt.</p></div>
      <label class="fl"><span>Prima zi</span><input type="date" id="pStart" value="${m.start}"></label>
      <div class="fl"><span>Bucățile</span><div class="seg" id="pGrain">${grains(m.grain, progres)}</div>
        ${progres ? '<p class="hint">Mărimea bucăților se schimbă doar înainte să începi prima bucată.</p>' : ''}</div>
      ${m.fisiere.map(f => `<div class="fl"><span>${esc(f.nume)}: ce pagini citești</span>
        <div class="range"><label>de la <input type="number" min="1" max="${f.pagini}" value="${f.dela}" data-f="${f.id}" data-k="dela"${cuProgres(f.id) ? ' disabled' : ''}></label><label>până la <input type="number" min="1" max="${f.pagini}" value="${f.panala}" data-f="${f.id}" data-k="panala"${cuProgres(f.id) ? ' disabled' : ''}></label></div>
        <p class="hint">Are ${plural(f.pagini, 'pagină', 'pagini')}.${f.afara && f.afara.length ? ` Am lăsat deoparte: ${esc(f.afara.map(a => `${a.t} (p. ${a.de}–${a.pana})`).join(', '))}.` : ''}</p></div>`).join('')}
      <div class="btns"><button class="btn" data-act="planAplica">Refă planul</button><a class="btn ghost" href="#m/${m.id}">Renunță</a></div>
    </div></div>`;
}
function aplicaPlan(m) {
  const zile = Number($('#pZile').dataset.v) || m.zile;
  const start = $('#pStart').value || m.start;
  const grain = segVal('pGrain') || m.grain;
  const progres = m.bucati.some(inceputa);
  let refac = false;
  for (const inp of VIEW.querySelectorAll('input[data-f]')) {
    if (inp.disabled) continue;
    const f = fisier(m, inp.dataset.f);
    const v = Math.max(1, Math.min(f.pagini, parseInt(inp.value, 10) || f[inp.dataset.k]));
    if (v !== f[inp.dataset.k]) { f[inp.dataset.k] = v; refac = true; }
  }
  for (const f of m.fisiere) if (f.dela > f.panala) [f.dela, f.panala] = [f.panala, f.dela];
  m.zile = zile; m.start = start;
  if (!progres && (refac || grain !== m.grain)) {
    m.grain = grain;
    m.bucati = bucatiPentru(m.fisiere, m.grain, m.zile).map(nouaBucata);
  } else if (refac) {
    // doar fișierele neîncepute își refac bucățile, pe locul lor
    for (const f of m.fisiere) {
      if (m.bucati.some(b => b.fid === f.id && inceputa(b))) continue;
      const k = m.bucati.findIndex(b => b.fid === f.id);
      const noi = bucatiPentru([f], m.grain, 1).map(nouaBucata);
      m.bucati = m.bucati.filter(b => b.fid !== f.id);
      m.bucati.splice(k < 0 ? m.bucati.length : k, 0, ...noi);
    }
  }
  replanifica(m);
  salveaza(true);
  toast('Am refăcut planul.');
  mergi(`m/${m.id}`);
}

// ---------- grile și întrebări deschise (le scrie Claude din PDF; aplicația doar le arată) ----------
// Pachetul stă pe PDF (f.pachet): deschise [{id, q, r, p}], grile [{id, q, v[], c, e, p}]; „p” = pagina din fișier.
// O bucată ia întrebările de pe paginile ei, deci planul se poate reface oricând. Răspunsurile stau pe materie, în m.rasp.
const LIT = 'ABCDE';
const amprenta = t => { let h = 2166136261; for (const ch of String(t)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
let TINTA_F = null; // {mid, fid}: PDF-ul căruia îi adăugăm grilele
let LIPIRE = null;  // PDF-ul la care e deschisă căsuța „Lipește răspunsul”
function citestePachet(txt) {
  let s = String(txt || '').trim();
  const bloc = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (bloc) s = bloc[1];
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i < 0 || j < i) throw new Error('n-am găsit grilele în text');
  let o;
  try { o = JSON.parse(s.slice(i, j + 1)); } catch (e) { throw new Error('textul nu e întreg, poate s-a tăiat la copiere'); }
  const nr = x => x != null && x !== '' && Number.isFinite(Number(x)) ? Math.round(Number(x)) : null;
  const tx = x => typeof x === 'string' ? x.trim() : '';
  const deschise = [], grile = [];
  for (const d of Array.isArray(o.deschise) ? o.deschise : []) {
    const q = tx(d && (d.q || d.intrebare)), r = tx(d && (d.r || d.raspuns)), p = nr(d && (d.p ?? d.pagina));
    if (q && p) deschise.push({q, r, p});
  }
  for (const g of Array.isArray(o.grile) ? o.grile : []) {
    const q = tx(g && (g.q || g.intrebare));
    const v = Array.isArray(g && (g.v || g.variante)) ? (g.v || g.variante).map(tx).filter(Boolean) : [];
    let c = g ? (g.c ?? g.corect) : null;
    c = typeof c === 'string' && /^\s*[A-Ea-e]\s*$/.test(c) ? LIT.indexOf(c.trim().toUpperCase()) : nr(c);
    const p = nr(g && (g.p ?? g.pagina));
    if (q && v.length >= 2 && v.length <= 5 && c != null && c >= 0 && c < v.length && p) grile.push({q, v, c, e: tx(g.e || g.explicatie), p});
  }
  if (!deschise.length && !grile.length) throw new Error('n-am găsit nicio grilă sau întrebare cu pagina ei');
  return {deschise, grile};
}
// corecteaza: întrebările care există deja își iau pagina și textul din pachet (la grilele incluse, care au paginile bune)
function adaugaPachet(f, pk, corecteaza = false) {
  const P = f.pachet || (f.pachet = {deschise: [], grile: []});
  const are = new Map([...P.deschise, ...P.grile].map(x => [x.id, x]));
  let nd = 0, ng = 0, afara = 0;
  for (const d of pk.deschise) {
    if (d.p < 1 || d.p > f.pagini) { afara++; continue; }
    const id = 'd' + amprenta(f.id + '|' + d.q);
    const x = {id, q: d.q.slice(0, 600), r: d.r.slice(0, 3000), p: d.p};
    if (are.has(id)) { if (corecteaza) Object.assign(are.get(id), x); continue; }
    are.set(id, x); nd++;
    P.deschise.push(x);
  }
  for (const g of pk.grile) {
    if (g.p < 1 || g.p > f.pagini) { afara++; continue; }
    const id = 'g' + amprenta(f.id + '|' + g.q + '|' + g.v.join('|'));
    const x = {id, q: g.q.slice(0, 600), v: g.v.map(y => y.slice(0, 400)), c: g.c, e: g.e.slice(0, 1500), p: g.p};
    if (are.has(id)) { if (corecteaza) Object.assign(are.get(id), x); continue; }
    are.set(id, x); ng++;
    P.grile.push(x);
  }
  P.adaugat = Date.now();
  return {nd, ng, afara};
}

// ---------- grile incluse: pentru PDF-urile cunoscute, grilele vin cu aplicația (grile-incluse.json) ----------
// Fiecare pachet e criptat cu amprenta PDF-ului lui (SHA-256 din octeți): îl poate citi doar cine are exact acel PDF.
// Se pun singure la import și, pentru PDF-urile puse mai demult, la pornire. Paginile lor sunt cele bune pentru acel PDF.
const hexa = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const sha256 = x => crypto.subtle.digest('SHA-256', typeof x === 'string' ? new TextEncoder().encode(x) : x);
const din64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let INCLUSE = null;
const incluse = () => INCLUSE || (INCLUSE = fetch(u('./grile-incluse.json'))
  .then(r => r.ok ? r.json() : {pachete: []}).then(o => Array.isArray(o.pachete) ? o.pachete : [])
  .catch(() => { INCLUSE = null; return []; }));
async function grileIncluse(f) {
  const zero = {nd: 0, ng: 0};
  try {
    if (!(window.crypto && crypto.subtle)) return zero;
    const lista = await incluse();
    if (!lista.length) return zero;
    if (!f.sha) {
      const bl = await IDB.get(f.id);
      if (!bl) return zero;
      f.sha = hexa(await sha256(await bl.arrayBuffer()));
    }
    const id = hexa(await sha256('recall-grile-id:' + f.sha)).slice(0, 32);
    const e = lista.find(x => x.id === id);
    if (!e || f.incluse === e.v) return zero;
    const cheie = await crypto.subtle.importKey('raw', await sha256('recall-grile-cheie:' + f.sha), 'AES-GCM', false, ['decrypt']);
    const txt = new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: din64(e.iv)}, cheie, din64(e.ct)));
    const r = adaugaPachet(f, citestePachet(txt), true);
    f.incluse = e.v;
    return r;
  } catch (err) { return zero; }
}
// la pornire: PDF-urile puse înainte de versiunea asta (sau grile incluse noi pentru ele)
async function verificaIncluse() {
  let ng = 0, nd = 0, schimbat = false, aplicat = false, unde = null;
  for (const m of S.materii) for (const f of m.fisiere) {
    const sha = f.sha, inc = f.incluse;
    const r = await grileIncluse(f);
    if (f.sha !== sha) schimbat = true;
    if (f.incluse !== inc) schimbat = aplicat = true;
    if (r.ng + r.nd) { ng += r.ng; nd += r.nd; unde = m; }
  }
  if (!schimbat) return;
  salveaza(true);
  if (aplicat) randeaza();
  if (ng + nd) toast(`Am pus grilele pentru „${unde.nume}”: ${plural(ng, 'grilă', 'grile')} și ${plural(nd, 'întrebare', 'întrebări')}.`);
}
function incarcaPachet(txt) {
  const m = TINTA_F && materie(TINTA_F.mid), f = m && fisier(m, TINTA_F.fid);
  if (!f) return;
  let pk;
  try { pk = citestePachet(txt); } catch (e) { toast(`Nu merge: ${e.message}.`); return; }
  const r = adaugaPachet(f, pk);
  LIPIRE = null;
  salveaza(true);
  randeaza();
  toast(r.nd + r.ng ? `Am adăugat ${plural(r.ng, 'grilă', 'grile')} și ${plural(r.nd, 'întrebare', 'întrebări')}${r.afara ? `. ${plural(r.afara, 'are', 'au')} pagini care nu sunt în PDF și le-am lăsat deoparte` : ''}.` : 'Le aveai deja pe toate.');
}
$('#fjson').addEventListener('change', async e => {
  const fl = e.target.files[0];
  e.target.value = '';
  if (!fl) return;
  try { incarcaPachet(await fl.text()); } catch (err) { toast('Nu am putut citi fișierul.'); }
});
function cerereClaude(m, f) {
  const U = m.bucati.filter(b => b.fid === f.id);
  const de = U.length ? Math.min(...U.map(b => b.de)) : f.dela, pana = U.length ? Math.max(...U.map(b => b.pana)) : f.panala;
  return `Îți atașez un PDF: „${f.nume}”, ${f.pagini} pagini. Învăț din el cu aplicația Recall și vreau grile și întrebări deschise, ca să mă testez după fiecare bucată citită.

Reguli:
1. Paginile le numeri după fișierul PDF: prima pagină a fișierului e 1, chiar dacă pe pagină e tipărit alt număr.
2. Acoperă textul de la pagina ${de} la ${pana}. La fiecare subcapitol: 3–5 grile și 2–3 întrebări deschise.
3. Grila: o întrebare, 4 variante, una singură corectă. Variantele greșite să pară plauzibile, dar să fie clar greșite după text. Toate variantele să aibă cam aceeași lungime și același nivel de detaliu: răspunsul corect să nu se ghicească pentru că e cel mai lung. Pune răspunsul corect la litere diferite (A, B, C, D). Adaugă o explicație scurtă, de 1–2 propoziții.
4. Întrebarea deschisă cere înțelegere (de ce, cum, ce dovedește, care e diferența), cu un răspuns model de 2–4 propoziții.
5. „p” e pagina din PDF unde se află răspunsul.
6. În română, cu diacritice. Nu copia pasaje lungi din text.
7. Răspunde doar cu JSON-ul, într-un singur bloc de cod, în formatul de mai jos. Dacă nu încape tot, oprește-te după un subcapitol întreg și scrie sub bloc de la ce pagină continui; îți cer apoi restul.

{"tip": "recall-intrebari", "v": 1, "pdf": ${JSON.stringify(f.nume)}, "pagini": ${f.pagini},
 "grile": [{"q": "întrebarea", "v": ["varianta A", "varianta B", "varianta C", "varianta D"], "c": "B", "e": "de ce e corect B", "p": 12}],
 "deschise": [{"q": "întrebarea", "r": "răspunsul model", "p": 12}]}`;
}
function sectGrile(m) {
  return `<section class="sect" id="grile"><h2 class="h2s">Grile și întrebări</h2>
    <p class="hint">După fiecare bucată te testezi cu grile și cu întrebări care au răspuns. Le scrie Claude din PDF: copiezi cererea, o lipești într-un chat cu Claude și atașezi PDF-ul, apoi pui aici tot ce îți răspunde.</p>
    <ul class="flist">${m.fisiere.map(f => { const P = f.pachet, are = P && (P.grile.length || P.deschise.length); return `<li class="gfis"><div><b>${esc(f.nume)}</b>
      <span class="hint">${are ? `${plural(P.grile.length, 'grilă', 'grile')} · ${plural(P.deschise.length, 'întrebare', 'întrebări')}` : 'încă fără grile'}</span></div>
      <div class="btns" style="margin:4px 0 0"><button class="btn small ghost" data-act="cerereClaude" data-f="${f.id}">Copiază cererea pentru Claude</button><button class="btn small ghost" data-act="lipesteDeschide" data-f="${f.id}">Lipește răspunsul</button><button class="btn small ghost" data-act="jsonFisier" data-f="${f.id}">Din fișier</button></div>
      ${LIPIRE === f.id ? `<div class="fl lip"><textarea id="lipire" placeholder="lipește aici tot răspunsul lui Claude"></textarea><div class="btns" style="margin-top:0"><button class="btn small" data-act="lipesteOk" data-f="${f.id}">Adaugă</button><button class="btn small ghost" data-act="lipesteNu">Renunță</button></div></div>` : ''}
    </li>`; }).join('')}</ul></section>`;
}
function intrebariBucata(m, b) {
  const f = fisier(m, b.fid), P = f && f.pachet;
  const aici = x => x.p >= b.de && x.p <= b.pana;
  return {grile: P ? P.grile.filter(aici) : [], deschise: P ? P.deschise.filter(aici) : []};
}
function nrTest(m, b) {
  const {grile, deschise} = intrebariBucata(m, b);
  return [grile.length ? plural(grile.length, 'grilă', 'grile') : '', deschise.length ? plural(deschise.length, 'întrebare', 'întrebări') : ''].filter(Boolean).join(' și ');
}
function gasesteIntrebare(m, id) {
  for (const f of m.fisiere) { const P = f.pachet; if (!P) continue; const x = P.grile.find(g => g.id === id) || P.deschise.find(d => d.id === id); if (x) return x; }
  return null;
}
// ctx: 'b' = după bucată (toate), 'r' = în recapitulare (întâi ce ai greșit; cel mult 6 grile și 4 întrebări)
function testHtml(m, b, ctx) {
  let {grile: G, deschise: D} = intrebariBucata(m, b);
  const R = m.rasp || {};
  const t0 = ctx === 'r' ? ((b.recCur && b.recCur.t0) || 0) : (b.testT0 || 0);
  if (ctx === 'r') {
    const greu = x => { const r = R[x.id]; return !r ? 1 : (r.gr || 0) * 2 + (r.inc === 1 ? 3 : r.inc === 2 ? 1.5 : 0); };
    G = G.map((x, i) => [x, greu(x), i]).sort((a, z) => z[1] - a[1] || a[2] - z[2]).slice(0, 6).map(x => x[0]);
    D = D.map((x, i) => [x, greu(x), i]).sort((a, z) => z[1] - a[1] || a[2] - z[2]).slice(0, 4).map(x => x[0]);
  }
  if (!G.length && !D.length) {
    return ctx === 'r' ? '' : `<section class="sect panel test" id="test"><h3>Grile și întrebări</h3><p class="hint" style="margin-top:6px">Pentru paginile astea n-ai încă grile. Le poate scrie Claude din PDF: în pagina materiei, la „Grile și întrebări”, ai cererea gata de copiat.</p><div class="btns"><a class="btn small ghost" href="#m/${m.id}">Mergi la materie</a></div></section>`;
  }
  const mod = ctx === 'r' ? 'r' : 'v';
  const raspG = g => { const r = R[g.id]; return r && r.t >= t0 && r.v != null ? r : null; };
  const date = G.filter(raspG), bune = date.filter(g => raspG(g).ok).length;
  const pag = p => `<button class="linkbtn pg" data-act="laPagina" data-p="${p}" data-m="${mod}">p. ${p}</button>`;
  return `<section class="sect test" id="test"><h2 class="h2s">${ctx === 'r' ? 'Întâi grilele și întrebările' : 'Testează-te'}</h2>
    ${G.length ? `<h3>Grile${date.length ? ` <span class="scor">${bune} din ${date.length} corecte</span>` : ''}</h3>
    <ol class="grile">${G.map(g => { const r = raspG(g); return `<li class="g${r ? (r.ok ? ' ok' : ' bad') : ''}"><p class="gq">${esc(g.q)}</p>
      <div class="gv">${g.v.map((v, k) => `<button data-act="grila" data-q="${g.id}" data-v="${k}"${r ? ` class="${k === g.c ? 'corect' : k === r.v ? 'gresit' : ''}" disabled` : ''}><b>${LIT[k]}</b><span>${esc(v)}</span></button>`).join('')}</div>
      ${r ? `<p class="ge"><b>${r.ok ? 'Corect.' : `Greșit. Corect e ${LIT[g.c]}.`}</b> ${esc(g.e || '')} ${pag(g.p)}</p>` : ''}</li>`; }).join('')}</ol>` : ''}
    ${D.length ? `<h3>Întrebări deschise</h3><p class="hint">Răspunde întâi din memorie, scris sau în gând, apoi uită-te la răspuns.</p>
    ${listaDeschise(D.slice(0, 5))}${D.length > 5 ? `<details class="maimulte"${MAI.has(b.id) ? ' open' : ''} data-b="${b.id}"><summary>Încă ${plural(D.length - 5, 'întrebare', 'întrebări')}</summary>${listaDeschise(D.slice(5))}</details>` : ''}` : ''}
    ${ctx === 'b' && (date.length || D.some(d => (R[d.id] || {}).vazut >= t0 && (R[d.id] || {}).vazut)) ? `<div class="btns"><button class="btn small ghost" data-act="testDinNou">Ia-o de la capăt</button></div>` : ''}
  </section>`;
  function listaDeschise(L) {
    return `<ol class="deschise">${L.map(d => { const r = R[d.id] || {}; const vazut = r.vazut >= t0 && r.vazut, text = r.tt >= t0 ? r.text || '' : '', inc = r.ti >= t0 ? r.inc : 0; return `<li class="d"><p class="gq">${esc(d.q)}</p>
      ${vazut ? `${text ? `<div class="mine">${esc(text)}</div>` : ''}<div class="model">${esc(d.r || 'Caută răspunsul în text.')} ${pag(d.p)}</div>
        <div class="seg inc dinc">${[3, 2, 1].map(v => `<button data-act="deschisaInc" data-q="${d.id}" data-v="${v}" aria-pressed="${inc === v}">${['', 'Nu știam', 'Pe jumătate', 'Știam'][v]}</button>`).join('')}</div>`
      : `<textarea data-r="${d.id}" placeholder="răspunsul tău (dacă vrei să-l scrii)…">${esc(text)}</textarea><button class="btn small ghost" data-act="arata" data-q="${d.id}">Arată răspunsul</button>`}</li>`; }).join('')}</ol>`;
  }
}
// „Încă N întrebări” rămâne deschis cât răspunde (testul se redesenează la fiecare răspuns)
const MAI = new Set();
document.addEventListener('toggle', e => { const d = e.target; if (d.matches && d.matches('details.maimulte')) d.open ? MAI.add(d.dataset.b) : MAI.delete(d.dataset.b); }, true);
function redeseneazaTest(m, b) {
  const el = $('#test');
  if (!el) return randeaza();
  el.outerHTML = testHtml(m, b, ruta().v === 'r' ? 'r' : 'b');
}

// ---------- acțiuni ----------
function copiaza(t) {
  const vechi = () => {
    const ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => true, () => vechi());
  return Promise.resolve(vechi());
}
// notițele pleacă prin aplicația nativă (APK), prin foaia de partajare (iPad, telefon) sau se copiază (calculator)
function trimiteText(titlu, t) {
  const copie = () => copiaza(t).then(ok => toast(ok ? 'Am copiat notițele.' : 'Nu am putut copia notițele.'));
  if (NATIV && NATIV.trimite) { NATIV.trimite(titlu, t); return; }
  if (PARTAJ) { navigator.share({title: titlu, text: t}).catch(e => { if (!e || e.name !== 'AbortError') copie(); }); return; }
  copie();
}
let tToast = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(tToast); tToast = setTimeout(() => el.classList.remove('on'), 2800); }
function curent() { const r = ruta(); const m = r.a ? materie(r.a) : null; const b = m && r.b ? m.bucati.find(x => x.id === r.b) : null; return {r, m, b}; }

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const {r, m, b} = curent();
  const act = el.dataset.act;
  switch (act) {
    case 'nouMaterie': return mergi('nou');
    case 'folderNou': TINTA = null; return alegeFolder();
    case 'seg': { const g = el.parentElement; g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === el))); return; }
    case 'step': {
      const s = el.closest('.stepper'); const v = Math.max(+s.dataset.min, Math.min(+s.dataset.max, Number(s.dataset.v) + Number(el.dataset.d)));
      s.dataset.v = v; s.querySelector('output').textContent = v; return;
    }
    case 'creeaza': {
      const nume = $('#fNume').value.trim();
      const mm = {id: uid(), nume: nume || 'Materie nouă', creat: Date.now(), zile: Number($('#fZile').dataset.v) || 4,
        start: segVal('fStart') === 'maine' ? plusZile(azi(), 1) : azi(), grain: segVal('fGrain') || 'medii', fisiere: [], bucati: []};
      if (!nume) mm.numeDinFolder = true;
      S.materii.push(mm); salveaza(true);
      TINTA = mm.id;
      if (el.dataset.cu === 'folder') alegeFolder(); else $('#fpdf').click();
      return mergi(`m/${mm.id}`);
    }
    case 'adaugaPdf': TINTA = m.id; return $('#fpdf').click();
    case 'folder': TINTA = m ? m.id : null; return alegeFolder();
    case 'impOk': IMP = null; return randeaza();
    case 'numeEdit': EDIT = true; randeaza(); { const i = $('#mNume'); if (i) { i.focus(); i.select(); } } return;
    case 'numeNu': EDIT = false; return randeaza();
    case 'numeOk': { const v = $('#mNume').value.trim(); if (v) m.nume = v; EDIT = false; salveaza(true); return randeaza(); }
    case 'stergeM': CONF = {tip: 'materie'}; return randeaza();
    case 'stergeF': CONF = {tip: 'fis', id: el.dataset.f}; return randeaza();
    case 'confNu': CONF = null; return randeaza();
    case 'stergeMDa': {
      m.fisiere.forEach(f => IDB.del(f.id).catch(() => {}));
      S.materii = S.materii.filter(x => x !== m); CONF = null; salveaza(true); toast('Am șters materia.'); return mergi('');
    }
    case 'stergeFDa': {
      const fid = el.dataset.f;
      IDB.del(fid).catch(() => {});
      if (DOC && DOC.fid === fid) { DOC.doc.destroy().catch(() => {}); DOC = null; }
      m.fisiere = m.fisiere.filter(f => f.id !== fid);
      m.bucati = m.bucati.filter(x => x.fid !== fid);
      if (!m.bucati.some(inceputa) && m.fisiere.length) m.bucati = bucatiPentru(m.fisiere, m.grain, m.zile).map(nouaBucata);
      replanifica(m);
      CONF = null; salveaza(true); return randeaza();
    }
    case 'amana': {
      const A = azi();
      const rest = m.bucati.filter(x => !x.gata && x.data < A);
      if (!rest.length) return;
      const k = zileIntre(rest.map(x => x.data).sort()[0], A);
      m.bucati.forEach(x => { if (!x.gata) x.data = plusZile(x.data, k); });
      m.zile += k; salveaza(true); toast(`Am mutat ce a rămas cu ${plural(k, 'zi', 'zile')}.`); return randeaza();
    }
    case 'pas0': b.pas0 = Date.now(); salveaza(true); return randeaza();
    case 'citAltundeva': b.citit = Date.now(); b.pas0 = b.pas0 || Date.now(); salveaza(true); return randeaza();
    case 'amCitit': b.citit = Date.now(); b.pas0 = b.pas0 || Date.now(); salveaza(true); return mergi(`b/${m.id}/${b.id}`);
    case 'scris': if (!(b.recall || '').trim()) return; b.scris = Date.now(); salveaza(true); return randeaza();
    case 'inc': {
      b.inc = Number(el.dataset.v); b.gata = Date.now(); b.gataData = azi(); salveaza(true); randeaza();
      const t = nrTest(m, b) && $('#test');
      if (t) scrollTo(0, t.getBoundingClientRect().top + scrollY - 12);
      return toast(t ? 'Gata bucata. Acum grilele.' : 'Gata bucata.');
    }
    case 'recPas': b.recCur.pas = 2; salveaza(true); return randeaza();
    case 'recInapoi': b.recCur.pas = 0; salveaza(true); return randeaza();
    case 'recInc': {
      const c = b.recCur || {};
      (b.rec || (b.rec = [])).push({data: azi(), t: Date.now(), text: c.text || '', adaugat: c.adaugat || '', inc: Number(el.dataset.v)});
      delete b.recCur; salveaza(true);
      const w = urmRecap(b);
      toast(w ? `Următoarea: între ${scurt(w.de)} și ${punct(scurt(w.pana))}` : 'Ai terminat recapitulările la bucata asta.');
      return mergi(`m/${m.id}`);
    }
    case 'trimite': {
      return trimiteText(m.nume + ' – notițe', textNotite(m));
    }
    case 'planAplica': return aplicaPlan(m);
    case 'vechiTrimite': {
      return trimiteText('Notițe din Straturi', notiteVechi());
    }
    case 'vechiGata': S.pref.vechiGata = true; salveaza(true); return randeaza();
    case 'laTest': { e.preventDefault(); const t = $('#test'); if (t) scrollTo(0, t.getBoundingClientRect().top + scrollY - 12); return; }
    case 'grila': {
      const g = m && gasesteIntrebare(m, el.dataset.q);
      if (!g || !b) return;
      const v = Number(el.dataset.v), ok = v === g.c, R = m.rasp || (m.rasp = {}), vechi = R[g.id] || {};
      R[g.id] = {v, ok, t: Date.now(), n: (vechi.n || 0) + 1, gr: (vechi.gr || 0) + (ok ? 0 : 1)};
      salveaza(true);
      return redeseneazaTest(m, b);
    }
    case 'arata': {
      if (!m || !b) return;
      const R = m.rasp || (m.rasp = {}), id = el.dataset.q, ta = document.querySelector(`textarea[data-r="${id}"]`), acum = Date.now();
      R[id] = {...(R[id] || {}), vazut: acum, ...(ta && ta.value.trim() ? {text: ta.value.slice(0, 5000), tt: acum} : {})};
      salveaza(true);
      return redeseneazaTest(m, b);
    }
    case 'deschisaInc': {
      if (!m || !b) return;
      const R = m.rasp || (m.rasp = {}), id = el.dataset.q;
      R[id] = {...(R[id] || {}), inc: Number(el.dataset.v), ti: Date.now()};
      salveaza(true);
      return redeseneazaTest(m, b);
    }
    case 'testDinNou': if (!b) return; b.testT0 = Date.now(); salveaza(true); return redeseneazaTest(m, b);
    case 'laPagina': if (!m || !b) return; POZ = String(el.dataset.p); return mergi(`c/${m.id}/${b.id}/${el.dataset.m || 'v'}`);
    case 'cerereClaude': {
      const f = m && fisier(m, el.dataset.f);
      if (!f) return;
      copiaza(cerereClaude(m, f)).then(ok => toast(ok ? 'Am copiat cererea. Deschide Claude, atașează PDF-ul și lipește-o.' : 'Nu am putut copia cererea.'));
      return;
    }
    case 'lipesteDeschide': LIPIRE = el.dataset.f; randeaza(); { const t = $('#lipire'); if (t) { scrollTo(0, t.getBoundingClientRect().top + scrollY - 120); t.focus(); } } return;
    case 'lipesteNu': LIPIRE = null; randeaza(); { const g = $('#grile'); if (g) scrollTo(0, g.getBoundingClientRect().top + scrollY - 12); } return;
    case 'lipesteOk': TINTA_F = {mid: m.id, fid: el.dataset.f}; return incarcaPachet(($('#lipire') || {}).value || '');
    case 'jsonFisier': TINTA_F = {mid: m.id, fid: el.dataset.f}; return $('#fjson').click();
    case 'ecranGata': S.pref.ecranGata = true; salveaza(true); return randeaza();
    case 'mod': if (S.pref.mod === el.dataset.v) return; POZ = paginaCurenta(); S.pref.mod = el.dataset.v; salveaza(); return randeaza();
    case 'fs': {
      const cont = $('#cont');
      if (cont && cont.classList.contains('pgs')) {
        const Z = [1, 1.35, 1.7, 2.1]; const i = Math.max(0, Math.min(Z.length - 1, Z.indexOf(S.pref.z) + Number(el.dataset.d)));
        POZ = paginaCurenta(); S.pref.z = Z[i] || 1; salveaza(); return randeaza();
      }
      S.pref.fs = Math.max(14, Math.min(28, S.pref.fs + 2 * Number(el.dataset.d))); salveaza();
      if (cont) cont.style.setProperty('--fs', S.pref.fs + 'px');
      return;
    }
    case 'masca': S.pref.masca = !S.pref.masca; salveaza(); el.setAttribute('aria-pressed', String(S.pref.masca)); return puneMasca(S.pref.masca);
    case 'noapte': S.pref.noapte = !S.pref.noapte; salveaza(); { const c = $('#cont'); if (c) c.classList.toggle('noapte', S.pref.noapte); el.setAttribute('aria-pressed', String(S.pref.noapte)); } return;
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.matches('textarea[data-r]')) {
    const {m} = curent();
    if (!m) return;
    const R = m.rasp || (m.rasp = {}), id = el.dataset.r;
    R[id] = {...(R[id] || {}), text: el.value.slice(0, 5000), tt: Date.now()};
    return salveaza();
  }
  if (!el.matches('textarea[data-b]')) return;
  const {r, b} = curent();
  if (!b) return;
  const v = el.value.slice(0, 30000);
  if (r.v === 'r') (b.recCur || (b.recCur = {}))[el.dataset.b] = v;
  else b[el.dataset.b] = v;
  if (el.dataset.b === 'recall') { const k = $('[data-act=scris]'); if (k) k.disabled = !v.trim(); }
  salveaza();
});

chip(true);
randeaza();
verificaIncluse();

// ---------- fără internet: doar ca pagină web (în APK fișierele sunt deja în aplicație) ----------
if (!NATIV && 'serviceWorker' in navigator && location.hostname !== 'appassets.androidplatform.net' &&
    (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
