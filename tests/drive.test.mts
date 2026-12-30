import assert from "node:assert/strict";
import test from "node:test";
import { createDocument, createFolder, kinds, link, list, move, query, rename, trash } from "../lib/drive.ts";

type Call = { url: URL; method: string; body?: Record<string, unknown> };
function mock(t: { mock: { method: Function } }, answers: (Response | (() => Response))[]) {
  const calls: Call[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url: new URL(url), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const answer = answers[Math.min(calls.length, answers.length) - 1];
    return typeof answer === "function" ? answer() : answer;
  });
  return calls;
}

test("drive: l'elenco mostra il contenuto della cartella, la ricerca attraversa tutto Drive", async t => {
  assert.match(query("abc", ""), /^'abc' in parents and trashed = false and \(/);
  assert.match(query("abc", " l'etica "), /^name contains 'l\\'etica' and trashed = false/);
  for (const kind of Object.values(kinds)) assert.ok(query("root", "").includes(kind));
  const calls = mock(t, [() => Response.json({ files: [{ id: "a", name: "Saggio", mimeType: kinds.document, modifiedTime: "2026-12-01T10:00:00Z" }] })]);
  assert.equal((await list("token", "root")).length, 1);
  assert.equal(calls[0].url.searchParams.get("orderBy"), "folder,name");
  await list("token", "root", "saggio");
  assert.equal(calls[1].url.searchParams.get("orderBy"), "folder,modifiedTime desc");
});

test("drive: creare cartelle e documenti, rinominare, cestinare", async t => {
  const calls = mock(t, [() => Response.json({ id: "n", name: "x", mimeType: kinds.folder, modifiedTime: "" })]);
  await createFolder("token", "root", " Corso ");
  assert.deepEqual(calls[0].body, { name: "Corso", mimeType: kinds.folder, parents: ["root"] });
  await createDocument("token", "f1", "Saggio");
  assert.deepEqual(calls[1].body, { name: "Saggio", mimeType: kinds.document, parents: ["f1"] });
  await rename("token", "a/b", "Nuovo");
  assert.equal(calls[2].method, "PATCH");
  assert.ok(calls[2].url.pathname.endsWith("/files/a%2Fb"));
  assert.deepEqual(calls[2].body, { name: "Nuovo" });
  await trash("token", "a");
  assert.deepEqual(calls[3].body, { trashed: true }); // nel cestino, mai un'eliminazione definitiva
  assert.ok(calls.every(call => call.method !== "DELETE"));
});

test("drive: lo spostamento toglie il file dalla cartella in cui si trova", async t => {
  const calls = mock(t, [() => Response.json({ parents: ["old"] }), () => Response.json({ id: "a", name: "x", mimeType: kinds.sheet, modifiedTime: "" })]);
  await move("token", "a", "new");
  assert.equal(calls[1].url.searchParams.get("addParents"), "new");
  assert.equal(calls[1].url.searchParams.get("removeParents"), "old");
});

test("drive: errori leggibili e collegamenti", async t => {
  mock(t, [new Response(null, { status: 403 }), new Response(null, { status: 401 }), new Response(null, { status: 404 })]);
  await assert.rejects(list("token", "root"), /accesso a Drive/);
  await assert.rejects(list("token", "root"), /Sessione scaduta/);
  await assert.rejects(trash("token", "a"), /non esiste più/);
  assert.match(link({ id: "f", name: "", mimeType: kinds.folder, modifiedTime: "" }), /drive\/folders\/f$/);
  assert.match(link({ id: "s", name: "", mimeType: kinds.sheet, modifiedTime: "" }), /spreadsheets\/d\/s\/edit$/);
});
