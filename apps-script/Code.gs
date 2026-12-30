/**
 * Revisio — servizio di scrittura programmata (dimostratore didattico).
 *
 * Riceve da Revisio un testo e un piano di sessioni, li mette in coda e li scrive a
 * frammenti (parole singole o blocchi di parole) nel documento Google scelto, o in uno
 * nuovo, con un trigger a tempo sui server di Google: il computer può restare spento.
 * Serve a mostrare quanto sia fragile la cronologia delle versioni come prova di
 * autorialità. Revisio chiama avvia, riprendi, ferma, avanti, stato ed eventi con l'API di Apps Script (scripts.run)
 * e l'accesso Google dell'utente: il servizio non ha indirizzi pubblici né chiavi.
 */

const BUDGET_MS = 50000;  // lavoro massimo per ogni esecuzione del trigger (una al minuto)
const MIN_GAP_MS = 1250;  // distanza minima fra due scritture: l'API Docs ne ammette circa una al secondo
const LIMIT = 600000;    // caratteri: Google Docs ne ammette poco più di un milione per documento
const IN_PROPERTIES = 100000; // oltre, il testo va nel foglio del registro: le proprietà hanno 500 KB in tutto
const CELL = 40000;       // caratteri per cella (limite: 50.000)
const CHUNK = 2500;       // caratteri per proprietà (limite: 9 KB per valore)
const MAX_DELAY_MS = 30000; // nessuna attesa può superare il lavoro di un'esecuzione
const VERSION = 5;         // versione del servizio: Revisio avvisa quando Code.gs va aggiornato
const NAP_MS = 2000;       // le attese sono spezzate, per rispondere presto a «Prossimo gesto adesso»
const UNSUPPORTED = /[\u0000-\u0008\u000c-\u001f\ue000-\uf8ff]/;

/**
 * Da eseguire una volta nell'editor di Apps Script: concede allo script le autorizzazioni
 * con cui il trigger a tempo scriverà nei documenti.
 */
function autorizza() {
  ScriptApp.getProjectTriggers();
  Logger.log('Autorizzazione concessa. Stato del servizio: ' + stato().state);
}

/* ---------- funzioni chiamate da Revisio ---------- */

function avvia(req) {
  req = req || {};
  const text = String(req.text || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new Error('Manca il testo.');
  if (text.length > LIMIT) throw new Error('Testo troppo lungo (massimo 600.000 caratteri).');
  // Docs elimina questi caratteri: rifiutarli mantiene esatte le posizioni nel documento.
  if (UNSUPPORTED.test(text)) throw new Error('Il testo contiene caratteri non supportati da Google Docs.');
  const now = Date.now();
  const stints = plan_(req.stints, 0, text.length, now);
  const edits = edits_(req.edits, text, stints);

  const P = PropertiesService.getScriptProperties();
  P.setProperty('stop', '1');
  removeTriggers_();
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const title = String(req.title || 'Senza titolo').slice(0, 120);
    const docId = req.docId ? target_(String(req.docId)) : DocumentApp.create(title).getId();
    // Il registro degli eventi è l'archivio da cui Revisio ricostruisce la stesura (Monitor e Aula).
    const ss = SpreadsheetApp.create(title + ' — registro di scrittura');
    ss.getSheets()[0].appendRow(['millisecondi', 'istante', 'evento', 'posizione', 'cancellati', 'testo']);
    const sheetId = ss.getId();
    clearText_(P);
    if (text.length > IN_PROPERTIES) storeInSheet_(ss, text);
    else {
      const n = Math.ceil(text.length / CHUNK);
      const map = { chunks: String(n) };
      for (let i = 0; i < n; i++) map['t' + i] = text.substr(i * CHUNK, CHUNK);
      P.setProperties(map);
    }
    const job = {
      state: 'active', docId: docId, sheetId: sheetId, rhythm: rhythm_(req.rhythm), length: text.length,
      started: now, stint: 0, position: 0, idle: false, burst: between_(120, 500),
      // base: indice del documento da cui parte il testo; written: battute presenti ora;
      // pending: passi lasciati in bozza, da correggere nella revisione di fine sessione
      base: end_(docId), written: 0, edit: 0, pending: [], delta: 0,
      // tail: eventi non ancora scritti sul foglio; seq: eventi prodotti; flushed: eventi sul foglio
      tail: [], seq: 0, flushed: 0, beat: now,
      failures: 0, error: '', counts: { writes: 0, typos: 0, rethinks: 0, fixes: 0, revisions: 0 }
    };
    putBig_(P, 'plan', JSON.stringify({ stints: stints, edits: edits }));
    saveJob_(P, job);
    P.deleteProperty('stop');
    P.deleteProperty('force');
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  } finally {
    lock.releaseLock();
  }
  return stato();
}

