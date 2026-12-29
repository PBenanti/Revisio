"use client";

import { useEffect, useState } from "react";
import { Droplets, ExternalLink, FileText, Play, Square, Table } from "lucide-react";
import { plainText, type Draft } from "../lib/document";
import {
  call, grace, pace, plausible, rhythmDefaults, stints, validService,
  type Rhythm, type Service, type Status,
} from "../lib/drip";
import type { Session } from "../lib/planning";

const storageKey = "revisio-service";
const clock = new Intl.DateTimeFormat("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" });
const states = { none: "", active: "Scrittura in corso", done: "Scrittura completata", stopped: "Scrittura fermata", failed: "Scrittura interrotta" };

type DripProps = { doc: Draft; sessions: Session[]; save: (id: string, drip: Draft["drip"]) => void };

export default function Drip({ doc, sessions, save }: DripProps) {
  const [service, setService] = useState<Service>({ url: "", key: "" });
  const [rhythm, setRhythm] = useState<Rhythm>(() => doc.drip?.rhythm ?? rhythmDefaults);
  const [log, setLog] = useState(() => doc.drip?.log ?? true);
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const ready = validService(service);
  const { url, key } = service;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (saved?.url && saved?.key) setService({ url: String(saved.url), key: String(saved.key) });
    } catch {}
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, []);

  const active = status?.state === "active";
  useEffect(() => {
    if (!validService({ url, key })) return;
    let live = true;
    const refresh = () => call({ url, key }, { action: "status" })
      .then(next => { if (live) { setStatus(next); setError(""); } })
      .catch(e => { if (live) setError((e as Error).message); });
    refresh();
    const interval = active ? window.setInterval(refresh, 15_000) : undefined;
    return () => { live = false; window.clearInterval(interval); };
  }, [url, key, active]);

  const plan = stints(sessions, doc.paragraphs);
  const paces = plan.map(pace);
  const fastest = paces.indexOf(Math.max(...paces));
  const slowest = Math.round(Math.min(...paces));
  const quickest = Math.round(paces[fastest]);
  const late = plan[0].start < now - grace;
  const own = Boolean(status && status.state !== "none" && status.started === doc.drip?.started);
  const elsewhere = active && !own;

  function configure(change: Partial<Service>) {
    const next = { ...service, ...change };
    setService(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
  }

  async function send(action: "start" | "stop") {
    setBusy(true);
    setError("");
    try {
      const request = action === "stop" ? { action } :
        { action, title: doc.title, text: plainText(doc), stints: plan, rhythm, log };
      const next = await call(service, request);
      setStatus(next);
      if (action === "start") save(doc.id, { rhythm, log, started: next.started, docId: next.docId, sheetId: next.sheetId });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const percent = (value: number) => Math.round(value * 100);
  const number = (name: keyof Rhythm, scale = 1) => ({
    type: "number", required: true, value: Math.round(rhythm[name] * scale * 100) / 100,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setRhythm({ ...rhythm, [name]: Number(e.target.value) / scale }),
  });

  return <section className="drip card">
    <h2><Droplets className="accent" size={20} />Scrittura programmata su Google Docs</h2>
    <p>Dimostratore didattico: un servizio sul tuo account Google scrive il testo nel documento a piccoli frammenti, sessione per sessione, anche a computer spento. La cronologia delle versioni mostrerà una stesura graduale che non è mai avvenuta.</p>

    {own && status && <div className="drip-status" role="status">
      <div className="agenda-stats">
        <span>{states[status.state]} · sessione {status.stint} di {status.stints}
          {status.waitingUntil > now ? ` · riprende ${clock.format(status.waitingUntil)}` : ""}</span>
        <strong className="accent">{percent(status.position / Math.max(1, status.length))}%</strong>
      </div>
      <progress value={status.position} max={status.length} />
      <small>{status.counts.writes} scritture · {status.counts.typos} refusi corretti · {status.counts.rethinks} ripensamenti</small>
      {status.error && <small className="danger">Ultimo errore: {status.error}</small>}
    </div>}
    {doc.drip?.docId && <div className="drip-links">
      <a target="_blank" rel="noreferrer" href={`https://docs.google.com/document/d/${encodeURIComponent(doc.drip.docId)}/edit`}><FileText size={16} />Apri il documento <ExternalLink size={14} /></a>
      {doc.drip.sheetId && <a target="_blank" rel="noreferrer" href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(doc.drip.sheetId)}/edit`}><Table size={16} />Apri il registro <ExternalLink size={14} /></a>}
    </div>}

    <div className="drip-grid">
      <label>Velocità (parole/min)<input min={5} max={65} {...number("speed")} /></label>
      <label>Irregolarità del ritmo<input min={0} max={1.2} step={0.05} {...number("jitter")} /></label>
      <label>Refusi corretti (%)<input min={0} max={30} {...number("typos", 100)} /></label>
      <label>Ripensamenti (%)<input min={0} max={50} {...number("rethinks", 100)} /></label>
    </div>
    <label className="restriction">
      <input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} />
      Registra ogni scrittura in un foglio Google (riferimento per i test di rilevamento)
    </label>
    <small>Ritmo richiesto dal piano: {slowest === quickest ? quickest : `${slowest}–${quickest}`} parole al minuto per sessione. Sotto la velocità indicata il servizio alterna raffiche e soste; sopra, accelera.</small>
    {paces[fastest] > plausible && <small className="danger">La sessione di {clock.format(plan[fastest].start)} richiede {Math.round(paces[fastest])} parole al minuto: una stesura così rapida non è credibile. Allunga la durata o le sessioni.</small>}

    <details open={!ready}>
      <summary>Servizio di scrittura</summary>
      <label>Indirizzo della web app<input type="url" value={url} placeholder="https://script.google.com/macros/s/…/exec" onChange={e => configure({ url: e.target.value })} /></label>
      <label>Chiave<input type="password" value={key} autoComplete="off" onChange={e => configure({ key: e.target.value })} /></label>
      <small>Installa una volta il servizio della cartella <code>apps-script</code> seguendo il README. Indirizzo e chiave restano in questo browser.</small>
    </details>

    {late && !active && <small className="danger">Il piano inizia nel passato: aggiorna l’inizio nelle impostazioni (pulsante «Ora») prima di avviare.</small>}
    {elsewhere && <small className="danger">Il servizio sta già scrivendo un altro documento: un nuovo avvio lo interrompe.</small>}
    {error && <p role="alert">{error}</p>}
    <div className="drip-actions">
      <button className="primary" disabled={busy || !ready || late} onClick={() => send("start")}>
        <Play />{busy ? "Attendere…" : active ? "Interrompi e riavvia" : "Avvia scrittura"}
      </button>
      {active && <button className="secondary" disabled={busy} onClick={() => send("stop")}><Square />Ferma</button>}
    </div>
    <small>Viene inviato il testo com’è ora e creato un nuovo documento su Drive. Le modifiche successive nell’editor non raggiungono la scrittura in corso.</small>
  </section>;
}
