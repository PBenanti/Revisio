"use client";

import { useEffect, useState } from "react";
import {
  CalendarDays, Check, ChevronRight, CircleCheck, Coffee, Pause, Play,
  RotateCcw, SlidersHorizontal, Timer,
} from "lucide-react";
import type { Draft } from "../lib/document";
import {
  defaults, newClock, schedule, timeLeft, toggleClock,
  type Plan, type Settings,
} from "../lib/planning";
import { Modal } from "./dialogs";
import Drip from "./drip";
import "./planner.css";

const days = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const periods: [number, string][] = [
  [30, "30 minuti"], [60, "1 ora"], [120, "2 ore"], [240, "4 ore"],
  [1440, "1 giorno"], [4320, "3 giorni"], [10080, "1 settimana"],
];
const time = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });
const date = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long" });
const deadline = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeStyle: "short" });

export function SessionTimer({ plan, save }: { plan: Plan; save: (plan: Plan) => void }) {
  const { settings, clock } = plan;
  const [now, setNow] = useState(Date.now);
  const remaining = timeLeft(clock, now);
  const running = Boolean(clock.until && remaining);
  const seconds = Math.ceil(remaining / 1000);
  const digits = (value: number) => String(value).padStart(2, "0");
  const resting = clock.mode === "pause";
  const nextRest = !resting && settings.pause > 0;
  const action = running ? "Sospendi" : remaining === 0 ? nextRest ? "Inizia pausa" : "Nuova sessione" :
    remaining < newClock(settings, clock.mode).remaining ? "Riprendi" : "Avvia timer";

  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const interval = window.setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [running]);

  return <div className="session-timer">
    {resting ? <Coffee className="accent" /> : <Timer className="accent" />}
    <div className="mr-auto">
      <strong role="timer">{digits(Math.floor(seconds / 60))}:{digits(seconds % 60)}</strong>
      <span role="status">{resting ? "Pausa" : "Revisione"}{!remaining ? " terminata" : ""}</span>
    </div>
    <button className="primary" onClick={() => {
      const instant = Date.now();
      setNow(instant);
      save({ settings, clock: toggleClock(plan, instant) });
    }}>{running ? <Pause /> : <Play />}{action}</button>
    <button className="icon" title="Reimposta timer di revisione" onClick={() => save({ settings, clock: newClock(settings) })}><RotateCcw /></button>
  </div>;
}

type PlannerProps = {
  doc: Draft; save: (plan?: Plan) => void; edit: (index: number) => void;
  saveDrip: (id: string, drip: Draft["drip"]) => void;
  token: string; login: () => Promise<string | undefined>; openSettings: () => void;
  // "revisione": calendario e timer; "scrittura": tempi e scrittura programmata.
  mode: "revisione" | "scrittura";
};