/**
 * Riprende una scrittura fermata o interrotta: stesso documento, stesso testo, dal punto
 * raggiunto. Revisio invia un nuovo piano per la parte che resta.
 */
function riprendi(req) {
  req = req || {};
  const P = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const job = readJob_(P);
    if (!job) throw new Error('Nessuna scrittura da riprendere.');
    if (job.state === 'active' && !P.getProperty('stop')) throw new Error('La scrittura è già in corso.');
    const now = Date.now();
    job.beat = now;
    if (job.position < job.length) job.stints = plan_(req.stints, job.position, job.length, now);
    else if (job.pending && job.pending.length) job.stints = [{ start: now, end: now + 60000, from: job.length, to: job.length }];
    else throw new Error('La scrittura è già completata.');
    // i passi in attesa di revisione tornano a posizioni assolute nel documento
    job.pending.forEach(function (item) { item.p += job.delta; });
    job.delta = 0; job.stint = 0; job.idle = false; job.state = 'active'; job.failures = 0; job.error = '';
    removeTriggers_();
    putBig_(P, 'plan', JSON.stringify({ stints: job.stints, edits: job.edits }));
    saveJob_(P, job);
    P.deleteProperty('stop');
    P.deleteProperty('force');
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  } finally {
    lock.releaseLock();
  }
  return stato();
}

/** Controlla il piano: sessioni in ordine, contigue, da `from` alla fine del testo. */
function plan_(list, from, length, now) {
  const stints = (Array.isArray(list) ? list : []).map(function (s) {
    return { start: Number(s.start), end: Number(s.end), from: Number(s.from), to: Number(s.to) };
  });
  if (!stints.length || stints.length > 500) throw new Error('Piano non valido.');
  let at = from, time = 0;
  stints.forEach(function (s) {
    const ok = [s.start, s.end, s.from, s.to].every(isFinite) && s.from === at && s.to > s.from && s.start >= time && s.end > s.start;
    if (!ok) throw new Error('Piano non valido.');
    at = s.to; time = s.end;
  });
  if (at !== length) throw new Error('Il piano non copre tutto il testo.');
  if (stints[0].start < now - 5 * 60000) throw new Error('Il piano inizia nel passato: aggiorna l’inizio in Revisio.');
  if (time > now + 8 * 86400000) throw new Error('Il piano supera la durata massima.');
  return stints;
}

function ferma() {
  PropertiesService.getScriptProperties().setProperty('stop', '1');
  removeTriggers_();
  return stato();
}

function stato() {
  const P = PropertiesService.getScriptProperties();
  const job = readJob_(P);
  if (!job) return { state: 'none', version: VERSION };
  const s = job.stints[Math.min(job.stint, job.stints.length - 1)];
  let state = job.state;
  if (state === 'active' && P.getProperty('stop')) state = 'stopped';
  return {
    state: state, position: job.position, length: job.length, started: job.started,
    stint: Math.min(job.stint + 1, job.stints.length), stints: job.stints.length,
    waitingUntil: state === 'active' && Date.now() < s.start ? s.start : 0,
    resumable: (state === 'stopped' || state === 'failed') && (job.position < job.length || !!(job.pending && job.pending.length)),
    counts: job.counts, error: job.error, docId: job.docId, sheetId: job.sheetId,
    // beat: ultimo passaggio del trigger; stalled: attiva ma ferma da oltre cinque minuti
    version: VERSION, events: job.seq || 0, beat: job.beat || 0,
    stalled: state === 'active' && Date.now() - (job.beat || job.started) > 5 * 60000
  };
}

