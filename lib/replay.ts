import type { Event } from "./drip";

// Ricostruzione del documento per l'Aula: il testo com'è dopo un certo numero di eventi, con i
// segni di ciò che è accaduto (refusi, bozze, correzioni, revisioni) e, per qualche secondo,
// il testo appena cancellato.

export type Mark = "plain" | "wrong" | "typofix" | "draft" | "fixed" | "revised" | "ghost";
export type Run = { text: string; mark: Mark; caret?: boolean };
export type Tally = { writes: number; typos: number; fixes: number; drafts: number; revisions: number; rethinks: number; pauses: number };

const ghostLife = 8_000; // millisecondi in cui il testo cancellato resta visibile, barrato

// Tempo di riproduzione: le attese lunghe (soste, pause tra sessioni) sono accorciate a 15 secondi.
export function playback(events: Event[]) {
  const times: number[] = [];
  events.forEach((event, i) => times.push(i ? times[i - 1] + Math.min(15_000, Math.max(0, event[0] - events[i - 1][0])) : 0));
  return times;
}

export function tally(events: Event[], count: number): Tally {
  const total = { writes: 0, typos: 0, fixes: 0, drafts: 0, revisions: 0, rethinks: 0, pauses: 0 };
  for (let i = 0; i < count; ++i) {
    const kind = events[i][1];
    if (kind === "sosta") total.pauses++;
    else if (kind !== "fine") total.writes++;
    if (kind === "refuso") total.typos++;
    if (kind === "correzione") total.fixes++;
    if (kind === "bozza") total.drafts++;
    if (kind === "revisione") total.revisions++;
    if (kind === "ripensamento") total.rethinks++;
  }
  return total;
}

const codes: Record<string, Mark> = { p: "plain", w: "wrong", t: "typofix", d: "draft", f: "fixed", r: "revised" };
const letter: Record<string, string> = { refuso: "w", bozza: "d", correzione: "f", revisione: "r" };

// Scorre gli eventi tenendo lo stato del documento: avanzare costa poco, tornare indietro riparte
// dall'inizio. `now` è l'istante mostrato, nella scala degli eventi (orologio reale dal vivo,
// istante dell'ultimo evento in riproduzione).
export class Reel {
  private at = 0;
  private text = "";
  private marks = ""; // un segno per carattere, in codice
  private caret = 0;
  private ghosts: { at: number; text: string; time: number }[] = [];
  private events: Event[];

  constructor(events: Event[]) { this.events = events; }

  seek(count: number, now: number): { runs: Run[]; text: string } {
    if (count < this.at) { this.at = 0; this.text = ""; this.marks = ""; this.caret = 0; this.ghosts = []; }
    for (; this.at < count && this.at < this.events.length; ++this.at) this.step(this.at);
    const ghosts = this.ghosts.filter(ghost => now - ghost.time < ghostLife && now >= ghost.time).sort((a, b) => a.at - b.at);
    const runs: Run[] = [];
    const push = (value: string, mark: Mark) => {
      const last = runs[runs.length - 1];
      if (!value) return;
      if (last && last.mark === mark && !last.caret) last.text += value; else runs.push({ text: value, mark });
    };
    let ghost = 0;
    for (let i = 0; i <= this.text.length; ++i) {
      for (; ghost < ghosts.length && ghosts[ghost].at <= i; ++ghost) push(ghosts[ghost].text, "ghost");
      if (i === this.caret) {
        if (runs.length) runs[runs.length - 1].caret = true; else runs.push({ text: "", mark: "plain", caret: true });
      }
      if (i < this.text.length) {
        // i tratti senza segni, i più lunghi, si copiano in blocco
        let end = i + 1;
        const code = this.marks[i];
        while (end < this.text.length && this.marks[end] === code && end !== this.caret && !(ghost < ghosts.length && ghosts[ghost].at <= end)) ++end;
        push(this.text.slice(i, end), codes[code]);
        i = end - 1;
      }
    }
    return { runs, text: this.text };
  }

  private step(i: number) {
    const [time, kind, at, removed, inserted] = this.events[i];
    if (kind === "sosta" || kind === "fine") return;
    // i testi cancellati più a valle seguono lo spostamento del testo; ciò che viene scritto nel
    // punto di una cancellazione compare dopo il testo barrato
    this.ghosts = this.ghosts.filter(ghost => time - ghost.time < ghostLife).map(ghost =>
      ({ ...ghost, at: ghost.at > at + removed || (removed > 0 && ghost.at === at + removed) ? ghost.at + inserted.length - removed : Math.min(ghost.at, at) }));
    if (removed) this.ghosts.push({ at, text: this.text.slice(at, at + removed), time });
    // la parola riscritta dopo un refuso cancellato è un «refuso corretto»
    const previous = this.events[i - 1];
    const code = kind === "scrittura" && previous?.[1] === "cancellazione" && this.events[i - 2]?.[1] === "refuso" && previous[2] === at
      ? "t" : letter[kind] ?? "p";
    this.text = this.text.slice(0, at) + inserted + this.text.slice(at + removed);
    this.marks = this.marks.slice(0, at) + code.repeat(inserted.length) + this.marks.slice(at + removed);
    this.caret = at + inserted.length;
  }
}

// Il documento dopo i primi `count` eventi, all'istante `now`.
export function frame(events: Event[], count: number, now: number) {
  return new Reel(events).seek(count, now);
}
