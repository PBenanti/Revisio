import test from "node:test";
import assert from "node:assert/strict";
import { newDraft, snapshot, splitText } from "../lib/document.ts";
import { defaults, newClock, schedule, timeLeft, toggleClock } from "../lib/planning.ts";

const settings = { ...defaults(), start: "2026-12-28T09:00" };
const paragraphs = splitText("A\nB\nC\nD\nE\nF");
const minute = 60_000;

test("raggruppa i paragrafi una volta sola e rispetta la pausa minima", () => {
  const { sessions } = schedule(settings, paragraphs);
  assert.deepEqual(sessions.map(s => s.indices), [[0, 1, 2], [3, 4, 5]]);
  assert.equal(sessions[1].start - sessions[0].end, 5 * minute);
  assert.equal(sessions[0].end - sessions[0].start, 25 * minute);
});

test("limiti di 30 minuti e sette giorni; nessuna sessione fuori fascia", () => {
  assert.equal(schedule({ ...settings, duration: 30 }, paragraphs).sessions.length, 1);
  const weekly = { ...settings, duration: 10080, restricted: true, days: [1, 3, 5], from: "10:00", to: "11:00" };
  const { sessions } = schedule(weekly, paragraphs);
  assert.deepEqual(sessions.map(s => new Date(s.start).getDay()), [1, 1, 3, 3, 5, 5]);
  for (const session of sessions) {
    assert.equal(new Date(session.start).getHours(), 10);
    assert.equal(new Date(session.end).getHours(), 10);
  }
});

test("segnala piani impossibili, dati non validi e testo vuoto", () => {
  for (const change of [{ days: [] }, { duration: 29 }, { duration: 10081 }, { work: 0 },
    { pause: -1 }, { start: "" }, { restricted: true, from: "11:00", to: "12:00" },
    { restricted: true, from: "18:00", to: "09:00" }]) {
    assert.ok(schedule({ ...settings, ...change }, paragraphs).error);
  }
  assert.ok(schedule(settings, splitText(" \n")).error);
});

test("attraversa la mezzanotte solo quando il giorno successivo è abilitato", () => {
  const late = { ...settings, start: "2026-12-28T23:55", duration: 30 };
  assert.equal(schedule(late, paragraphs).sessions.length, 1);
  assert.equal(schedule({ ...late, days: [1] }, paragraphs).sessions.length, 0);
});

test("ignora i paragrafi vuoti e non modifica testo, conferme o cronologia", () => {
  const draft = newDraft("Prova", "\nA\n \nB\n");
  draft.paragraphs[1].reviewed = true;
  const before = structuredClone(draft);
  assert.deepEqual(schedule(settings, draft.paragraphs).sessions.flatMap(s => s.indices), [1, 3]);
  assert.deepEqual(draft, before);
  const planned = { ...draft, plan: { settings, clock: newClock(settings) } };
  assert.equal(snapshot(planned), planned);
});

test("timer persistente: sospensione, ripresa, termine e avvio manuale della pausa", () => {
  const clock = newClock(settings);
  const started = toggleClock({ settings, clock }, 0);
  const loaded = structuredClone(started);
  assert.equal(timeLeft(loaded, 4 * minute), 21 * minute);
  const paused = toggleClock({ settings, clock: loaded }, 5 * minute);
  assert.equal(timeLeft(paused, 60 * minute), 20 * minute);
  const resumed = toggleClock({ settings, clock: paused }, 61 * minute);
  assert.equal(timeLeft(resumed, 82 * minute), 0);
  assert.equal(resumed.mode, "work");
  const rest = toggleClock({ settings, clock: resumed }, 83 * minute);
  assert.equal(rest.mode, "pause");
  assert.equal(rest.until, 88 * minute);
  assert.equal(toggleClock({ settings, clock: rest }, 90 * minute).mode, "work");
});

test("con pausa zero si può iniziare subito una nuova sessione", () => {
  const clock = { ...newClock(settings), until: 25 * minute };
  const next = toggleClock({ settings: { ...settings, pause: 0 }, clock }, 26 * minute);
  assert.equal(next.mode, "work");
  assert.equal(next.until, 51 * minute);
});