/**
 * Eventi della scrittura a partire dal numero `from`: [millisecondi, tipo, posizione, cancellati, testo].
 * Ogni evento toglie `cancellati` caratteri alla `posizione` del testo scritto e vi inserisce `testo`:
 * applicandoli in ordine si ricostruisce il documento in ogni istante.
 */
function eventi(req) {
  const P = PropertiesService.getScriptProperties();
  const job = readJob_(P);
  if (!job) return { events: [], next: 0, total: 0, stints: [] };
  const from = Math.max(0, Math.floor(Number(req && req.from) || 0));
  const limit = 400;
  let events = [];
  if (from < job.flushed) {
    const n = Math.min(limit, job.flushed - from);
    const rows = SpreadsheetApp.openById(job.sheetId).getSheets()[0].getRange(2 + from, 1, n, 6).getValues();
    events = rows.map(function (row) { return [Number(row[0]), String(row[2]), Number(row[3]), Number(row[4]), JSON.parse(row[5] || '""')]; });
  }
  if (from + events.length >= job.flushed && events.length < limit) {
    events = events.concat(job.tail.slice(Math.max(0, from - job.flushed), Math.max(0, from - job.flushed) + limit - events.length));
  }
  return {
    events: events, next: from + events.length, total: job.seq, started: job.started,
    stints: job.stints.map(function (s) { return { start: s.start, end: s.end }; })
  };
}

/**
 * «Prossimo gesto adesso»: fa scattare subito il prossimo gesto, saltando soste e pause.
 * Se il trigger sta lavorando, lo avvisa con un segnale che interrompe l'attesa in corso.
 */
function avanti() {
  const P = PropertiesService.getScriptProperties();
  const job = readJob_(P);
  if (!job || job.state !== 'active' || P.getProperty('stop')) throw new Error('Nessuna scrittura in corso.');
  P.setProperty('force', '1');
  const lock = LockService.getScriptLock();
  if (lock.tryLock(1000)) {
    try { run_(true); } finally { lock.releaseLock(); }
  }
  return stato();
}

function rhythm_(r) {
  r = r || {};
  const num = function (x, d, lo, hi) { x = Number(x); return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  return {
    speed: num(r.speed, 35, 5, 65), jitter: num(r.jitter, 0.45, 0, 1.2),
    typos: num(r.typos, 0.04, 0, 0.3), rethinks: num(r.rethinks, 0.05, 0, 0.5),
    words: Math.round(num(r.words, 1, 1, 12)), sweep: r.sweep !== false,
    // steady: ritmo uniforme, senza raffiche e soste (dimostrazioni dal vivo, stesura lineare)
    steady: !!r.steady
  };
}

/**
 * Alterazioni preparate da Revisio: punti in cui la prima stesura differisce dal testo finale.
 * Ognuna sostituisce text.substr(at, len) con draft; sweep indica la correzione a fine sessione.
 */
function edits_(list, text, stints) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 500) throw new Error('Alterazioni non valide.');
  let at = 0;
  return list.map(function (e) {
    const edit = { at: Number(e.at), len: Number(e.len), draft: String(e.draft == null ? '' : e.draft), sweep: !!e.sweep };
    const final = text.substr(edit.at, edit.len);
    const ok = Math.floor(edit.at) === edit.at && Math.floor(edit.len) === edit.len && edit.at >= at &&
      edit.len >= 1 && edit.len <= 200 && edit.at + edit.len <= text.length &&
      edit.draft.length >= 1 && edit.draft.length <= 200 && edit.draft !== final &&
      !/\n/.test(final + edit.draft) && !UNSUPPORTED.test(edit.draft) &&
      stints.some(function (s) { return s.from <= edit.at && edit.at + edit.len <= s.to; });
    if (!ok) throw new Error('Alterazioni non valide.');
    at = edit.at + edit.len;
    return edit;
  });
}

