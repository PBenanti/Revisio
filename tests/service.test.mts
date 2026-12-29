import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { splitText, plainText } from "../lib/document.ts";
import { defaults, schedule } from "../lib/planning.ts";
import { call, deploymentId, documentId, stints } from "../lib/drip.ts";

// Esegue apps-script/Code.gs con servizi Google simulati e un orologio virtuale.
function service(start: number) {
  let clock = start;
  let body = "\n";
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
  const context = vm.createContext({
    Date: FakeDate, Math, JSON, RegExp, String, Number, Object, Array, isFinite,
    PropertiesService: { getScriptProperties: () => store },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities: { sleep: (ms: number) => { clock += ms; } },
    Logger: { log() {} },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    DocumentApp: { create: () => ({ getId: () => "doc" }) },
    SpreadsheetApp: {
      create: () => ({ getSheets: () => [{ appendRow() {} }], getId: () => "sheet" }),
      openById: () => ({ getSheets: () => [{ getLastRow: () => 1, getRange: () => ({ setValues() {} }) }] }),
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
          if (request.insertText) body = body.slice(0, -1) + request.insertText.text + "\n";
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
    props, writes,
    start: (request: object) => context.avvia(request),
    stop: () => context.ferma(),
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
  for (let i = 0; i < 400 && JSON.parse(s.props.job).state === "active"; ++i) {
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
  for (let i = 0; i < 400 && JSON.parse(s.props.job).state === "active"; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  assert.equal(s.status().state, "done");
  assert.equal(s.body(), text + "\n");
  // blocchi più grandi: molte meno scritture delle parole del testo
  assert.ok(s.status().counts.writes < text.split(/\s+/).length / 2);
});
