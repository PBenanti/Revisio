/**
 * Revisio — servizio di scrittura programmata (dimostratore didattico).
 *
 * Riceve da Revisio un testo e un piano di sessioni e lo scrive a frammenti in un
 * documento Google, dai server di Google: il computer può restare spento.
 * Serve a mostrare quanto sia fragile la cronologia delle versioni come prova di
 * autorialità. Ogni richiesta deve portare la chiave creata da configura().
 */

const BUDGET_MS = 50000;  // lavoro massimo per ogni esecuzione del trigger (una al minuto)
const MIN_GAP_MS = 1250;  // distanza minima fra due scritture: l'API Docs ne ammette circa una al secondo
const CHUNK = 2500;       // caratteri per proprietà (limite: 9 KB per valore)

/** Da eseguire una volta nell'editor di Apps Script: crea la chiave e la scrive nel registro. */
function configura() {
  const P = PropertiesService.getScriptProperties();
  let key = P.getProperty('key');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    P.setProperty('key', key);
  }
  Logger.log('Chiave da incollare in Revisio: ' + key);
}

/** Da eseguire nell'editor per sostituire la chiave: quella precedente smette di funzionare. */
function rigeneraChiave() {
  PropertiesService.getScriptProperties().deleteProperty('key');
  configura();
}