/** Il documento scelto in Revisio: deve esistere ed essere modificabile dall'utente. */
function target_(docId) {
  if (!/^[\w-]{20,}$/.test(docId)) throw new Error('Documento di destinazione non valido.');
  let doc;
  try {
    doc = Docs.Documents.get(docId, { fields: 'documentId,body(content(endIndex))' });
  } catch (err) {
    throw new Error('Documento di destinazione non raggiungibile: controlla l’indirizzo e i permessi.');
  }
  // Se il documento ha già del testo, la scrittura comincia da un nuovo capoverso.
  const content = doc.body.content;
  if (content[content.length - 1].endIndex > 2) insert_(docId, '\n');
  return docId;
}

/* ---------- trigger ---------- */

function tick() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(500)) return; // un'altra esecuzione è ancora al lavoro
  try { run_(); } finally { lock.releaseLock(); }
}

function run_(once) {
  const P = PropertiesService.getScriptProperties();
  const job = readJob_(P);
  if (!job || job.state !== 'active') { removeTriggers_(); return; }
  const text = readText_(P, job);
  const r = job.rhythm;
  const began = Date.now();
  job.beat = began;
  const left = function () { return BUDGET_MS - (Date.now() - began); };
  const note = function (kind, at, del, ins) { job.tail.push([Date.now(), kind, at, del, ins]); job.seq++; };
  const word = /\s*\S+[ \t]*\n*/y;
  // forced: il prossimo gesto va fatto subito. nap: attesa a tratti, interrotta dal segnale «force».
  let forced = false;
  const nap = function (ms) {
    for (let rest = ms; rest > 0 && !forced; rest -= NAP_MS) {
      Utilities.sleep(Math.min(NAP_MS, rest));
      if (rest > NAP_MS && P.getProperty('force')) { P.deleteProperty('force'); forced = true; }
    }
  };
  const done = function () { // un gesto è concluso: si salva e, se era forzato, si torna al ritmo normale
    job.failures = 0; job.error = '';
    if (job.tail.length >= 40) flush_(job);
    saveJob_(P, job);
    const stop = once && forced;
    forced = false;
    return stop;
  };

  try {
    while (true) {
      if (P.getProperty('stop')) { job.state = 'stopped'; break; }
      if (P.getProperty('force')) { P.deleteProperty('force'); forced = true; }
      if (job.stint >= job.stints.length) { job.state = 'done'; note('fine', job.written, 0, ''); break; }
      const s = job.stints[job.stint];
      if (job.position >= s.to) {
        // revisione di fine sessione: si torna sui passi lasciati in bozza, dall'alto in basso
        if (job.pending.length) {
          const wait = forced ? MIN_GAP_MS : between_(2500, 7000);
          if (wait + 5000 > left()) break;
          nap(wait);
          const item = job.pending[0];
          const where = item.p + job.delta;
          const index = job.base + where;
          write_(job.docId, [
            { deleteContentRange: { range: { startIndex: index, endIndex: index + item.d } } },
            { insertText: { location: { index: index }, text: item.f } }
          ]);
          job.delta += item.f.length - item.d; job.written += item.f.length - item.d;
          job.pending.shift(); job.counts.revisions++; job.counts.writes++;
          note('revisione', where, item.d, item.f);
          if (done()) break;
          continue;
        }
        job.stint++; job.idle = false; job.delta = 0; continue;
      }

      const now = Date.now();
      if (now < s.start && !forced) { // pausa fra due sessioni
        if (s.start - now < left() - 2000) { nap(s.start - now); continue; }
        break;
      }

      // ritmo: si scrive alla velocità naturale, a raffiche separate da soste,
      // così che il blocco riempia la sessione; se la sessione è troppo breve si accelera
      // con la revisione attiva la stesura occupa il 90% della sessione, il resto serve a rileggere
      const span = Math.max(1000, (s.end - s.start) * (r.sweep ? 0.9 : 1));
      const rate = (s.to - s.from) / (span / 1000);
      const cps = r.steady ? rate * 1.15 : Math.max(r.speed * 5.5 / 60, rate * 1.3);
      const lead = job.position - (s.from + (s.to - s.from) * Math.min(1, (now - s.start) / span));
      if (job.idle && !forced) {
        const wait = lead / rate * 1000;
        if (wait > 0 && now < s.end) {
          if (wait < left() - 2000) nap(wait); else break;
          if (forced) continue; // la sosta è stata interrotta: resta aperta, il gesto parte subito
        }
        job.idle = false; job.burst = between_(120, 500);
        continue;
      }
      if (lead > job.burst && now < s.end && !job.idle && !forced && !r.steady) { job.idle = true; note('sosta', job.written, 0, ''); continue; }
      const factor = lead < -cps * 15 ? 0.55 : 1;

      // alterazione: in questo punto la prima stesura è diversa dal testo finale
      const next = job.edits[job.edit];
      if (next && next.at < job.position) { job.edit++; continue; }
      if (next && next.at === job.position) {
        const fin = text.substr(next.at, next.len);
        const wait = forced ? MIN_GAP_MS : Math.min(MAX_DELAY_MS, Math.max(MIN_GAP_MS, next.draft.length / cps * 1000 * lognormal_(r.jitter) * factor));
        if (wait + 9000 > left()) break;
        nap(wait);
        const from = job.written;
        insert_(job.docId, next.draft); job.written += next.draft.length; job.counts.writes++;
        note('bozza', from, 0, next.draft);
        if (next.sweep && r.sweep) {
          job.pending.push({ p: from, d: next.draft.length, f: fin, e: next.at + next.len });
        } else { // piccola correzione: cancella e riscrive subito
          Utilities.sleep(between_(MIN_GAP_MS, 3000));
          deleteTail_(job.docId, next.draft.length); job.written -= next.draft.length;
          note('cancellazione', from, next.draft.length, '');
          Utilities.sleep(between_(MIN_GAP_MS, 2200));
          insert_(job.docId, fin); job.written += fin.length;
          job.counts.fixes++; job.counts.writes += 2; note('correzione', from, 0, fin);
        }
        job.position = next.at + next.len; job.edit++;
        if (done()) break;
        continue;
      }
      const limit = next ? Math.min(s.to, next.at) : s.to;

      // frammento: una parola o un blocco di parole (fino a r.words), comunque abbastanza lungo
      // da rispettare l'intervallo minimo fra due scritture
      const least = Math.ceil(cps * MIN_GAP_MS / 1000 / factor);
      const want = 1 + Math.floor(Math.random() * (r.words || 1));
      let end = job.position;
      let count = 0;
      word.lastIndex = end;
      while (true) {
        const m = word.exec(text);
        end = m ? Math.min(word.lastIndex, limit) : limit;
        count++;
        if (end >= limit || end - job.position >= 160) break;
        if (count >= want && end - job.position >= least) break;
        if (/[\n.!?]\s*$/.test(text.slice(job.position, end))) break;
      }
      const piece = text.slice(job.position, end);

      let delay = piece.length / cps * 1000 * lognormal_(r.jitter) * factor;
      const last = piece.replace(/\s+$/, '').slice(-1);
      const sentence = last !== '' && '.!?'.indexOf(last) >= 0;
      if (/\n/.test(piece)) delay += between_(3000, 9000) * factor;
      else if (sentence) { if (Math.random() < 0.5) delay += between_(1000, 4000) * factor; }
      else if (last !== '' && ',;:'.indexOf(last) >= 0) delay += between_(200, 900);
      delay = forced ? MIN_GAP_MS : Math.min(MAX_DELAY_MS, Math.max(MIN_GAP_MS, delay));
      if (delay > left()) break;
      nap(delay);
      const at = job.written;

      const wrong = (Math.random() < r.typos && !/\n/.test(piece)) ? misspell_(piece) : null;
      if (wrong && r.sweep && Math.random() < 0.3) {
        // refuso non visto: resta nel testo fino alla revisione di fine sessione
        job.pending.push({ p: job.written, d: wrong.length, f: piece, e: end });
        insert_(job.docId, wrong); job.written += wrong.length;
        job.counts.typos++; job.counts.writes++; note('refuso', at, 0, wrong);
      } else {
        if (wrong && left() > 6000) {
          insert_(job.docId, wrong); note('refuso', at, 0, wrong);
          Utilities.sleep(between_(MIN_GAP_MS, 2400));
          deleteTail_(job.docId, wrong.length); note('cancellazione', at, wrong.length, '');
          Utilities.sleep(MIN_GAP_MS);
          job.counts.typos++; job.counts.writes += 2;
        }
        insert_(job.docId, piece); job.written += piece.length;
        job.counts.writes++; note('scrittura', at, 0, piece);
      }
      job.position = end;

      // ripensamento: cancella le ultime parole della frase e le riscrive
      if (sentence && Math.random() < r.rethinks && left() > 8000) {
        const paragraph = Math.max(s.from, text.lastIndexOf('\n', job.position - 1) + 1);
        const tail = text.slice(paragraph, job.position);
        const k = 2 + Math.floor(Math.random() * 5);
        const m = tail.match(new RegExp('(?:\\S+\\s*){1,' + k + '}$'));
        const held = job.pending[job.pending.length - 1];
        // non si torna su un passo che attende la revisione: lì il documento non coincide col testo
        if (m && m[0].length < tail.length && (!held || held.e <= job.position - m[0].length)) {
          Utilities.sleep(between_(1500, 4000));
          deleteTail_(job.docId, m[0].length);
          job.position -= m[0].length; job.written -= m[0].length; job.counts.rethinks++; job.counts.writes++;
          note('ripensamento', job.written, m[0].length, '');
        }
      }
      if (done()) break;
    }
  } catch (err) {
    job.failures = (job.failures || 0) + 1;
    job.error = String(err && err.message || err);
    if (job.failures >= 5) job.state = 'failed';
  }

  flush_(job);
  saveJob_(P, job);
  if (job.state !== 'active') removeTriggers_();
}

