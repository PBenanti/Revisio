import test from "node:test";
import assert from "node:assert/strict";
import { newDraft, plainText, replaceParagraph, snapshot } from "../lib/document.ts";
import { publish } from "../lib/google.ts";

test("importazione: conserva righe vuote, spazi e Unicode, normalizza CRLF", () => {
  const draft = newDraft(" Prova ", "Città 🌱\r\n\r\n  testo\n");
  assert.equal(draft.title, "Prova");
  assert.equal(plainText(draft), "Città 🌱\n\n  testo\n");
});

test("la modifica invalida solo la conferma del paragrafo interessato", () => {
  const draft = newDraft("Prova", "Uno\n\nDue");
  draft.paragraphs.forEach(p => { p.reviewed = true; });
  const edited = replaceParagraph(draft, 0, "Primo\nAltro");
  assert.deepEqual(edited.paragraphs.map(p => p.reviewed), [false, false, true]);
  assert.equal(plainText(edited), "Primo\nAltro\n\nDue");
  assert.equal(plainText(draft), "Uno\n\nDue");
});

test("la conferma non crea versioni, il cambio di testo sì", () => {
  const draft = newDraft("Prova", "Testo");
  draft.paragraphs[0].reviewed = true;
  assert.equal(snapshot(draft), draft);
  const next = snapshot({ ...draft, ...replaceParagraph(draft, 0, "Modifica") });
  assert.deepEqual(next.versions.map(v => v.text), ["Modifica", "Testo"]);
  assert.equal(snapshot(next), next);
});

test("la cronologia conserva al massimo 100 versioni per documento", () => {
  let doc = newDraft("Inizio", "Testo");
  for (let i = 0; i < 105; ++i) doc = snapshot({ ...doc, title: `${i}` });
  assert.equal(doc.versions.length, 100);
  assert.equal(doc.versions[0].title, "104");
});

test("Google Docs: creazione e aggiornamento condizionale in unità UTF-16", async t => {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return Response.json(calls.length === 1 ? { documentId: "doc1", revisionId: "r1" } :
      { writeControl: { requiredRevisionId: `r${calls.length}` } });
  });
  const first = await publish("test", "Titolo", "A🌱");
  assert.equal(first.length, 3);
  assert.deepEqual(calls[0].body, { title: "Titolo" });
  assert.deepEqual(calls[1].body.writeControl, { requiredRevisionId: "r1" });
  const next = await publish("test", "Titolo", "B", first);
  assert.equal(next.revision, "r3");
  assert.equal(calls[2].url, "https://docs.googleapis.com/v1/documents/doc1:batchUpdate");
  assert.deepEqual(calls[2].body, {
    writeControl: { requiredRevisionId: "r2" },
    requests: [
      { deleteContentRange: { range: { startIndex: 1, endIndex: 4 } } },
      { insertText: { location: { index: 1 }, text: "B" } },
    ],
  });
});

test("Google Docs: una revisione rifiutata non viene riscritta forzatamente", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 400 }));
  await assert.rejects(publish("test", "Titolo", "Testo", { id: "doc", revision: "old", length: 3 }), /rifiutato/);
  assert.equal(fetch.mock.callCount(), 1);
});
