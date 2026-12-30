import test from "node:test";
import assert from "node:assert/strict";
import type { Event } from "../lib/drip.ts";
import { frame, playback, tally } from "../lib/replay.ts";

const t = 1_800_000_000_000;
const events: Event[] = [
  [t, "scrittura", 0, 0, "Viviamo in un "],
  [t + 2_000, "refuso", 14, 0, "modno "],
  [t + 4_000, "cancellazione", 14, 6, ""],
  [t + 5_000, "scrittura", 14, 0, "mondo "],
  [t + 7_000, "bozza", 20, 0, "che domanda"],
  [t + 9_000, "scrittura", 31, 0, " velocità."],
  [t + 60_000, "sosta", 41, 0, ""],
  [t + 600_000, "revisione", 20, 11, "che chiede"],
  [t + 601_000, "fine", 40, 0, ""],
];

test("aula: il documento ricostruito porta i segni di refusi, bozze e revisioni", () => {
  const typing = frame(events, 2, t + 2_500);
  assert.equal(typing.text, "Viviamo in un modno ");
  assert.deepEqual(typing.runs.map(r => [r.text, r.mark]), [["Viviamo in un ", "plain"], ["modno ", "wrong"]]);
  assert.equal(typing.runs[1].caret, true);

  // subito dopo la cancellazione il refuso resta visibile, barrato; la parola giusta è segnata
  const fixed = frame(events, 4, t + 5_500);
  assert.equal(fixed.text, "Viviamo in un mondo ");
  assert.deepEqual(fixed.runs.map(r => [r.text, r.mark]), [["Viviamo in un ", "plain"], ["modno ", "ghost"], ["mondo ", "typofix"]]);

  // più tardi il testo cancellato scompare e resta il segno discreto
  const later = frame(events, 6, t + 30_000);
  assert.deepEqual(later.runs.map(r => [r.text, r.mark]), [["Viviamo in un ", "plain"], ["mondo ", "typofix"], ["che domanda", "draft"], [" velocità.", "plain"]]);
  assert.equal(later.runs[3].caret, true);

  // la revisione di fine sessione sostituisce la bozza nel corpo del testo
  const revised = frame(events, 9, t + 601_000);
  assert.equal(revised.text, "Viviamo in un mondo che chiede velocità.");
  assert.deepEqual(revised.runs.map(r => [r.text, r.mark]),
    [["Viviamo in un ", "plain"], ["mondo ", "typofix"], ["che domanda", "ghost"], ["che chiede", "revised"], [" velocità.", "plain"]]);
  assert.equal(revised.runs.find(r => r.caret)?.text, "che chiede");
});

test("aula: conteggi e tempi di riproduzione con le pause accorciate", () => {
  assert.deepEqual(tally(events, events.length), { writes: 7, typos: 1, fixes: 0, drafts: 1, revisions: 1, rethinks: 0, pauses: 1 });
  assert.equal(tally(events, 2).typos, 1);
  const times = playback(events);
  assert.equal(times[0], 0);
  assert.equal(times[5], 9_000);
  assert.equal(times[6], 24_000, "una sosta di 51 secondi dura 15 secondi in riproduzione");
  assert.equal(times[7], 39_000);
});