/** Scrive sul foglio gli eventi in attesa. Se il foglio non risponde, li tiene per il giro dopo. */
function flush_(job) {
  if (!job.tail.length) return;
  try {
    const sheet = SpreadsheetApp.openById(job.sheetId).getSheets()[0];
    const rows = job.tail.map(function (e) { return [e[0], new Date(e[0]), e[1], e[2], e[3], JSON.stringify(e[4])]; });
    sheet.getRange(2 + job.flushed, 1, rows.length, 6).setValues(rows);
    job.flushed += rows.length;
    job.tail = [];
  } catch (err) {
    if (job.tail.length > 400) { job.flushed += 200; job.tail = job.tail.slice(200); } // il registro non deve fermare la scrittura
  }
}

/* ---------- scrittura sul documento ---------- */

function insert_(docId, text) {
  if (text) write_(docId, [{ insertText: { endOfSegmentLocation: {}, text: text } }]);
}

/** Indice in cui finisce il testo del documento, prima dell'ultimo a capo (che non si può cancellare). */
function end_(docId) {
  const content = Docs.Documents.get(docId, { fields: 'body(content(endIndex))' }).body.content;
  return content[content.length - 1].endIndex - 1;
}

function deleteTail_(docId, length) {
  const end = end_(docId);
  const start = Math.max(1, end - length);
  if (end > start) write_(docId, [{ deleteContentRange: { range: { startIndex: start, endIndex: end } } }]);
}

