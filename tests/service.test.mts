import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { splitText, plainText } from "../lib/document.ts";
import { defaults, localDateTime, schedule } from "../lib/planning.ts";
import { defaults as models, locate, propose } from "../lib/alter.ts";
import { apply, busiest, call, deploymentId, documentId, profiles, shift, stints, type Event } from "../lib/drip.ts";

// Esegue apps-script/Code.gs con servizi Google simulati e un orologio virtuale.
function service(start: number, initial = "\n") {
  let clock = start;
  let body = initial;
  const writes: number[] = [];
  const props: Record<string, string> = {};
  class FakeDate extends Date {
    constructor(...args: []) { if (args.length) super(...args); else super(clock); }
    static now() { return clock; }
  }
  const store = {
    getProperty: (k: string) => props[k] ?? null,
    setProperty: (k: string, v: string) => { props[k] = String(v); },
    setProperties: (o: Record<string, string>) => { Object.assign(props, o); },
    getProperties: () => ({ ...props }),
    deleteProperty: (k: string) => { delete props[k]; },
  };
  const rows: unknown[][] = [];
  const table = (rows: unknown[][]) => ({
    appendRow: (row: unknown[]) => { rows.push(row); },
    getLastRow: () => rows.length,
    getRange: (row: number, _column: number, count: number) => ({
      setNumberFormat() {},
      // come Fogli: ciò che comincia con = diventa una formula, e il testo non torna più
      setValues: (values: unknown[][]) => { values.forEach((value, i) => { rows[row - 1 + i] = value.map(cell => String(cell).startsWith("=") ? "#ERROR!" : cell); }); },
      getValues: () => rows.slice(row - 1, row - 1 + count),
    }),
  });
  const sheet = table(rows);
  const cells: unknown[][] = [];
  const book = { getSheets: () => [sheet], getId: () => "sheet", insertSheet: () => table(cells), getSheetByName: (name: string) => name === "testo" && cells.length ? table(cells) : null };
  const context = vm.createContext({
    Date: FakeDate, Math, JSON, RegExp, String, Number, Object, Array, isFinite,
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep: (ms: number) => { clock += ms; } },
    Logger: { log() {} },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    DocumentApp: { create: () => ({ getId: () => "doc" }) },
    SpreadsheetApp: {
      create: () => { cells.length = 0; return book; },
      openById: () => book,
      flush() {},
    },
    Docs: { Documents: {
      get: (id: string) => {
        if (id === "documento-inesistente-0000") throw new Error("Requested entity was not found.");
        return { documentId: id, body: { content: [{ endIndex: body.length + 1 }] } };
      },
      batchUpdate: (update: { requests: Record<string, any>[] }) => {
        clock += 300;
        writes.push(clock);
        for (const request of update.requests) {
          const at = request.insertText?.location?.index;
          if (at) body = body.slice(0, at - 1) + request.insertText.text + body.slice(at - 1);
          else if (request.insertText) body = body.slice(0, -1) + request.insertText.text + "\n";
          else {
            const { startIndex, endIndex } = request.deleteContentRange.range;
            body = body.slice(0, startIndex - 1) + body.slice(endIndex - 1);
          }
        }
      },
    } },
  });
  vm.runInContext(readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8"), context);
  return {
    props, writes, cells,
    start: (request: object) => context.avvia(request),
    stop: () => context.ferma(),
    resume: (request: object) => context.riprendi(request),
    forward: () => context.avanti(),
    log: (from: number) => context.eventi({ from }),
    job: () => { let json = ""; for (let i = 0; i < Number(props["job#"]); ++i) json += props[`job${i}`]; return JSON.parse(json); },
    status: () => context.stato(),
    tick: () => context.tick(),
    body: () => body,
    now: () => clock,
    advance: (to: number) => { clock = Math.max(clock, to); },
  };
}

const sentence = "La cronologia delle versioni registra una sequenza di scritture, non chi le abbia pensate. Perché, dunque, fidarsene? È un indizio; nulla di più.";
const paragraphs = splitText(Array.from({ length: 24 }, (_, i) => `${i + 1}. ${sentence}`).join("\n\n"));
const text = plainText({ title: "", paragraphs });
const settings = { ...defaults(), start: "2026-12-28T09:00", duration: 120, work: 20, pause: 10 };
const plan = stints(schedule(settings, paragraphs).sessions, paragraphs);
const start = new Date(settings.start).getTime();

test("servizio: rifiuta piani incompleti o già trascorsi", () => {
  const s = service(start);
  assert.equal(s.status().state, "none");
  assert.throws(() => s.start({ text, stints: plan.slice(0, -1) }), /non copre/);
  const late = service(start + 6 * 60_000);
  assert.throws(() => late.start({ text, stints: plan }), /passato/);
});

