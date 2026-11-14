/* Simulatore Casa Sila: the model shared by the website (index.html) and casabot on the Shield (Node).
   Zones and rent estimates, reading an ad's text, purchase costs, Italian and Swiss taxes, mortgage, and the
   comparison with an ETF. Browser: <script src="core.js"></script> gives window.SilaCore.
   Node: const SilaCore = require('./core.js'). No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SilaCore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  let nf; try { nf = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' }); nf.format(1000); } catch (e) { nf = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 }); }
  const eur = v => nf.format(Math.round(v)) + ' €';
  const signedEur = v => (v > 0 ? '+' : v < 0 ? '−' : '') + nf.format(Math.abs(Math.round(v))) + ' €';
  const num = (v, d = 0) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : d; };

  const FIXED = { notary: 2000, mortgageFixed: 2300, maint: 0.01, sellCost: 0.0366, ter: 0.002, imuRate: 0.0106, maxLtv: 0.6, minLoan: 100000 };
  // Costs anyone can switch off or change: amounts for all houses (in st), and each house's own amounts (st.costPer).
  const COST_BASE = { notary: 2000, mortFixed: 2300, imuPct: 1.06, maintPct: 1, sellPct: 3.66 };
  const COST_DEF = { furnish: 2000, renewal: 600, fixedCosts: 1300, agencyPct: 3 };
  const BASE = { stockRet: 7, growth: 0, cgTax: 0, etfTax: 0.6, varPct: 30, famWeeks: 3.5, weekValue: 800, famNights: 10, rate: 4.0, taxReturn: 250, chProg: 10 };
  const CUSTOM = { id: '__custom', name: 'Casa personalizzata (valori manuali)', price: 50000, sqm: 60, beds: 4, adr: 100, nights: 60,
    rendita: 0, agencyPct: 0, fixedCosts: 1300, furnish: 2000, renewal: 600, cedolare: 21, ltYears: 0, ltRent: 0 };

  // Settings a new viewer starts from (the page keeps its own copy in localStorage).
  function defaults() {
    return Object.assign({ houseId: CUSTOM.id, price: 50000, down: 40000, cap: 50000, years: 20, nights: 60, adr: 100, compare: 'cash',
      touched: false, fixNights: 80, bidMode: 'zone', per: {}, beHidden: [], costOff: {}, costPer: {} }, BASE, COST_BASE);
  }

  function nameFromUrl(url) {
    try { const u = new URL(url); const host = u.hostname.replace(/^www\./, '').split('.')[0]; const id = (u.pathname.match(/(\d{5,})/) || [])[1]; return 'Annuncio ' + host + (id ? ' ' + id : ''); }
    catch (e) { return 'Annuncio senza nome'; }
  }

  // ---------- zone estimate: € a notte and nights a year from the zone and the size ----------
  // Values for a 2-bedroom holiday flat (4–6 guests). Camigliatello and Croce di Magara (Spezzano della Sila) rest on
  // 2025–26 short-term-rental data (AirROI, Airbtics, Likibu); Villaggio Palumbo on 2026 listing prices (Likibu);
  // the other zones are scaled from these by how touristy they are.
  // Matching: a locality (re) beats a municipality name (reC); among localities the one named first wins
  // ("Croce di Magara, 3 min da Camigliatello" is Croce di Magara); on a tie the earlier zone in this list wins.
  const ZONES = [
    { label: 'Camigliatello Silano, centro', short: 'Camigliatello centro', re: /camigliatello.*\bcentr|\bcentr\w*.*camigliatello|via(?:le)? della repubblica/i, not: /fuori|periferi|lontan/i, adr: 125, nights: 85, q: 'data' },
    { label: 'Camigliatello Silano', short: 'Camigliatello', re: /camigliatello|monte curcio|\btasso\b|campo san lorenzo|colle ?lungo|zagaria/i, adr: 120, nights: 80, q: 'data' },
    { label: 'Croce di Magara', short: 'Croce di Magara', re: /magara/i, adr: 115, nights: 75, q: 'data' },
    { label: 'Moccone, Fago del Soldato', short: 'Moccone', re: /moccone|fago del soldato/i, adr: 105, nights: 60, q: 'est' },
    { label: 'Lorica, Lago Arvo', short: 'Lorica', re: /lorica|\barvo\b|cavaliere|botte donato/i, adr: 110, nights: 70, q: 'est' },
    { label: 'Villaggio Palumbo, Lago Ampollino, Trepidò', short: 'Villaggio Palumbo', re: /palumbo|ampollino|trepid/i, reC: /cotronei/i, adr: 95, nights: 70, q: 'partial' },
    { label: 'Lago Cecita, Cupone, Silvana Mansio', short: 'Lago Cecita', re: /cecita|cupone|mansio|righio/i, adr: 100, nights: 55, q: 'est' },
    { label: 'Villaggio Mancuso, Sila Piccola', short: 'Villaggio Mancuso', re: /mancuso|racise|buturo|sila piccola/i, reC: /taverna/i, adr: 95, nights: 55, q: 'est' },
    { label: 'San Giovanni in Fiore', short: 'San Giovanni in Fiore', reC: /san giovanni in fiore/i, adr: 85, nights: 45, q: 'est' },
    { label: 'Spezzano della Sila, località non indicata', reC: /spezzano della sila|casali del manco/i, adr: 105, nights: 60, q: 'comune', hide: true },
    { label: 'Paesi della Presila', reC: /presila|spezzano piccolo|celico|rovito|pedace|aprigliano|lappano|zumpano|pietrafitta|\btrenta\b|\bmagli\b/i, adr: 80, nights: 40, q: 'est' },
  ];
  // Best zone for a text: { z, rank } with rank 0 = a locality is named, 1 = only a municipality; null = no zone.
  function bestZone(t) {
    let best = null;
    ZONES.forEach((z, i) => {
      if (z.not && z.not.test(t)) return;
      [[z.re, 0], [z.reC, 1]].forEach(([re, rank]) => {
        const m = re && re.exec(t); if (!m) return;
        const key = [rank, m.index, i];
        if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) best = { z, key };
      });
    });
    return best ? { z: best.z, rank: best.key[0] } : null;
  }
  const matchZone = t => { const b = bestZone(String(t || '')); return b ? b.z : null; };
  const zoneRank = t => { const b = t ? bestZone(String(t)) : null; return b ? b.rank : 2; };
  const ZONE_OTHER = { label: 'altra zona della Sila', adr: 100, nights: 60, q: 'other' };
  const ZONE_SRC = {
    data: 'Da dati 2025–26 sugli affitti brevi a Spezzano della Sila (AirROI, Airbtics, Likibu), riportati alla zona e alla dimensione.',
    partial: 'Prezzo dagli annunci 2026 a Villaggio Palumbo (Likibu); le notti sono stimate.',
    est: 'Mancano dati locali: è ricavata da Camigliatello e Villaggio Palumbo in base a quanto la zona è turistica. Prendila come ordine di grandezza.',
    comune: 'La zona indica solo il comune: scegli la località dall’elenco (Camigliatello, Croce di Magara, Moccone…) per una stima più precisa.',
    other: 'Zona non riconosciuta: stima generica per la Sila. Scegli la località più vicina dall’elenco per una stima più precisa.'
  };
  const ZONE_SPREAD = { data: [0.1, 0.2], partial: [0.15, 0.25], est: [0.2, 0.3], comune: [0.2, 0.3], other: [0.25, 0.35] };
  const ADR_K = [0.7, 0.82, 1, 1.2, 1.35, 1.5], NIGHTS_K = [1.05, 1.05, 1, 0.92, 0.85, 0.85];
  const r5 = v => Math.round(v / 5) * 5;
  // Size in bedrooms: the bedrooms if known (0 = monolocale), else from the surface, else from the beds.
  function sizeOf(bedrooms, sqm, beds) {
    if (bedrooms !== null && bedrooms !== undefined) return { b: bedrooms, txt: bedrooms === 0 ? 'monolocale' : bedrooms + (bedrooms === 1 ? ' camera' : ' camere') };
    if (sqm > 0) return { b: sqm < 35 ? 0 : sqm < 55 ? 1 : sqm < 80 ? 2 : sqm < 110 ? 3 : 4, txt: sqm + ' m²' };
    if (beds > 0) return { b: beds <= 2 ? 0 : beds <= 4 ? 1 : beds <= 6 ? 2 : beds <= 8 ? 3 : 4, txt: beds + ' posti letto' };
    return { b: 2, txt: null };
  }
  function zoneEstimate(zoneText, bedrooms, sqm, beds) {
    const t = String(zoneText || '').trim(); if (!t) return null;
    const z = matchZone(t) || ZONE_OTHER;
    const s = sizeOf(bedrooms, sqm, beds); const i = Math.min(5, Math.max(0, Math.round(s.b)));
    const adr = r5(z.adr * ADR_K[i]), nights = Math.min(365, r5(z.nights * NIGHTS_K[i])); const u = ZONE_SPREAD[z.q];
    return { z, s, adr, nights, adrLo: r5(adr * (1 - u[0])), adrHi: r5(adr * (1 + u[0])), nLo: r5(nights * (1 - u[1])), nHi: Math.min(365, r5(nights * (1 + u[1]))) };
  }

  const posInt = v => { const n = typeof v === 'number' ? v : parseInt(String(v == null ? '' : v).replace(/[^\d]/g, ''), 10); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
  function mdToText(md) {
    return String(md || '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^[ \t]*\|?[ \t:|-]*-[ \t:|-]*\|?[ \t]*$/gm, '')
      .replace(/[ \t]*\|[ \t]*/g, '\n')
      .replace(/^[ \t]*#{1,6}[ \t]*/gm, '')
      .replace(/^[ \t]*[-*+][ \t]+/gm, '')
      .replace(/\*\*|__/g, '')
      .replace(/\\([\\`*_{}\[\]()#+\-.!])/g, '$1')
      .replace(/\n{3,}/g, '\n\n');
  }

  // ---------- reading an ad: every field the form can take ----------
  // Works on the page text of immobiliare.it ("Label" then the value on the next line), idealista ("3 locali",
  // "Label: value", a "Posizione" block) and on pasted text; Claude fills what the patterns miss.
  const TYPE_ROOMS = { monolocale: 1, bilocale: 2, trilocale: 3, quadrilocale: 4, pentalocale: 5 };
  const ROOMS_TYPE = ['', 'Monolocale', 'Bilocale', 'Trilocale', 'Quadrilocale', 'Pentalocale'];
  const euroNum = s => { const m = String(s == null ? '' : s).match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?/); return m ? parseFloat(m[0].replace(/\./g, '').replace(',', '.')) : 0; };
  const intOf = s => { const m = String(s == null ? '' : s).match(/\d+/); return m ? parseInt(m[0], 10) : null; };
  const yesNo = s => s == null ? null : /^s[iì](?![a-z])/i.test(s) ? true : /^no(?![a-z])/i.test(s) ? false : null;
  const cap1 = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  // A labelled value, in any of the shapes ad pages take once turned into text:
  //   "Label" with the value on the next non-empty line (immobiliare.it in a browser),
  //   "Label: value" (idealista), or "Label" glued to its value on one line, e.g. "Locali3", "ArredatoSì" (Firecrawl).
  // Every occurrence is tried in page order and the first value that `ok` accepts wins. Labels may use "." as a wildcard.
  function lineVal(t, label, ok) {
    // the label in any letter case; the glued value must start with a digit, € or a capital letter (case-sensitive)
    const lab = label.split('').map(c => /[a-zà-ù]/i.test(c) ? '[' + c.toLowerCase() + c.toUpperCase() + ']' : c).join('');
    const forms = [
      new RegExp('^[ \\t]*' + lab + '[ \\t]*:?[ \\t]*\\n(?:[ \\t]*\\n)*[ \\t]*([^\\n]+)', 'gm'),
      new RegExp('^[ \\t]*' + lab + '[ \\t]*:[ \\t]*([^\\n]+)', 'gm'),
      new RegExp('^[ \\t]*' + lab + '[ \\t]*([0-9€A-ZÀ-Ý][^\\n]*)$', 'gm'),
    ];
    const found = [];
    forms.forEach(re => { let m; while ((m = re.exec(t))) found.push({ at: m.index, v: m[1].trim() }); });
    found.sort((a, b) => a.at - b.at);
    const hit = found.find(f => f.v && (!ok || ok(f.v)));
    return hit ? hit.v : null;
  }
  const isNum = v => /^\d/.test(v) && v.length < 24;
  const isYesNo = v => yesNo(v) !== null;
  // First locality named in the text that is not just a distance reference ("3 minuti da Camigliatello").
  function localityIn(t) {
    let best = null;
    ZONES.forEach((z, i) => {
      if (!z.re) return;
      const re = new RegExp(z.re.source, 'gi'); let m;
      while ((m = re.exec(t))) {
        const pre = t.slice(Math.max(0, m.index - 30), m.index);
        if (/(\bda|\bdal|\bdalla|\bdai|\bdagli|vicin\w*\s+a|minut\w*\s+da|km\s+da|pressi\s+di|verso)\s*$/i.test(pre)) continue;
        if (z.not && z.not.test(t.slice(m.index, m.index + 80))) continue;
        if (!best || m.index < best.idx || (m.index === best.idx && i < best.i)) best = { z, idx: m.index, i, name: m[0] };
        break;
      }
    });
    return best;
  }
  function regexExtract(text) {
    const t = String(text || '').replace(/\r/g, '').replace(/ /g, ' ');
    const o = {};
    for (const lab of ['Prezzo dell.immobile', 'Prezzo']) { const v = euroNum(lineVal(t, lab, v => euroNum(v) >= 1000)); if (v >= 1000) { o.price = v; break; } }
    if (!o.price) { const re = /€\s*(\d{1,3}(?:\.\d{3})+)(?!\s*\/)|(\d{1,3}(?:\.\d{3})+)\s*€(?!\s*\/)/g; let m; while ((m = re.exec(t))) { const v = euroNum(m[1] || m[2]); if (v >= 5000) { o.price = v; break; } } }
    const sq = intOf(lineVal(t, 'Superficie', isNum)) || intOf((t.match(/(\d{2,4})\s*m²\s*commerciali/i) || [])[1]) || intOf((t.match(/(\d{2,4})\s*(?:m²|mq|m2)(?![\w/])/i) || [])[1]);
    if (sq >= 15 && sq <= 2000) o.sqm = sq;
    const roomType = (t.match(/\b(monolocale|bilocale|trilocale|quadrilocale|pentalocale)\b/i) || [])[1];
    const locali = intOf(lineVal(t, 'Locali', isNum)) || intOf((t.match(/^[ \t]*(\d+)[ \t]*locali\b/im) || [])[1]) || (roomType ? TYPE_ROOMS[roomType.toLowerCase()] : null);
    if (locali) o.locali = locali;
    let camere = intOf(lineVal(t, 'Camere da letto', isNum)) ?? intOf((t.match(/^[ \t]*(\d+)[ \t]*camer[ae] da letto/im) || [])[1]);
    if (camere !== null && camere !== undefined && locali && camere >= locali) camere = Math.max(0, locali - 1); // never more bedrooms than rooms
    if (camere !== null && camere !== undefined) o.bedrooms = camere; else if (locali) o.bedrooms = Math.max(0, locali - 1);
    const ba = intOf(lineVal(t, 'Bagni', isNum)) || intOf((t.match(/^[ \t]*(\d+)[ \t]*bagn[oi]\b/im) || [])[1]); if (ba && ba < 10) o.baths = ba;
    const bd = intOf(lineVal(t, 'Posti letto', isNum)) || intOf((t.match(/^[ \t]*(\d+)[ \t]*posti letto/im) || [])[1]); if (bd && bd < 40) o.beds = bd;
    const rd = t.match(/rendita(?: catastale)?[ \t]*:?[ \t]*\n?[ \t]*(?:€[ \t]*)?(\d[\d.,]*)/i); if (rd) { const v = euroNum(rd[1]); if (v >= 20 && v <= 10000) o.rendita = v; }
    const cv = lineVal(t, 'Spese condominio') || lineVal(t, 'Spese condominiali') || (t.match(/spese condominial[ei][^\n\d€]{0,20}(€?\s*\d[\d.,]*\s*€?[^\n]{0,15})/i) || [])[1];
    if (cv && euroNum(cv) > 0) { const v = euroNum(cv); o.condoMonth = /anno|annu/i.test(cv) ? Math.round(v / 12) : v; }
    else if (/nessuna spesa condominial|senza spese condominial|nessun(?:a)? spes[ae] di condominio/i.test(t)) o.condoMonth = 0;
    // floor, lift, furniture, heating, state, energy class, year, outdoor spaces
    const pv = lineVal(t, 'Piano', v => /^(\d|terra|rialzato|seminterrato|ultimo|attico|t\b)/i.test(v)); const pm = t.match(/\b(piano terra|piano rialzato|seminterrato|ultimo piano|\d+\s*[º°]?\s*piano)\b/i);
    const fl = pv || (pm && pm[1]); if (fl) o.floor = /^\d/.test(fl) ? intOf(fl) + 'º piano' : fl.toLowerCase();
    const tot = intOf(lineVal(t, 'Piani edificio')); if (tot) o.floorsTot = tot;
    const ev = yesNo(lineVal(t, 'Ascensore', isYesNo)); o.elevator = ev !== null ? ev : /senza ascensore/i.test(t) ? false : /con ascensore/i.test(t) ? true : null;
    const av = lineVal(t, 'Arredato', v => isYesNo(v) || /parz|cucina/i.test(v));
    if (av) o.furnished = /parz|cucina/i.test(av) ? 'parz' : yesNo(av) === true ? 'si' : yesNo(av) === false ? 'no' : null;
    if (!o.furnished) {
      if (/non arredat|senza arredo|vuoto di mobili/i.test(t)) o.furnished = 'no';
      else if (/parzialmente arredat|semi.?arredat|solo cucina/i.test(t)) o.furnished = 'parz';
      else { const re = /\b(?:completamente |totalmente )?arredat[oa]\b|ammobiliat|con (?:tutti i )?mobili|compreso (?:di|degli) (?:mobili|arredi)/gi; let m;
        while ((m = re.exec(t))) { if (!/cucina\s*$/i.test(t.slice(Math.max(0, m.index - 10), m.index))) { o.furnished = 'si'; break; } } }
    }
    const hv = lineVal(t, 'Riscaldamento', v => v.length < 40) || (t.match(/riscaldamento\s+(autonomo|centralizzato|a pavimento|a pellet|a legna|a gas|a metano)/i) || [])[1]; if (hv) o.heating = hv.toLowerCase();
    const en = lineVal(t, 'Classe energetica', v => v.length < 40) || lineVal(t, 'Certificazione energetica', v => v.length < 40); if (en && en.length < 40) o.energy = en.toLowerCase();
    const sv = lineVal(t, 'Stato', v => v.length < 40 && !/^(dell|del|di)\b/i.test(v)) || (t.match(/^(buono stato|ottimo stato|da ristrutturare|ristrutturato|nuovo \/ in costruzione|in costruzione)$/im) || [])[1];
    if (sv && sv.length < 40) o.condition = sv.toLowerCase().replace(/\s*\/\s*/g, '/');
    const yv = intOf(lineVal(t, 'Anno di costruzione', isNum)) || intOf((t.match(/costruit[oa] nel(?:l')?\s*(\d{4})/i) || [])[1]); if (yv >= 1800 && yv <= 2035) o.year = yv;
    // Outdoor spaces and extras: a feature line on its own (idealista) or "Label" + "Sì" (immobiliare.it); "Label" + "No" is skipped.
    const ex = []; const exRe = /^[ \t]*(terrazzo|balcone|giardino privato|giardino comune|giardino|box auto|box|posto auto|cantina|caminetto|camino)[ \t]*$/gim; let em;
    while ((em = exRe.exec(t))) {
      const next = (t.slice(em.index + em[0].length).match(/^\s*\n\s*([^\n]*)/) || [])[1] || '';
      if (yesNo(next.trim()) === false) continue;
      ex.push(em[1].toLowerCase().replace(/^box$/, 'box auto'));
    }
    if (ex.length) o.extras = [...new Set(ex)];
    // seller, commission, current tenant
    const ins = lineVal(t, 'Inserzionista'), pro = lineVal(t, 'Professionista');
    if ((ins && /^privat/i.test(ins)) || (!pro && /^[ \t]*privato[ \t]*$/im.test(t))) o.private_seller = true;
    else if (pro || ins) { o.private_seller = false; o.agency = (pro || ins).slice(0, 60); }
    const fee = t.match(/provvigione[^\n%]{0,40}?(\d+(?:[.,]\d+)?)\s*%/i); if (fee) { const v = euroNum(fee[1]); if (v > 0 && v <= 10) o.agencyFee = v; }
    if (/\b(?:attualmente|gi[aà]|ora)\s+(?:locat|affittat)|\b(?:locato|affittato)\s+(?:a|con)\s|\bcon inquilino|\bmess[oa] a reddito|\bcontratto di locazione in corso/i.test(t)) {
      o.rented = true;
      const r = t.match(/(?:canone|affitto|locat[oa] a|affittat[oa] a)[^\n€\d]{0,30}(?:€\s*)?(\d[\d.,]*)\s*(?:€\s*)?(?:\/|al|a)\s*mese/i); if (r && euroNum(r[1]) > 0) o.rentMonth = euroNum(r[1]);
    }
    // where: immobiliare.it heading, idealista "Posizione" block, else the title; then the locality named in the description
    const head = t.match(/^(monolocale|bilocale|trilocale|quadrilocale|pentalocale|appartamento|attico|mansarda|villetta|villa|casa indipendente|casa|rustico|baita|chalet|loft)\s+([^\n]*,[^\n]*)$/im);
    const po = t.match(/^[ \t]*Posizione[ \t]*\n\s*([^\n]+)\n\s*([^\n]+)/im);
    const title = ((t.match(/^Title:\s*(.+)$/m) || [])[1] || '').replace(/\s+[—–-]\s+idealista.*$/i, '').trim();
    let zone = head ? head[2].trim() : po ? po[1].trim() + ', ' + po[2].trim() : (title.match(/\bin vendita in\s+(.+)$/i) || [])[1] || null;
    if (zoneRank(zone) > 0) {
      const loc = localityIn(t);
      if (loc) { const nm = loc.name.trim(), sh = loc.z.short || '';
        zone = (sh.toLowerCase().includes(nm.toLowerCase()) ? sh : cap1(nm) + (sh ? ', ' + sh : '')) + (zone ? ', ' + zone : ''); }
    }
    if (zone) o.zone = zone.slice(0, 120);
    o.typeWord = roomType ? cap1(roomType.toLowerCase()) : (head ? cap1(head[1].toLowerCase()) : null);
    o.rawTitle = (head ? head[0] : title).slice(0, 80) || null;
    return o;
  }
  const AI_PROMPT = 'Estrai i dati di un annuncio immobiliare in vendita dal testo qui sotto. Rispondi solo con un oggetto JSON con queste chiavi (null se l’annuncio non lo dice, non inventare): '
    + 'zone (string: indirizzo, frazione o località e comune; scrivi sempre la frazione se l’annuncio la nomina, es. Camigliatello Silano, Croce di Magara, Lorica; ignora le località citate solo come distanza, es. "a 3 minuti da"), '
    + 'price (numero in euro, prezzo di vendita), sqm (superficie commerciale in m²), bedrooms (camere da letto; se c’è solo il numero di locali usa locali meno 1), beds (posti letto), baths (bagni), '
    + 'rendita (rendita catastale in euro), condo_month (spese condominiali al mese in euro; 0 se l’annuncio dice che non ci sono), furnished ("si", "parziale" o "no"), '
    + 'rented (true se adesso c’è un inquilino), rent_month (affitto attuale al mese in euro), private_seller (true se vende un privato, false se un’agenzia), agency_name (nome dell’agenzia), agency_fee_pct (provvigione in %), '
    + 'floor (string, es. "2º piano"), elevator (true/false), heating (string, es. "autonomo"), energy_class (string), condition (string, es. "buono stato"), year_built (numero), extras (array di string: balcone, terrazzo, giardino, box auto, cantina, caminetto), '
    + 'notes (string in italiano, al massimo 160 caratteri: altre cose utili o da verificare alla visita, senza ripetere i campi sopra). '
    + 'Esempio: {"zone":"Viale della Repubblica 66, Camigliatello Silano, Spezzano della Sila","price":46000,"sqm":48,"bedrooms":1,"beds":null,"baths":1,"rendita":null,"condo_month":0,"furnished":"si","rented":true,"rent_month":250,'
    + '"private_seller":false,"agency_name":"Gaglio Immobiliare","agency_fee_pct":null,"floor":"1º piano","elevator":false,"heating":null,"energy_class":"in corso","condition":"buono stato","year_built":null,"extras":["giardino comune"],"notes":"Villetta di 4 unità con saletta comune e camino"}\n\nTesto dell’annuncio:\n';
  // What the patterns found wins; Claude fills the gaps (and a zone that names the locality beats one that names only the comune).
  function mergeAi(rx, ai) {
    const x = Object.assign({}, rx); if (!ai) return x;
    const has = v => v !== undefined && v !== null && v !== '';
    const take = (k, v) => { if (!has(x[k]) && has(v)) x[k] = v; };
    const pos = v => { const n = posInt(v); return n || null; };
    take('price', pos(ai.price)); take('sqm', pos(ai.sqm)); take('beds', pos(ai.beds)); take('baths', pos(ai.baths)); take('rendita', pos(ai.rendita));
    if (has(ai.bedrooms) && Number.isFinite(Number(ai.bedrooms))) take('bedrooms', Math.max(0, Math.round(Number(ai.bedrooms))));
    if (typeof ai.zone === 'string' && ai.zone.trim() && (!x.zone || zoneRank(ai.zone) < zoneRank(x.zone))) x.zone = ai.zone.trim().slice(0, 120);
    if (has(ai.condo_month) && Number.isFinite(Number(ai.condo_month)) && Number(ai.condo_month) >= 0) take('condoMonth', Math.round(Number(ai.condo_month)));
    if (typeof ai.furnished === 'string') take('furnished', /^s/i.test(ai.furnished) ? 'si' : /^p/i.test(ai.furnished) ? 'parz' : /^n/i.test(ai.furnished) ? 'no' : null);
    if (ai.rented === true) take('rented', true);
    take('rentMonth', pos(ai.rent_month));
    if (typeof ai.private_seller === 'boolean') take('private_seller', ai.private_seller);
    if (typeof ai.agency_name === 'string') take('agency', ai.agency_name.trim().slice(0, 60));
    if (has(ai.agency_fee_pct) && Number(ai.agency_fee_pct) > 0 && Number(ai.agency_fee_pct) <= 10) take('agencyFee', Number(ai.agency_fee_pct));
    if (typeof ai.floor === 'string') take('floor', ai.floor.trim().toLowerCase().slice(0, 30));
    if (typeof ai.elevator === 'boolean' && x.elevator === null) x.elevator = ai.elevator;
    if (typeof ai.heating === 'string') take('heating', ai.heating.trim().toLowerCase().slice(0, 30));
    if (typeof ai.energy_class === 'string') take('energy', ai.energy_class.trim().toLowerCase().slice(0, 30));
    if (typeof ai.condition === 'string') take('condition', ai.condition.trim().toLowerCase().slice(0, 40));
    if (Number(ai.year_built) >= 1800 && Number(ai.year_built) <= 2035) take('year', Math.round(Number(ai.year_built)));
    if (Array.isArray(ai.extras) && !x.extras) x.extras = ai.extras.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim().toLowerCase()).slice(0, 6);
    if (typeof ai.notes === 'string' && ai.notes.trim()) x.aiNotes = ai.notes.trim().slice(0, 200);
    return x;
  }
  // Name for the list, and the facts that go into the notes.
  function finishExtract(x) {
    const z = x.zone ? matchZone(x.zone) : null;
    const type = x.typeWord || (x.locali >= 1 && x.locali <= 5 ? ROOMS_TYPE[x.locali] : x.bedrooms >= 0 && x.bedrooms <= 4 ? ROOMS_TYPE[x.bedrooms + 1] : null);
    if (type && z && z.short) x.title = type + ' a ' + z.short + (x.sqm ? ' · ' + x.sqm + ' m²' : '');
    else if (x.rawTitle) x.title = x.rawTitle;
    const f = [];
    if (x.floor) f.push(x.floor + (x.floorsTot ? ' su ' + x.floorsTot : '') + (x.elevator === false ? ', senza ascensore' : x.elevator ? ', con ascensore' : ''));
    else if (x.elevator !== null && x.elevator !== undefined) f.push(x.elevator ? 'con ascensore' : 'senza ascensore');
    if (x.furnished) f.push({ si: 'arredato', parz: 'parzialmente arredato', no: 'non arredato' }[x.furnished]);
    if (x.heating) f.push('riscaldamento ' + x.heating);
    if (x.condition) f.push(x.condition);
    if (x.energy) f.push('classe energetica ' + x.energy);
    if (x.year) f.push('costruito nel ' + x.year);
    if (x.extras && x.extras.length) f.push(x.extras.join(', '));
    if (x.condoMonth !== undefined && x.condoMonth !== null) f.push(x.condoMonth > 0 ? 'condominio ' + x.condoMonth + ' €/mese' : 'nessuna spesa condominiale');
    if (x.rented) f.push('c’è un inquilino' + (x.rentMonth ? ' (' + x.rentMonth + ' €/mese)' : ''));
    if (x.agency) f.push('agenzia ' + x.agency); else if (x.private_seller) f.push('vende un privato');
    if (x.aiNotes) f.push(x.aiNotes);
    x.facts = f;
    return x;
  }
  // Fill only what is still empty or at the form's default, so nothing typed by hand is overwritten.
  const furnishFor = (furnished, rooms) => furnished === 'si' ? 1500 : furnished === 'parz' ? 1500 + 600 * rooms : 1500 + 1200 * rooms;
  function planFill(cur, x) {
    const upd = {}, got = [];
    const empty = v => !(num(v) > 0);
    const set = (k, v, label) => { upd[k] = v; if (label) got.push(label); };
    if (x.price >= 1000 && !(num(cur.price) >= 1000)) set('price', x.price, eur(x.price));
    if (x.sqm > 0 && empty(cur.sqm)) set('sqm', x.sqm, x.sqm + ' m²');
    if (x.bedrooms !== undefined && x.bedrooms !== null && empty(cur.bedrooms) && x.bedrooms > 0) set('bedrooms', x.bedrooms, x.bedrooms + (x.bedrooms === 1 ? ' camera' : ' camere'));
    if (x.baths > 0 && empty(cur.baths)) set('baths', x.baths, x.baths + (x.baths === 1 ? ' bagno' : ' bagni'));
    if (x.beds > 0 && empty(cur.beds)) set('beds', x.beds, x.beds + ' posti letto');
    if (x.zone && !String(cur.zone || '').trim()) set('zone', x.zone, 'zona');
    if (x.title && (!String(cur.name || '').trim() || /^Annuncio /.test(cur.name))) set('name', x.title.slice(0, 80), 'nome');
    if (x.rendita > 0 && empty(cur.rendita)) set('rendita', x.rendita, 'rendita catastale ' + eur(x.rendita));
    if (num(cur.agencyPct, 3) === 3) {
      if (x.private_seller === true) set('agencyPct', 0, 'vende un privato: niente provvigione');
      else if (x.agencyFee > 0 && x.agencyFee !== 3) set('agencyPct', x.agencyFee, 'provvigione ' + x.agencyFee + '%');
    }
    if (x.condoMonth > 0 && num(cur.fixedCosts, 1300) === 1300) set('fixedCosts', 1300 + Math.round(12 * x.condoMonth), 'costi fissi con ' + x.condoMonth + ' €/mese di condominio');
    if (x.furnished && num(cur.furnish, 2000) === 2000) {
      const rooms = x.locali || (x.bedrooms >= 0 ? x.bedrooms + 1 : 2);
      set('furnish', furnishFor(x.furnished, rooms), 'allestimento ' + eur(furnishFor(x.furnished, rooms)) + ' (' + ({ si: 'arredato', parz: 'parzialmente arredato', no: 'da arredare' }[x.furnished]) + ')');
    }
    if (x.rented && x.rentMonth > 0 && empty(cur.ltYears) && empty(cur.ltRent)) { set('ltYears', 1); set('ltRent', Math.round(12 * x.rentMonth), 'inquilino a ' + x.rentMonth + ' €/mese per 1 anno'); }
    if (x.facts && x.facts.length && !/Dall.annuncio:/.test(cur.notes || '')) set('notes', ((cur.notes ? String(cur.notes).trim() + ' · ' : '') + 'Dall’annuncio: ' + x.facts.join(' · ')).slice(0, 600), 'note (' + x.facts.length + ' dettagli)');
    return { upd, got };
  }

  // ---------- model: everything that depends on the settings (the page's `st`, read at call time) ----------
  function model(st) {
    const costOff = k => !!(st.costOff && st.costOff[k]);
    const cnum = k => Math.max(0, num(st[k], COST_BASE[k]));
    // a house's cost amount: the viewer's own value, else the ad's, else the default
    const hc = (h, k) => { const o = st.costPer && st.costPer[h.id]; const v = o ? num(o[k], NaN) : NaN; return Number.isFinite(v) ? v : num(h[k], COST_DEF[k]); };
    function buyCosts(h, price) {
      const rendita = num(h.rendita) > 0 ? num(h.rendita) : price * 0.007;
      const buyOff = costOff('buy');
      const registro = buyOff ? 0 : Math.max(1000, 0.09 * rendita * 126) + 100;
      const notary = buyOff ? 0 : cnum('notary');
      const agency = buyOff ? 0 : price * hc(h, 'agencyPct') / 100 * 1.22;
      const furnish = costOff('furnish') ? 0 : hc(h, 'furnish');
      return { rendita, registro, notary, agency, furnish, fixedBuy: registro + notary + agency + furnish };
    }
    // the mortgage's own costs: 2% substitute tax (second home) plus bank appraisal, processing and the mortgage deed
    const mortFee = loan => loan > 0 && !costOff('buy') ? 0.02 * loan + cnum('mortFixed') : 0;
    // Down payment that a cash budget allows: everything in cash when it fits, otherwise the budget minus purchase and mortgage costs.
    function downForCap(h, price, cap) {
      const { fixedBuy } = buyCosts(h, price);
      if (cap >= price + fixedBuy) return price;
      if (costOff('buy')) return Math.max(0, Math.min(price, cap - fixedBuy));
      return Math.max(0, Math.min(price, (cap - fixedBuy - 0.02 * price - cnum('mortFixed')) / 0.98));
    }
    function simulate(h, p) {
      const price = Math.max(0, p.price);
      const down = Math.min(Math.max(0, p.down), price);
      const loan = price - down > 1 ? price - down : 0;
      const yearsLoan = loan > 0 ? Math.max(1, p.years) : 0;
      const horizon = Math.max(10, yearsLoan);
      const bc = buyCosts(h, price);
      const mortCosts = mortFee(loan);
      const equity0 = down + bc.fixedBuy + mortCosts;
      const rm = p.rate / 100 / 12, n = yearsLoan * 12;
      const pm = loan > 0 ? (rm === 0 ? loan / n : loan * rm / (1 - Math.pow(1 + rm, -n))) : 0;
      const r = p.stockRet / 100 - FIXED.ter - p.etfTax / 100;
      const imu = costOff('imu') ? 0 : bc.rendita * 1.05 * 160 * cnum('imuPct') / 100;
      const fixedC = costOff('fixed') ? 0 : hc(h, 'fixedCosts'), renewal = costOff('renewal') ? 0 : hc(h, 'renewal');
      const maintR = costOff('maint') ? 0 : cnum('maintPct') / 100, sellR = costOff('sell') ? 0 : cnum('sellPct') / 100;
      const lt = Math.max(0, Math.round(num(h.ltYears)));
      const famOn = p.famWeeks > 0;
      let bal = loan, value = price, sideH = 0, contribH = 0, sideS = equity0, contribS = equity0, interest = 0, extra = 0;
      const path = []; let cfSteady = null, taxSteady = null;
      for (let y = 1; y <= horizon; y++) {
        let gross, vc, tax, fam = 0;
        if (y <= lt) { gross = num(h.ltRent); vc = 0; tax = 0.21 * gross; }
        else {
          gross = Math.max(0, p.nights - (famOn ? p.famNights : 0)) * p.adr; vc = gross * p.varPct / 100; tax = num(h.cedolare, 21) / 100 * gross;
          fam = p.famWeeks * p.weekValue;
        }
        const fixed = imu + fixedC + value * maintR + renewal;
        let paid = 0, intY = 0;
        for (let m = 0; m < 12 && bal > 0.005; m++) { const it = bal * rm; const pay = Math.min(pm, bal + it); bal = bal + it - pay; paid += pay; interest += it; intY += it; }
        if (bal <= 0.005) bal = 0;
        // Switzerland exempts the Italian rent but counts its net income for the rate: the extra Swiss tax is a share of that net income.
        const prog = num(p.chProg) / 100 * Math.max(0, gross - vc - fixed - intY);
        const ret = gross > 0 ? num(p.taxReturn) : 0;
        const cf = gross - vc - tax - prog - ret - fixed - paid + fam;
        if (y === lt + 1 || y === 1) { cfSteady = cf; taxSteady = { ced: tax, prog, ret }; }
        sideH *= 1 + r; sideS *= 1 + r;
        if (cf >= 0) { sideH += cf; contribH += cf; } else { sideS -= cf; contribS -= cf; extra -= cf; }
        value *= 1 + p.growth / 100;
        const house = value * (1 - sellR) - bal + sideH - p.cgTax / 100 * Math.max(0, sideH - contribH);
        const stock = sideS - p.cgTax / 100 * Math.max(0, sideS - contribS);
        path.push({ year: y, house, stock, cf });
      }
      const last = path[path.length - 1];
      return { price, down, loan, ltv: price ? loan / price : 0, yearsLoan, horizon, equity0, bc, mortCosts, pmMonthly: pm, interest, imu, fixedC, renewal,
        maintY1: price * maintR, sellEnd: value * sellR,
        renditaEstimated: !(num(h.rendita) > 0), total: equity0 + extra, cfSteady: cfSteady ?? path[0].cf, taxSteady,
        house: last.house, stock: last.stock, diff: last.house - last.stock, path };
    }
    function breakEven(h, p, key, lo, hi) {
      const diffAt = v => simulate(h, Object.assign({}, p, { [key]: v })).diff;
      if (diffAt(hi) < 0) return null;
      if (diffAt(lo) >= 0) return lo;
      for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (diffAt(mid) < 0) lo = mid; else hi = mid; }
      return hi;
    }
    // Highest purchase price at which the house still ends ahead of the ETF (the gap shrinks as the price rises).
    // downAt(price) gives the down payment for that price under the chosen financing.
    function maxPrice(h, base, downAt, ask) {
      const f = pr => simulate(h, Object.assign({}, base, { price: pr, down: downAt(pr) })).diff;
      const lo0 = 1000, hi0 = Math.max(300000, ask * 3);
      if (f(lo0) < 0) return { none: true };
      if (f(hi0) >= 0) return { above: hi0 };
      let lo = lo0, hi = hi0;
      for (let i = 0; i < 50 && hi - lo > 1; i++) { const mid = (lo + hi) / 2; if (f(mid) >= 0) lo = mid; else hi = mid; }
      return { price: Math.floor(lo / 500) * 500 };
    }
    const downRule = (h) => {
      const ratio = st.price > 0 ? Math.min(1, st.down / st.price) : 1;
      return st.compare === 'cash' ? (pr => pr) : st.compare === 'cap' ? (pr => downForCap(h, pr, st.cap)) : (pr => pr * ratio);
    };
    const params = (over) => Object.assign({
      price: st.price, down: st.down, years: st.years, rate: st.rate, nights: st.nights, adr: st.adr, stockRet: st.stockRet, growth: st.growth,
      cgTax: st.cgTax, etfTax: st.etfTax, varPct: st.varPct, famWeeks: st.famWeeks, weekValue: st.weekValue, famNights: st.famNights,
      taxReturn: st.taxReturn, chProg: st.chProg }, over || {});
    function loanFlags(res) {
      const f = [];
      if (res.loan > 0 && res.ltv > FIXED.maxLtv) f.push('oltre il 60% del valore');
      if (res.loan > 0 && res.loan < FIXED.minLoan) f.push('sotto i 100.000 €');
      return f;
    }
    function zoneNightsFor(h) {
      if (h.id === CUSTOM.id) return { nights: Math.round(st.nights / 5) * 5, label: 'notti del simulatore' };
      const sz = [num(h.bedrooms) > 0 ? num(h.bedrooms) : null, num(h.sqm), num(h.beds)];
      const e = zoneEstimate(h.zone || '', ...sz);
      if (e) return { nights: e.nights, label: e.z.label };
      const g = zoneEstimate('Sila', ...sz);
      return { nights: g.nights, label: 'zona non indicata, media generica' };
    }
    return { costOff, cnum, hc, buyCosts, mortFee, downForCap, simulate, breakEven, maxPrice, downRule, params, loanFlags, zoneNightsFor };
  }

  // ---------- a new house from an ad's text: what the page's "Leggi l'annuncio" does for a new entry ----------
  const NEW_HOUSE = { name: '', url: '', zone: '', price: 0, sqm: 0, bedrooms: 0, beds: 0, baths: 0, adr: 100, nights: 60, rendita: 0,
    agencyPct: 3, fixedCosts: 1300, furnish: 2000, renewal: 600, cedolare: 21, ltYears: 0, ltRent: 0, notes: '' };
  // text: the ad's page as text; ai: Claude's answer to AI_PROMPT (or null); extra: fields known from elsewhere (e.g. the alert email).
  function houseFromAd(url, text, ai, extra) {
    const x = finishExtract(mergeAi(regexExtract(text || ''), ai || null));
    const base = Object.assign({}, NEW_HOUSE, { url: url || '' });
    const { upd, got } = planFill(base, x);
    const h = Object.assign(base, upd, extra || {});
    if (!String(h.name || '').trim()) h.name = nameFromUrl(url);
    const est = zoneEstimate(h.zone, upd.bedrooms !== undefined ? upd.bedrooms : (num(h.bedrooms) > 0 ? num(h.bedrooms) : null), num(h.sqm), num(h.beds));
    if (est) { h.adr = est.adr; h.nights = est.nights; got.push('stima per ' + est.z.label + ': ' + est.adr + ' € a notte, ' + est.nights + ' notti l’anno'); }
    h.estimated = true;
    h.incomplete = !(num(h.price) >= 1000);
    return { house: h, got, found: x, estimate: est ? { label: est.z.label, q: est.z.q, adr: est.adr, nights: est.nights, adrLo: est.adrLo, adrHi: est.adrHi, nLo: est.nLo, nHi: est.nHi } : null };
  }

  // ---------- one house against the ETF, as the page's comparison and "Quanto offrire" show it ----------
  // settings: the page's settings (defaults() plus changes); downRatio is the down-payment share for compare = 'loan'.
  function analyze(h, settings) {
    const st = Object.assign(defaults(), settings || {});
    const M = model(st);
    const price = num(h.price);
    if (!(price >= 1000)) return { ok: false, reason: 'no_price' };
    const ratio = Math.min(1, Math.max(0, num(st.downRatio, 1)));
    const downAt = st.compare === 'cash' ? (pr => pr) : st.compare === 'cap' ? (pr => M.downForCap(h, pr, st.cap)) : (pr => pr * ratio);
    const adr = num(h.adr, 100), nights = num(h.nights, 60);
    const zn = M.zoneNightsFor(h);
    const pAd = M.params({ price, down: downAt(price), nights, adr });
    const atAd = M.simulate(h, pAd);
    const pZone = M.params({ price, down: downAt(price), nights: zn.nights, adr });
    const atZone = M.simulate(h, pZone);
    const beN = M.breakEven(h, pAd, 'nights', 0, 365);
    const mp = M.maxPrice(h, M.params({ nights: zn.nights, adr }), downAt, price);
    const close = (mp.price && mp.price >= price * 0.85) || (beN !== null && beN <= zn.nights * 1.2);
    const verdict = atZone.diff >= 0 ? 'good' : close ? 'close' : 'bad';
    return {
      ok: true, verdict, compare: st.compare, price, adr, nights, zoneNights: zn.nights, zoneLabel: zn.label,
      horizon: atZone.horizon, diff: atZone.diff, diffAd: atAd.diff, house: atZone.house, stock: atZone.stock,
      cfSteady: atZone.cfSteady, equity0: atZone.equity0, total: atZone.total, loan: atZone.loan, pmMonthly: atZone.pmMonthly,
      breakEvenNights: beN === null ? null : Math.ceil(beN), maxPrice: mp.price || null, beatsAtAnyPrice: !!mp.above, neverBeats: !!mp.none,
      loanFlags: M.loanFlags(atZone),
    };
  }

  return { nf, eur, signedEur, num, FIXED, COST_BASE, COST_DEF, BASE, CUSTOM, defaults, nameFromUrl, ZONES, ZONE_OTHER, ZONE_SRC, ZONE_SPREAD, ADR_K, NIGHTS_K, bestZone, matchZone, zoneRank, sizeOf, zoneEstimate, posInt, mdToText, TYPE_ROOMS, ROOMS_TYPE, euroNum, intOf, yesNo, cap1, lineVal, isNum, isYesNo, localityIn, regexExtract, AI_PROMPT, mergeAi, finishExtract, furnishFor, planFill, NEW_HOUSE, houseFromAd, model, analyze };
}));