function write_(docId, requests) {
  for (let attempt = 0; ; attempt++) {
    try {
      Docs.Documents.batchUpdate({ requests: requests }, docId);
      return;
    } catch (err) {
      const message = String(err && err.message || err);
      if (attempt >= 3 || !/quota|rate|429|limit|unavailable|503|internal/i.test(message)) throw err;
      Utilities.sleep(4000 * (attempt + 1));
    }
  }
}

/* ---------- utilità ---------- */

function misspell_(piece) {
  const words = [];
  const re = /[A-Za-zÀ-ÿ]{4,}/g;
  let m;
  while ((m = re.exec(piece))) words.push(m);
  if (!words.length) return null;
  const w = words[Math.floor(Math.random() * words.length)];
  const s = w[0], i = 1 + Math.floor(Math.random() * (s.length - 2));
  const kind = Math.random();
  let x = kind < 0.5 ? s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2) // inversione
    : kind < 0.8 ? s.slice(0, i) + s[i] + s.slice(i)                    // doppia
    : s.slice(0, i) + s.slice(i + 1);                                   // lettera saltata
  if (x === s) x = s.slice(0, i) + s.slice(i + 1);
  return piece.slice(0, w.index) + x + piece.slice(w.index + s.length);
}

// Lo stato è diviso in due: il piano (sessioni e alterazioni), scritto all'avvio, e la parte
// che cambia a ogni gesto. Entrambi a pezzi, perché una proprietà non può superare 9 KB.
function readJob_(P) {
  const all = P.getProperties();
  const json = big_(all, 'job');
  if (!json) return null;
  const job = JSON.parse(json);
  const plan = JSON.parse(big_(all, 'plan') || '{}');
  job.stints = plan.stints || []; job.edits = plan.edits || [];
  job.tail = job.tail || []; job.pending = job.pending || [];
  job.seq = job.seq || 0; job.flushed = job.flushed || 0;
  return job;
}

