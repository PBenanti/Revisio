"use client";

import { useEffect, useState } from "react";
import { Droplets, ExternalLink, FileText, Play, Square, Table } from "lucide-react";
import { plainText, type Draft } from "../lib/document";
import {
  call, deploymentId, documentId, grace, pace, plausible, rhythmDefaults, serviceScope, stints,
  type Rhythm, type Status,
} from "../lib/drip";
import { exportScope, firebase, signIn } from "../lib/firebase";
import type { Session } from "../lib/planning";
import { GoogleMark } from "./dialogs";

const storageKey = "revisio-service";
const clock = new Intl.DateTimeFormat("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" });
const states = { none: "", active: "Scrittura in corso", done: "Scrittura completata", stopped: "Scrittura fermata", failed: "Scrittura interrotta" };

type DripProps = {
  doc: Draft; sessions: Session[]; token: string;
  connect: (token: string, seconds: number) => void;
  save: (id: string, drip: Draft["drip"]) => void;
};

export default function Drip({ doc, sessions, token, connect, save }: DripProps) {
  const [deployment, setDeployment] = useState("");
  const [rhythm, setRhythm] = useState<Rhythm>(() => ({ ...rhythmDefaults, ...doc.drip?.rhythm }));
  const [target, setTarget] = useState(() => doc.drip?.target ?? "");
  const [log, setLog] = useState(() => doc.drip?.log ?? true);
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [configured, setConfigured] = useState(true);
  const invalidTarget = Boolean(target.trim()) && !documentId(target);
  const ready = Boolean(token && deploymentId(deployment)) && !invalidTarget;

  useEffect(() => {
    try {
      setDeployment(localStorage.getItem(storageKey) ?? "");
    } catch {}
  }, []);

  useEffect(() => {
    firebase().then(fb => setConfigured(Boolean(fb)));
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, []);

  const active = status?.state === "active";
  useEffect(() => {
    if (!token || !deploymentId(deployment)) return;
    let live = true;
    const refresh = () => call(token, deployment, "stato")
      .then(next => { if (live) { setStatus(next); setError(""); } })
      .catch(e => { if (live) setError((e as Error).message); });
    refresh();
    const interval = active ? window.setInterval(refresh, 15_000) : undefined;
    return () => { live = false; window.clearInterval(interval); };
  }, [token, deployment, active]);

  const plan = stints(sessions, doc.paragraphs);
  const paces = plan.map(pace);
  const fastest = paces.indexOf(Math.max(...paces));
  const slowest = Math.round(Math.min(...paces));
  const quickest = Math.round(paces[fastest]);
  const late = plan[0].start < now - grace;
  const own = Boolean(status && status.state !== "none" && status.started === doc.drip?.started);
  const elsewhere = active && !own;

  function configure(value: string) {
    setDeployment(value);
    try { localStorage.setItem(storageKey, value); } catch {}
  }

  async function login() {
    setBusy(true);
    setError("");
    try {
      const auth = await signIn(`${exportScope} ${serviceScope}`);
      connect(auth.access_token, auth.expires_in);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send(action: "avvia" | "ferma") {
    setBusy(true);
    setError("");
    try {
      const next = await call(token, deployment, action, action === "ferma" ? undefined :
        { title: doc.title, text: plainText(doc), stints: plan, rhythm, log, docId: documentId(target) || undefined });
      setStatus(next);
      if (action === "avvia") save(doc.id, { rhythm, log, target: target.trim() || undefined, started: next.started, docId: next.docId, sheetId: next.sheetId });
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
    <p>Dimostratore didattico: un servizio Apps Script nel tuo account Google scrive il testo nel documento a piccoli frammenti, sessione per sessione, anche a computer spento. La cronologia delle versioni mostrerà una stesura graduale che non è mai avvenuta.</p>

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

    <label>Documento di destinazione
      <input value={target} placeholder="https://docs.google.com/document/d/… (vuoto: nuovo documento)" onChange={e => setTarget(e.target.value)} />
    </label>
    {invalidTarget && <small className="danger">Incolla l’indirizzo o l’ID di un documento Google.</small>}
    <div className="drip-grid">
      <label>Velocità (parole/min)<input min={5} max={65} {...number("speed")} /></label>
      <label>Irregolarità del ritmo<input min={0} max={1.2} step={0.05} {...number("jitter")} /></label>
      <label>Refusi corretti (%)<input min={0} max={30} {...number("typos", 100)} /></label>
      <label>Ripensamenti (%)<input min={0} max={50} {...number("rethinks", 100)} /></label>
      <label>Parole per inserimento<input min={1} max={12} step={1} {...number("words")} /></label>
    </div>
    <label className="restriction">
      <input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} />
      Registra ogni scrittura in un foglio Google (riferimento per i test di rilevamento)
    </label>
    <small>Ritmo richiesto dal piano: {slowest === quickest ? quickest : `${slowest}–${quickest}`} parole al minuto per sessione. Sotto la velocità indicata il servizio alterna raffiche e soste; sopra, accelera.</small>
    {paces[fastest] > plausible && <small className="danger">La sessione di {clock.format(plan[fastest].start)} richiede {Math.round(paces[fastest])} parole al minuto: una stesura così rapida non è credibile. Allunga la durata o le sessioni.</small>}

    <details open={!deploymentId(deployment)}>
      <summary>Servizio di scrittura</summary>
      <label>Eseguibile API di Apps Script<input value={deployment} placeholder="https://script.googleapis.com/v1/scripts/…:run" onChange={e => configure(e.target.value)} /></label>
      <small>Installa una volta il servizio della cartella <code>apps-script</code> seguendo il README, poi incolla qui l’URL o l’ID del deployment. Non è un segreto: il servizio risponde solo al tuo accesso Google.</small>
    </details>

    {!configured && <small className="danger">Firebase non è configurato: apri Revisio dall’indirizzo pubblicato o segui il README.</small>}
    {!token && status && <small>Collega Google per aggiornare lo stato: la scrittura avviata prosegue comunque.</small>}
    {late && !active && <small className="danger">Il piano inizia nel passato: aggiorna l’inizio nelle impostazioni (pulsante «Ora») prima di avviare.</small>}
    {elsewhere && <small className="danger">Il servizio sta già scrivendo un altro documento: un nuovo avvio lo interrompe.</small>}
    {error && <p role="alert">{error}</p>}
    <div className="drip-actions">
      {!token ? <button className="secondary" disabled={busy || !configured} onClick={login}><GoogleMark />{busy ? "Accesso in corso…" : "Connetti Google per la scrittura"}</button> :
        <button className="primary" disabled={busy || !ready || late} onClick={() => send("avvia")}>
          <Play />{busy ? "Attendere…" : active ? "Interrompi e riavvia" : "Avvia scrittura"}
        </button>}
      {active && token && <button className="secondary" disabled={busy} onClick={() => send("ferma")}><Square />Ferma</button>}
    </div>
    <small>Il testo, com’è ora, viene accodato sul servizio e aggiunto in fondo al documento indicato; senza destinazione ne viene creato uno nuovo su Drive. Le modifiche successive nell’editor non raggiungono la scrittura in corso.</small>
  </section>;
}
