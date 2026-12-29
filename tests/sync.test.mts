import test from "node:test";
import assert from "node:assert/strict";
import { newDraft, sample, type Draft } from "../lib/document.ts";
import { merge, remote } from "../lib/sync.ts";

const at = (draft: Draft, updated: number): Draft => ({ ...draft, updated });

test("sincronizzazione: vince la modifica più recente e la cronologia resta locale", () => {
  const open = at(newDraft("Aperto", "locale"), 10);
  const other = at(newDraft("Altro", "vecchio"), 10);
  const newer = { ...remote(at(newDraft("Altro", "nuovo dal telefono"), 20)), id: other.id };
  const older = { ...remote(at(newDraft("Aperto", "superato"), 5)), id: open.id };
  const fresh = remote(at(newDraft("Dal cloud", "testo"), 15));
  const result = merge([open, other], [newer, older, fresh]);
  assert.deepEqual(result.drafts.map(d => d.title), ["Aperto", "Altro", "Dal cloud"]);
  assert.equal(result.drafts[0], open);
  assert.equal(result.drafts[1].paragraphs[0].text, "nuovo dal telefono");
  assert.equal(result.drafts[1].versions, other.versions);
  assert.equal(result.drafts[2].versions[0].text, "testo");
  assert.deepEqual(result.changed.map(d => d.title), ["Altro", "Dal cloud"]);
  assert.deepEqual(result.upload.map(d => d.title), ["Aperto"]);
  assert.equal("versions" in newer, false);
});

test("sincronizzazione: copie allineate non producono scritture; l’esempio intatto resta locale", () => {
  const draft = newDraft("Uguale", "testo");
  const again = merge([draft], [remote(draft)]);
  assert.deepEqual([again.changed.length, again.upload.length], [0, 0]);
  assert.equal(merge([sample()], []).upload.length, 0);
  const plan = { ...draft, plan: undefined, updated: draft.updated + 1 };
  assert.equal("plan" in remote(plan), false);
});