test("servizio: scrive tutto il testo nelle sessioni previste, entro il limite dell’API", () => {
  const s = service(start);
  assert.equal(s.start({ title: "Prova", text, stints: plan, log: true, rhythm: { typos: 0.1, rethinks: 0.2 } }).state, "active");
  let next = start + 40_000;
  for (let i = 0; i < 400 && s.job().state === "active"; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  const status = s.status();
  assert.equal(status.state, "done");
  assert.equal(s.body(), text + "\n");
  assert.ok(status.counts.typos > 0 && status.counts.rethinks > 0);
  // nessuna scrittura durante le pause tra le sessioni, né molto oltre la fine dell'ultima
  for (const at of s.writes) {
    assert.ok(plan.some(p => at >= p.start && at <= p.end + 3 * 60_000), new Date(at).toISOString());
  }
  for (let i = 0, j = 0; i < s.writes.length; ++i) {
    while (s.writes[i] - s.writes[j] >= 60_000) ++j;
    assert.ok(i - j + 1 <= 50);
  }
});

test("servizio: l’arresto ferma la scrittura al tick successivo", () => {
  const s = service(start);
  s.start({ text, stints: plan });
  s.advance(start + 60_000);
  s.tick();
  const written = s.body().length;
  assert.ok(written > 1);
  assert.equal(s.stop().state, "stopped");
  s.advance(s.now() + 60_000);
  s.tick();
  assert.equal(s.body().length, written);
});

test("chiamata al servizio: scripts.run con il token dell’utente ed errori leggibili", async t => {
  const id = "AKfycb_deployment-0123456789";
  assert.equal(deploymentId(`https://script.googleapis.com/v1/scripts/${id}:run`), id);
  assert.equal(deploymentId("corto"), "");
  const calls: { url: string; init: RequestInit }[] = [];
  const replies = [
    Response.json({ done: true, response: { result: { state: "active" } } }),
    Response.json({ done: true, error: { details: [{ errorMessage: "Error: Il piano inizia nel passato", errorType: "ScriptError" }] } }),
    new Response(null, { status: 401 }),
  ];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return replies[calls.length - 1];
  });
  assert.equal((await call("token", id, "avvia", { text: "A" })).state, "active");
  assert.equal(calls[0].url, `https://script.googleapis.com/v1/scripts/${id}:run`);
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer token");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { function: "avvia", parameters: [{ text: "A" }] });
  await assert.rejects(call("token", id, "avvia", {}), /^Error: Il piano inizia nel passato$/);
  await assert.rejects(call("token", id, "stato"), /Sessione scaduta/);
});

test("servizio: scrive nel documento scelto, anche a blocchi di parole", () => {
  const target = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  assert.equal(documentId(`https://docs.google.com/document/d/${target}/edit?tab=t.0`), target);
  assert.equal(documentId("non è un documento"), "");
  const s = service(start);
  assert.throws(() => s.start({ text, stints: plan, docId: "documento-inesistente-0000" }), /non raggiungibile/);
  assert.throws(() => s.start({ text, stints: plan, docId: "corto" }), /non valido/);
  assert.equal(s.start({ text, stints: plan, docId: target, rhythm: { words: 8, typos: 0, rethinks: 0 } }).docId, target);
  let next = start + 40_000;
  for (let i = 0; i < 400 && s.job().state === "active"; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  assert.equal(s.status().state, "done");
  assert.equal(s.body(), text + "\n");
  // blocchi più grandi: molte meno scritture delle parole del testo
  assert.ok(s.status().counts.writes < text.split(/\s+/).length / 2);
});

test("servizio: bozze, correzioni in linea e revisione di fine sessione portano al testo finale", () => {
  const proposals = [
    { final: "registra una sequenza", draft: "tiene traccia di una serie", when: "sweep" },
    { final: "fidarsene", draft: "crederci", when: "inline" },
    { final: "un indizio", draft: "una prova debole", when: "sweep" },
    { final: "non compare nel testo", draft: "x", when: "sweep" },
    { final: "nulla di più", draft: "nulla di più", when: "inline" },
  ];
  const edits = locate(text, proposals, plan);
  assert.deepEqual(edits.map(e => [text.substr(e.at, e.len), e.draft, e.sweep]), [
    ["registra una sequenza", "tiene traccia di una serie", true],
    ["fidarsene", "crederci", false],
    ["un indizio", "una prova debole", true],
  ]);
  assert.ok(edits[0].at < edits[1].at && edits[1].at < edits[2].at);

  // documento con testo già presente: le posizioni della revisione partono dopo di esso
  const s = service(start, "Titolo già scritto\n");
  assert.throws(() => s.start({ text, stints: plan, edits: [{ at: 5, len: 3, draft: "a\nb", sweep: true }] }), /Alterazioni/);
  const target = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  s.start({ text, stints: plan, docId: target, edits, rhythm: { typos: 0.15, rethinks: 0.2 } });
  let next = start + 40_000;
  let drafted = false;
  for (let i = 0; i < 400 && s.job().state === "active"; ++i) {
    s.advance(next);
    s.tick();
    drafted ||= s.body().includes("tiene traccia di una serie");
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  const status = s.status();
  assert.equal(status.state, "done");
  assert.ok(drafted, "la bozza deve comparire nel documento prima della revisione");
  assert.equal(s.body(), "Titolo già scritto\n" + text + "\n");
  assert.equal(status.counts.fixes, 1);
  assert.ok(status.counts.revisions >= 2);
});

test("alterazioni: richieste a Claude e a Gemini e lettura della risposta", async t => {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = 'Ecco: {"edits":[{"final":"un indizio","draft":"una traccia","when":"sweep"}]}';
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return calls.length === 1 ? Response.json({ content: [{ type: "text", text: answer }] }) :
      calls.length === 2 ? Response.json({ candidates: [{ content: { parts: [{ text: answer }] } }] }) :
      Response.json({ error: { message: "API key not valid" } }, { status: 400 });
  });
  const claude = await propose({ provider: "claude", key: "sk-test", model: "" }, "Testo", 3);
  assert.deepEqual(claude, [{ final: "un indizio", draft: "una traccia", when: "sweep" }]);
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], "sk-test");
  assert.equal(JSON.parse(String(calls[0].init.body)).model, models.claude);
  const gemini = await propose({ provider: "gemini", key: "g-test", model: "modello-scelto" }, "Testo", 3);
  assert.equal(gemini.length, 1);
  assert.match(calls[1].url, /models\/modello-scelto:generateContent$/);
  await assert.rejects(propose({ provider: "gemini", key: "errata", model: "" }, "Testo", 3), /API key not valid/);
});