function doGet() {
  return ContentService.createTextOutput('Revisio: servizio di scrittura programmata attivo.');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const key = PropertiesService.getScriptProperties().getProperty('key');
    if (!key || typeof req.key !== 'string' || !same_(req.key, key)) throw new Error('Chiave non valida.');
    if (req.action === 'start') out = start_(req);
    else if (req.action === 'stop') out = stop_();
    else if (req.action === 'status') out = status_();
    else throw new Error('Richiesta sconosciuta.');
  } catch (err) {
    out = { error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- azioni ---------- */

function start_(req) {
  const text = String(req.text || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new Error('Manca il testo.');
  if (text.length > 100000) throw new Error('Testo troppo lungo (massimo 100.000 caratteri).');
  const now = Date.now();
  const stints = (Array.isArray(req.stints) ? req.stints : []).map(function (s) {
    return { start: Number(s.start), end: Number(s.end), from: Number(s.from), to: Number(s.to) };
  });
  if (!stints.length || stints.length > 500) throw new Error('Piano non valido.');
  let at = 0, time = 0;
  stints.forEach(function (s) {
    const ok = [s.start, s.end, s.from, s.to].every(isFinite) && s.from === at && s.to > s.from && s.start >= time && s.end > s.start;
    if (!ok) throw new Error('Piano non valido.');
    at = s.to; time = s.end;
  });
  if (at !== text.length) throw new Error('Il piano non copre tutto il testo.');
  if (stints[0].start < now - 5 * 60000) throw new Error('Il piano inizia nel passato: aggiorna l’inizio in Revisio.');
  if (time > now + 8 * 86400000) throw new Error('Il piano supera la durata massima.');

  const P = PropertiesService.getScriptProperties();
  P.setProperty('stop', '1');
  removeTriggers_();
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const title = String(req.title || 'Senza titolo').slice(0, 120);
    const docId = DocumentApp.create(title).getId();
    let sheetId = '';
    if (req.log) {
      const ss = SpreadsheetApp.create(title + ' — registro di scrittura');
      ss.getSheets()[0].appendRow(['istante', 'evento', 'caratteri', 'posizione']);
      sheetId = ss.getId();
    }
    clearText_(P);
    const n = Math.ceil(text.length / CHUNK);
    const map = { chunks: String(n) };
    for (let i = 0; i < n; i++) map['t' + i] = text.substr(i * CHUNK, CHUNK);
    P.setProperties(map);
    const job = {
      state: 'active', docId: docId, sheetId: sheetId, rhythm: rhythm_(req.rhythm), length: text.length,
      started: now, stints: stints, stint: 0, position: 0, idle: false, burst: between_(120, 500),
      failures: 0, error: '', counts: { writes: 0, typos: 0, rethinks: 0 }
    };
    P.setProperty('job', JSON.stringify(job));
    P.deleteProperty('stop');
    ScriptApp.newTrigger('tick').timeBased().everyMinutes(1).create();
  } finally {
    lock.releaseLock();
  }
  return status_();
}

function stop_() {
  PropertiesService.getScriptProperties().setProperty('stop', '1');
  removeTriggers_();
  return status_();
}

function status_() {
  const P = PropertiesService.getScriptProperties();
  const job = readJob_(P);
  if (!job) return { state: 'none' };
  const s = job.stints[Math.min(job.stint, job.stints.length - 1)];
  let state = job.state;
  if (state === 'active' && P.getProperty('stop')) state = 'stopped';
  return {
    state: state, position: job.position, length: job.length, started: job.started,
    stint: Math.min(job.stint + 1, job.stints.length), stints: job.stints.length,
    waitingUntil: state === 'active' && Date.now() < s.start ? s.start : 0,
    counts: job.counts, error: job.error, docId: job.docId, sheetId: job.sheetId
  };
}

function rhythm_(r) {
  r = r || {};
  const num = function (x, d, lo, hi) { x = Number(x); return isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  return {
    speed: num(r.speed, 35, 5, 65), jitter: num(r.jitter, 0.45, 0, 1.2),
    typos: num(r.typos, 0.04, 0, 0.3), rethinks: num(r.rethinks, 0.05, 0, 0.5)
  };
}

/* ---------- trigger ---------- */

function tick() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(500)) return; // un'altra esecuzione è ancora al lavoro
  try { run_(); } finally { lock.releaseLock(); }
}

function run_() {
  const P = PropertiesService.getScriptProperties();
  const job = readJob_(P);
  if (!job || job.state !== 'active') { removeTriggers_(); return; }
  const text = readText_(P);
  const r = job.rhythm;
  const began = Date.now();
  const left = function () { return BUDGET_MS - (Date.now() - began); };
  const events = [];
  const note = function (kind, n) { events.push([new Date(), kind, n, job.position]); };
  const word = /\s*\S+[ \t]*\n*/y;

  try {
    while (true) {
      if (P.getProperty('stop')) { job.state = 'stopped'; break; }
      if (job.stint >= job.stints.length) { job.state = 'done'; break; }
      const s = job.stints[job.stint];
      if (job.position >= s.to) { job.stint++; job.idle = false; continue; }

      const now = Date.now();
      if (now < s.start) { // pausa fra due sessioni
        if (s.start - now < left() - 2000) { Utilities.sleep(s.start - now); continue; }
        break;
      }

      // ritmo: si scrive alla velocità naturale, a raffiche separate da soste,
      // così che il blocco riempia la sessione; se la sessione è troppo breve si accelera
      const span = Math.max(1000, s.end - s.start);
      const rate = (s.to - s.from) / (span / 1000);
      const cps = Math.max(r.speed * 5.5 / 60, rate * 1.3);
      const lead = job.position - (s.from + (s.to - s.from) * Math.min(1, (now - s.start) / span));
      if (job.idle) {
        const wait = lead / rate * 1000;
        if (wait > 0 && now < s.end) {
          if (wait < left() - 2000) Utilities.sleep(wait); else break;
        }
        job.idle = false; job.burst = between_(120, 500);
        continue;
      }
      if (lead > job.burst && now < s.end) { job.idle = true; note('sosta', 0); continue; }
      const factor = lead < -cps * 15 ? 0.55 : 1;

      // frammento: una o più parole, quante ne servono per rispettare l'intervallo minimo
      const least = Math.ceil(cps * MIN_GAP_MS / 1000 / factor);
      let end = job.position;
      word.lastIndex = end;
      while (true) {
        const m = word.exec(text);
        end = m ? Math.min(word.lastIndex, s.to) : s.to;
        if (end >= s.to || end - job.position >= least || end - job.position >= 80) break;
        if (/[\n.!?]\s*$/.test(text.slice(job.position, end))) break;
      }
      const piece = text.slice(job.position, end);

      let delay = piece.length / cps * 1000 * lognormal_(r.jitter) * factor;
      const last = piece.replace(/\s+$/, '').slice(-1);
      const sentence = last !== '' && '.!?'.indexOf(last) >= 0;
      if (/\n/.test(piece)) delay += between_(3000, 9000) * factor;
      else if (sentence) { if (Math.random() < 0.5) delay += between_(1000, 4000) * factor; }
      else if (last !== '' && ',;:'.indexOf(last) >= 0) delay += between_(200, 900);
      delay = Math.max(MIN_GAP_MS, delay);
      if (delay > left()) break;
      Utilities.sleep(delay);

      const wrong = (Math.random() < r.typos && !/\n/.test(piece)) ? misspell_(piece) : null;
      if (wrong && left() > 6000) {
        insert_(job.docId, wrong); note('refuso', wrong.length);
        Utilities.sleep(between_(MIN_GAP_MS, 2400));
        deleteTail_(job.docId, wrong.length); note('cancellazione', wrong.length);
        Utilities.sleep(MIN_GAP_MS);
        job.counts.typos++; job.counts.writes += 2;
      }
      insert_(job.docId, piece);
      job.position = end; job.counts.writes++; note('scrittura', piece.length);

      // ripensamento: cancella le ultime parole della frase e le riscrive
      if (sentence && Math.random() < r.rethinks && left() > 8000) {
        const paragraph = Math.max(s.from, text.lastIndexOf('\n', job.position - 1) + 1);
        const tail = text.slice(paragraph, job.position);
        const k = 2 + Math.floor(Math.random() * 5);
        const m = tail.match(new RegExp('(?:\\S+\\s*){1,' + k + '}$'));
        if (m && m[0].length < tail.length) {
          Utilities.sleep(between_(1500, 4000));
          deleteTail_(job.docId, m[0].length);
          job.position -= m[0].length; job.counts.rethinks++; job.counts.writes++;
          note('ripensamento', m[0].length);
        }
      }
      job.failures = 0; job.error = '';
      P.setProperty('job', JSON.stringify(job));
    }
  } catch (err) {
    job.failures = (job.failures || 0) + 1;
    job.error = String(err && err.message || err);
    if (job.failures >= 5) job.state = 'failed';
  }

  P.setProperty('job', JSON.stringify(job));
  if (job.state !== 'active') removeTriggers_();
  if (job.sheetId && events.length) {
    try {
      const sheet = SpreadsheetApp.openById(job.sheetId).getSheets()[0];
      sheet.getRange(sheet.getLastRow() + 1, 1, events.length, 4).setValues(events);
    } catch (err) { /* il registro non deve fermare la scrittura */ }
  }
}

/* ---------- scrittura sul documento ---------- */

function insert_(docId, text) {
  if (text) write_(docId, [{ insertText: { endOfSegmentLocation: {}, text: text } }]);
}

function deleteTail_(docId, length) {
  const doc = Docs.Documents.get(docId, { fields: 'body(content(endIndex))' });
  const content = doc.body.content;
  const end = content[content.length - 1].endIndex - 1; // l'ultimo a capo del corpo non si può cancellare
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

function same_(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function readJob_(P) {
  const json = P.getProperty('job');
  return json ? JSON.parse(json) : null;
}

function readText_(P) {
  const all = P.getProperties();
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