export default function Planner({ doc, save, saveDrip, token, login, openSettings, mode, edit }: PlannerProps) {
  const { plan, paragraphs } = doc;
  const [settings, setSettings] = useState(() => plan?.settings ?? defaults());
  const [custom, setCustom] = useState(() => !periods.some(([value]) => value === settings.duration));
  const [remove, setRemove] = useState(false);
  const preview = !plan || settings !== plan.settings;
  const { sessions, error } = schedule(settings, paragraphs);
  const indices = sessions.flatMap(session => session.indices);
  const confirmed = indices.filter(i => paragraphs[i].reviewed).length;
  const percent = indices.length ? Math.round(confirmed / indices.length * 100) : 0;
  const upcoming = indices.find(i => !paragraphs[i].reviewed);

  function update(change: Partial<Settings>) {
    setSettings({ ...settings, ...change });
  }

  function reset(next: Settings) {
    setSettings(next);
    setCustom(!periods.some(([value]) => value === next.duration));
  }

  return <div className={`planner ${plan ? "" : "new-plan"} ${mode}`}>
    {mode === "revisione" && <section className="agenda card">
      <div className="agenda-header">
        <h2><CalendarDays className="accent" size={21} />{preview ? "Anteprima del piano" : "Calendario di revisione"}</h2>
        {!error && <>
          <div className="agenda-stats">
            <span>{sessions.length} {sessions.length === 1 ? "sessione" : "sessioni"} · {confirmed} di {indices.length} paragrafi rivisti</span>
            <strong className="accent">{percent}%</strong>
          </div>
          <progress value={confirmed} max={indices.length} />
        </>}
      </div>
      {plan && !preview && <SessionTimer plan={plan} save={save} />}
      {error ? <p role="alert" className="plan-notice">{error}</p> :
        <div className="schedule">
          {sessions.map(({ start, end, indices: block }, i) => {
            const first = block[0];
            const last = block[block.length - 1];
            const target = block.find(n => !paragraphs[n].reviewed);
            const words = block.reduce((sum, n) => sum + (paragraphs[n].text.match(/\S+/g)?.length ?? 0), 0);
            const day = date.format(start);
            return <div key={start}>
              {(!i || day !== date.format(sessions[i - 1].start)) && <h3>{day}</h3>}
              <button className={`slot ${target !== undefined && target === upcoming ? "next-slot" : ""}`}
                title="Apri il blocco nell’editor" disabled={preview} onClick={() => edit(target ?? first)}>
                <span className="slot-time">{time.format(start)}<small>{date.format(end) !== day ? "+1 g · " : ""}{time.format(end)}</small></span>
                <span className="slot-info">
                  <strong>{first === last ? `Paragrafo ${first + 1}` : `Paragrafi ${first + 1}–${last + 1}`}</strong>
                  <small>{words} {words === 1 ? "parola" : "parole"} · {paragraphs[first].text}</small>
                </span>
                {target === undefined ? <CircleCheck size={20} className="success" aria-label="Completata" /> :
                  !preview && <ChevronRight size={19} aria-label="Apri nell’editor" />}
              </button>
            </div>;
          })}
        </div>}
      <p className="plan-notice">{preview ? "Salva il piano per aprire i blocchi nell’editor e utilizzare il timer." :
        "Apri una sessione e conferma i paragrafi nell’editor. Il timer non modifica il testo né lo stato di revisione."}</p>
    </section>}
    <form className="settings card" onSubmit={e => {
      e.preventDefault();
      if (!error && preview) save({ settings, clock: newClock(settings) });
    }}>
      <h2><SlidersHorizontal className="accent" size={19} />{mode === "scrittura" ? "Tempi" : "Impostazioni del piano"}</h2>
      <div className="start-date">
        <label htmlFor="plan-start">Inizio · ora locale</label>
        <span className="flex gap-2">
          <input id="plan-start" type="datetime-local" required value={settings.start} onChange={e => update({ start: e.target.value })} />
          <button type="button" className="secondary" onClick={() => update({ start: defaults().start })}>Ora</button>
        </span>
      </div>
      <label>Durata complessiva
        <select value={custom ? "custom" : settings.duration} onChange={e => {
          const value = e.target.value;
          setCustom(value === "custom");
          if (value !== "custom") update({ duration: Number(value) });
        }}>
          {periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          <option value="custom">Personalizzata</option>
        </select>
      </label>
      {custom && <label>Durata in minuti
        <input type="number" min={30} max={10080} required value={settings.duration || ""} onChange={e => update({ duration: Number(e.target.value) })} />
      </label>}
      <div className="setting-pair">
        <label>Sessione (min)<input type="number" required min={5} max={120} value={settings.work || ""} onChange={e => update({ work: Number(e.target.value) })} /></label>
        <label>Pausa (min)<input type="number" required min={0} max={60} value={settings.pause} onChange={e => update({ pause: Number(e.target.value) })} /></label>
      </div>
      <fieldset>
        <legend>Giorni di lavoro</legend>
        <div className="weekdays">
          {[1, 2, 3, 4, 5, 6, 0].map(day => {
            const checked = settings.days.includes(day);
            return <button type="button" key={day} aria-label={days[day]} aria-pressed={checked}
              onClick={() => update({ days: checked ? settings.days.filter(d => d !== day) : [...settings.days, day] })}>
              {days[day].slice(0, 2)}
            </button>;
          })}
        </div>
      </fieldset>
      <label className="restriction">
        <input type="checkbox" checked={settings.restricted} onChange={e => update({ restricted: e.target.checked })} />
        Limita la fascia oraria
      </label>
      {settings.restricted && <div className="setting-pair">
        <label>Dalle<input type="time" required value={settings.from} onChange={e => update({ from: e.target.value })} /></label>
        <label>Alle<input type="time" required value={settings.to} onChange={e => update({ to: e.target.value })} /></label>
      </div>}
      {!error && <small>Termine: {deadline.format(new Date(settings.start).getTime() + settings.duration * 60000)}</small>}
      {error && <small className="danger">{error}</small>}
      {plan && preview && <small>Salvare le modifiche reimposta il timer.</small>}
      {preview && <button className="primary" disabled={!!error}><Check />{plan ? "Aggiorna piano" : "Salva piano"}</button>}
      {plan && <button className="secondary" type="button" onClick={() => preview ? reset(plan.settings) : setRemove(true)}>
        {preview ? "Annulla modifiche" : "Rimuovi piano"}
      </button>}
    </form>
    {mode === "scrittura" && (plan && !preview && !error ?
      <Drip doc={doc} sessions={sessions} token={token} login={login} openSettings={openSettings} save={saveDrip} /> :
      <section className="card drip"><h2>Scrittura programmata su Google Docs</h2><p>Imposta i tempi e premi «{plan ? "Aggiorna piano" : "Salva piano"}»: qui compariranno destinazione, ritmo e avvio.</p></section>)}
    {remove && <Modal title="Rimuovere il piano?" close={() => setRemove(false)}>
      <p>Il timer e il calendario saranno rimossi. Il testo e le conferme di revisione resteranno invariati.</p>
      <button className="primary" onClick={() => { save(undefined); reset(defaults()); setRemove(false); }}>Rimuovi piano</button>
    </Modal>}
  </div>;
}