function saveJob_(P, job) {
  const copy = {};
  Object.keys(job).forEach(function (k) { if (k !== 'stints' && k !== 'edits') copy[k] = job[k]; });
  putBig_(P, 'job', JSON.stringify(copy));
}

function big_(all, name) {
  let text = '';
  for (let i = 0; i < Number(all[name + '#'] || 0); i++) text += all[name + i] || '';
  return text;
}

function putBig_(P, name, text) {
  const map = {};
  const n = Math.ceil(text.length / CHUNK);
  for (let i = 0; i < n; i++) map[name + i] = text.substr(i * CHUNK, CHUNK);
  map[name + '#'] = String(n);
  P.setProperties(map);
}

// Un testo lungo sta nel secondo foglio del registro, a pezzi, una cella per pezzo. Ogni pezzo è chiuso
// tra due segni: così Fogli non lo scambia per una formula o un numero e non ne tocca gli spazi.
function storeInSheet_(ss, text) {
  const sheet = ss.insertSheet('testo');
  const rows = [];
  for (let i = 0; i < text.length; i += CELL) rows.push(['‹' + text.substr(i, CELL) + '›']);
  const range = sheet.getRange(1, 1, rows.length, 1);
  range.setNumberFormat('@');
  range.setValues(rows);
  SpreadsheetApp.flush();
  // Si rilegge subito: le posizioni nel documento valgono solo se il testo è tornato identico.
  if (sheetText_(ss) !== text) throw new Error('Il testo non è stato conservato intatto nel registro. Riprova; se si ripete, dividi il testo.');
}

function sheetText_(ss) {
  const sheet = ss.getSheetByName('testo');
  if (!sheet) return '';
  return sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map(function (row) { return String(row[0]).slice(1, -1); }).join('');
}

function readText_(P, job) {
  const all = P.getProperties();
  if (!Number(all.chunks || 0) && job && job.length > IN_PROPERTIES) return sheetText_(SpreadsheetApp.openById(job.sheetId));
  let text = '';
  for (let i = 0; i < Number(all.chunks || 0); i++) text += all['t' + i] || '';
  return text;
}

function clearText_(P) {
  Object.keys(P.getProperties()).forEach(function (k) {
    if (k === 'chunks' || /^t\d+$/.test(k)) P.deleteProperty(k);
  });
}

function removeTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t);
  });
}

function lognormal_(sigma) { // moltiplicatore a media 1
  if (!sigma) return 1;
  const g = Math.sqrt(-2 * Math.log(Math.max(1e-9, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
  return Math.exp(sigma * g - sigma * sigma / 2);
}

function between_(a, b) { return a + Math.random() * (b - a); }
