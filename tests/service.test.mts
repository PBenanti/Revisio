import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { splitText, plainText } from "../lib/document.ts";
import { defaults, schedule } from "../lib/planning.ts";
import { stints } from "../lib/drip.ts";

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
    Utilities: { sleep: (ms: number) => { clock += ms; }, getUuid: () => "0000-1111" },
    Logger: { log() {} },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) },
    DocumentApp: { create: () => ({ getId: () => "doc" }) },
    SpreadsheetApp: {
      create: () => ({ getSheets: () => [{ appendRow() {} }], getId: () => "sheet" }),
      openById: () => ({ getSheets: () => [{ getLastRow: () => 1, getRange: () => ({ setValues() {} }) }] }),
    },
    ContentService: { createTextOutput: (text: string) => ({ text, setMimeType() { return this; } }), MimeType: { JSON: "json" } },
    Docs: { Documents: {
      get: () => ({ body: { content: [{ endIndex: body.length + 1 }] } }),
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
  context.configura();
  const post = (request: object) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify({ key: props.key, ...request }) } }).text);
  return {
    post, props, writes,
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

test("servizio: rifiuta richieste senza chiave e piani incompleti o già trascorsi", () => {
  const s = service(start);
  assert.match(s.post({ key: "sbagliata", action: "status" }).error, /Chiave/);
  assert.match(s.post({ action: "start", text, stints: plan.slice(0, -1) }).error, /non copre/);
  const late = service(start + 6 * 60_000);
  assert.match(late.post({ action: "start", text, stints: plan }).error, /passato/);
});

test("servizio: scrive tutto il testo nelle sessioni previste, entro il limite dell’API", () => {
  const s = service(start);
  assert.equal(s.post({ action: "start", title: "Prova", text, stints: plan, log: true, rhythm: { typos: 0.1, rethinks: 0.2 } }).state, "active");
  let next = start + 40_000;
  for (let i = 0; i < 400 && JSON.parse(s.props.job).state === "active"; ++i) {
    s.advance(next);
    s.tick();
    next += 60_000 * Math.max(1, Math.ceil((s.now() - next) / 60_000));
  }
  const status = s.post({ action: "status" });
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
  s.post({ action: "start", text, stints: plan });
  s.advance(start + 60_000);
  s.tick();
  const written = s.body().length;
  assert.ok(written > 1);
  assert.equal(s.post({ action: "stop" }).state, "stopped");
  s.advance(s.now() + 60_000);
  s.tick();
  assert.equal(s.body().length, written);
});
