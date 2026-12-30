import type { Paragraph } from "./document";

export type Settings = {
  start: string;
  duration: number;
  work: number;
  pause: number;
  days: number[];
  restricted: boolean;
  from: string;
  to: string;
};
export type Clock = { mode: "work" | "pause"; remaining: number; until?: number };
export type Plan = { settings: Settings; clock: Clock };
export type Session = { start: number; end: number; indices: number[] };

const minute = 60_000;

export function localDateTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * minute).toISOString().slice(0, 16);
}

export function defaults(now = Date.now()): Settings {
  return {
    start: localDateTime(new Date(Math.ceil(now / minute) * minute)),
    duration: 60, work: 25, pause: 5, days: [1, 2, 3, 4, 5, 6, 0],
    restricted: false, from: "09:00", to: "18:00",
  };
}

export function newClock(settings: Settings, mode: Clock["mode"] = "work"): Clock {
  return { mode, remaining: settings[mode] * minute };
}

export function timeLeft(clock: Clock, now: number) {
  return clock.until === undefined ? clock.remaining : Math.max(0, Math.min(clock.remaining, clock.until - now));
}

export function toggleClock(plan: Plan, now: number): Clock {
  const { clock, settings } = plan;
  const left = timeLeft(clock, now);
  if (clock.until && left) return { mode: clock.mode, remaining: left };
  const next = left ? clock : newClock(settings, clock.mode === "work" && settings.pause ? "pause" : "work");
  return { ...next, until: now + next.remaining };
}

function atTime(day: Date, time: string) {
  const [hour, minutes] = time.split(":").map(Number);
  const date = new Date(day);
  return date.setHours(hour, minutes, 0, 0);
}

function availableSlots(s: Settings, start: number) {
  const deadline = start + s.duration * minute;
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  const windows: { from: number; to: number }[] = [];
  while (day.getTime() < deadline) {
    if (s.days.includes(day.getDay())) {
      const from = Math.max(start, atTime(day, s.restricted ? s.from : "00:00"));
      const to = Math.min(deadline, atTime(day, s.restricted ? s.to : "24:00"));
      const last = windows.at(-1);
      if (from < to) {
        if (last?.to === from) last.to = to;
        else windows.push({ from, to });
      }
    }
    // Local calendar dates can be 23 or 25 hours long.
    day.setDate(day.getDate() + 1);
  }
  const slots: number[] = [];
  let free = start;
  for (const window of windows) {
    free = Math.max(free, window.from);
    while (free + s.work * minute <= window.to) {
      slots.push(free);
      free += (s.work + s.pause) * minute;
    }
  }
  return slots;
}

// shortest: durata minima in minuti. La scrittura programmata ammette dimostrazioni brevi.
export function schedule(s: Settings, paragraphs: Paragraph[], shortest = 30): { error?: string; sessions: Session[] } {
  const invalid = (error: string) => ({ error, sessions: [] });
  const start = new Date(s.start).getTime();
  if (!Number.isFinite(start) || localDateTime(new Date(start)) !== s.start) return invalid("Scegli una data e un’ora di inizio valide.");
  if (!Number.isInteger(s.duration) || s.duration < shortest || s.duration > 10080) return invalid(`La durata deve essere compresa tra ${shortest} e 10.080 minuti.`);
  if (!Number.isInteger(s.work) || s.work < 5 || s.work > 120) return invalid("Imposta sessioni da 5 a 120 minuti.");
  if (!Number.isInteger(s.pause) || s.pause < 0 || s.pause > 60) return invalid("Imposta una pausa da 0 a 60 minuti.");
  if (!s.days.length) return invalid("Seleziona almeno un giorno.");
  if (s.restricted && (!s.from || !s.to || s.from >= s.to)) return invalid("La fine della fascia deve seguire l’inizio nello stesso giorno.");
  const indices = paragraphs.flatMap((p, i) => p.text.trim() ? [i] : []);
  if (!indices.length) return invalid("Aggiungi del testo nell’editor per creare il piano.");
  const slots = availableSlots(s, start);
  if (!slots.length) return invalid("Nessuna sessione entra nella fascia scelta. Estendi la durata o modifica gli orari.");
  const count = Math.min(slots.length, indices.length);
  // Keep paragraphs intact and spread the blocks across the available days.
  const sessions = Array.from({ length: count }, (_, i) => {
    const slot = count === 1 ? 0 : Math.round(i * (slots.length - 1) / (count - 1));
    const from = Math.floor(i * indices.length / count);
    const to = Math.floor((i + 1) * indices.length / count);
    return { start: slots[slot], end: slots[slot] + s.work * minute, indices: indices.slice(from, to) };
  });
  return { sessions };
}