test("servizio: una scrittura fermata riprende dal punto raggiunto, nello stesso documento", () => {
  const s = service(start);
  assert.throws(() => s.resume({ stints: plan }), /Nessuna scrittura/);
  s.start({ text, stints: plan, rhythm: { typos: 0.2 } });
  assert.throws(() => s.resume({ stints: plan }), /già in corso/);
  let next = start + 40_000;
  for (let i = 0; i < 6; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  const stopped = s.stop();
  assert.equal(stopped.state, "stopped");
  assert.equal(stopped.resumable, true);
  assert.ok(stopped.position > 0 && stopped.position < text.length);

  // nuovo piano, un'ora dopo, per il solo testo che resta
  s.advance(s.now() + 3_600_000);
  const rest = splitText(text.slice(stopped.position));
  const later = { ...settings, start: localDateTime(new Date(s.now() + 60_000)) };
  const again = shift(stints(schedule(later, rest).sessions, rest), stopped.position);
  assert.throws(() => s.resume({ stints: plan }), /Piano non valido/);
  const resumed = s.resume({ stints: again });
  assert.equal(resumed.state, "active");
  assert.equal(resumed.position, stopped.position);
  next = s.now() + 40_000;
  for (let i = 0; i < 400 && s.job().state === "active"; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  assert.equal(s.status().state, "done");
  assert.equal(s.status().resumable, false);
  assert.equal(s.body(), text + "\n");
  assert.throws(() => s.resume({ stints: again }), /già completata/);
});

test("servizio: gli eventi registrati ricostruiscono il documento, anche a pezzi e con molte alterazioni", () => {
  // molte alterazioni: lo stato supererebbe il limite di una singola proprietà se non fosse diviso
  const words = [...text.matchAll(/[a-zàèéìòù]{6,}/g)].filter((_, i) => i % 2 === 0).slice(0, 150);
  const edits = words.map((m, i) => ({ at: m.index!, len: m[0].length, draft: `${m[0]}xx`, sweep: i % 2 === 0 }))
    .filter(e => plan.some(p => p.from <= e.at && e.at + e.len <= p.to));
  assert.ok(edits.length > 60);
  const s = service(start);
  s.start({ text, stints: plan, edits, rhythm: { typos: 0.15, rethinks: 0.25 } });
  let next = start + 40_000;
  let seen = "";
  let cursor = 0;
  let middle = false;
  for (let i = 0; i < 400 && s.job().state === "active"; ++i) {
    s.advance(next);
    s.tick();
    // lettura incrementale, come farà il Monitor: prima dal foglio, poi dagli eventi non ancora scritti
    for (let page = s.log(cursor); page.events.length; page = s.log(cursor)) {
      for (const event of page.events as Event[]) seen = apply(seen, event);
      cursor = page.next;
    }
    assert.equal(seen + "\n", s.body(), "il testo ricostruito coincide col documento a ogni passaggio");
    middle ||= seen.includes("xx");
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  assert.equal(s.status().state, "done");
  assert.ok(middle, "le bozze compaiono nella ricostruzione");
  assert.equal(seen, text);
  assert.equal(cursor, s.status().events);
  assert.ok(Number(s.props["plan#"]) > 1, "il piano è diviso in più proprietà");
  assert.ok(Object.keys(s.props).every(key => s.props[key].length <= 2500), "nessuna proprietà supera il limite");
  // rilettura dall'inizio, per la riproduzione in Aula
  let replay = "";
  for (let from = 0, page = s.log(0); page.events.length; from = page.next, page = s.log(from)) {
    for (const event of page.events as Event[]) replay = apply(replay, event);
  }
  assert.equal(replay, text);
  assert.deepEqual(s.log(0).stints.length, plan.length);
});

test("servizio: «Prossimo gesto adesso» scrive subito, anche durante una pausa tra le sessioni", () => {
  const s = service(start - 10 * 60_000); // dieci minuti prima dell'inizio del piano
  s.start({ text, stints: plan, rhythm: { typos: 0, rethinks: 0 } });
  s.advance(s.now() + 60_000);
  s.tick();
  assert.equal(s.body(), "\n", "prima dell'inizio non si scrive");
  const before = s.now();
  const first = s.forward();
  assert.ok(first.position > 0 && s.body().length > 1);
  assert.ok(s.now() - before < 5_000, "il gesto forzato non aspetta");
  const once = s.body();
  s.forward();
  assert.ok(s.body().length > once.length);
  assert.equal(s.status().version, 5);
  s.stop();
  assert.throws(() => s.forward(), /Nessuna scrittura/);
});

test("servizio: una dimostrazione di dieci minuti a ritmo uniforme non fa soste e finisce in tempo", () => {
  const short = { ...settings, duration: 10, work: 10, pause: 0 };
  assert.match(schedule(short, paragraphs).error ?? "", /tra 30 e/);
  const demo = stints(schedule(short, paragraphs, 5).sessions, paragraphs);
  assert.equal(demo.length, 1);
  const s = service(start);
  s.start({ text, stints: demo, rhythm: profiles.demo.rhythm });
  let next = start + 20_000;
  for (let i = 0; i < 60 && s.job().state === "active"; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  assert.equal(s.status().state, "done");
  assert.equal(s.body(), text + "\n");
  const kinds: string[] = [];
  for (let from = 0, page = s.log(0); page.events.length; from = page.next, page = s.log(from)) kinds.push(...(page.events as Event[]).map(e => e[1]));
  assert.ok(!kinds.includes("sosta"));
  assert.ok(s.now() - start < 14 * 60_000, "finisce entro pochi minuti dalla fine della sessione");
  // gesti frequenti: in media uno ogni pochi secondi
  assert.ok(kinds.length > 10 * 60 / 8);
});

test("servizio: un testo oltre 100.000 caratteri sta nel foglio del registro e torna identico", () => {
  // I confini dei pezzi cadono su «=» e su uno spazio: i casi che Fogli altererebbe senza i segni di chiusura.
  const words = "parola ".repeat(16_000).split("");
  words[40_000] = "="; words[80_000] = " "; words[79_999] = " ";
  const long = words.join("").trimEnd() + ".";
  assert.ok(long.length > 100_000);
  const s = service(start);
  const one = [{ start: start + 60_000, end: start + 3 * 3_600_000, from: 0, to: long.length }];
  assert.equal(s.start({ title: "Lungo", text: long, stints: one, rhythm: { speed: 65, words: 12, typos: 0, rethinks: 0, steady: true } }).state, "active");
  assert.equal(s.props.chunks, undefined);                       // nulla nelle proprietà
  assert.equal(s.cells.length, Math.ceil(long.length / 40_000));
  assert.ok(s.cells.every(row => String(row[0]).startsWith("‹") && String(row[0]).endsWith("›")));
  for (let i = 1; i <= 5; ++i) { s.advance(start + 60_000 * i + 40_000); s.tick(); }
  const written = s.body().slice(0, -1);
  assert.ok(written.length > 300 && long.startsWith(written));
  assert.throws(() => service(start).start({ text: "a".repeat(600_001), stints: one }), /600\.000/);
});

test("piano: il giorno più carico, per il limite giornaliero di Apps Script", () => {
  const day = new Date(2027, 0, 11, 9).getTime(), hour = 3_600_000;
  assert.equal(busiest([]), 0);
  assert.equal(busiest([{ start: day, end: day + hour, from: 0, to: 1 }, { start: day + 2 * hour, end: day + 2.5 * hour, from: 1, to: 2 },
    { start: day + 24 * hour, end: day + 24.5 * hour, from: 2, to: 3 }]), 90);
});
