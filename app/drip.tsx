"use client";

import { useEffect, useState } from "react";
import { Droplets, ExternalLink, FastForward, FileText, FolderSearch, Play, RotateCw, Square, Table } from "lucide-react";
import { locate, propose, quota, type Edit, type Proposal, type Provider } from "../lib/alter";
import { plainText, splitText, type Draft } from "../lib/document";
import {
  call, deploymentId, documentId, grace, listDocuments, serviceVersion, shift, pace, plausible, rhythmDefaults, stints,
  type Doc, type Rhythm, type Status,
} from "../lib/drip";
import { firebase } from "../lib/firebase";
import { schedule, type Session } from "../lib/planning";
import { noModels, readDeployment, readModels, writeModels, type Models } from "../lib/settings";
import { GoogleMark } from "./dialogs";

// Le proposte del modello restano in memoria finché la pagina è aperta: per lo stesso testo e lo
// stesso modello la chiamata (a pagamento) parte una volta sola, anche se l'avvio va ripetuto.
const proposed = new Map<string, Proposal[]>();
const clock = new Intl.DateTimeFormat("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });
const states = { none: "", active: "Scrittura in corso", done: "Scrittura completata", stopped: "Scrittura fermata", failed: "Scrittura interrotta" };

type DripProps = {
  doc: Draft; sessions: Session[]; token: string;
  login: () => Promise<string | undefined>; openSettings: () => void;
  save: (id: string, drip: Draft["drip"]) => void;
};

export default function Drip({ doc, sessions, token, login, openSettings, save }: DripProps) {
  const [deployment, setDeployment] = useState("");
  const [rhythm, setRhythm] = useState<Rhythm>(() => ({ ...rhythmDefaults, ...doc.drip?.rhythm }));
  const [target, setTarget] = useState(() => doc.drip?.target ?? "");
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [configured, setConfigured] = useState(true);
  const [ai, setAi] = useState<Models>(noModels);
  const [edits, setEdits] = useState<Edit[]>();
  const [phase, setPhase] = useState("");
  const [picker, setPicker] = useState<{ search: string; docs?: Doc[]; error?: string }>();
  const [chosen, setChosen] = useState("");
  const invalidTarget = Boolean(target.trim()) && !documentId(target);
  const missingKey = ai.provider !== "none" && !ai.keys[ai.provider].trim();
  const ready = Boolean(token && deploymentId(deployment)) && !invalidTarget && !missingKey;

  useEffect(() => {
    setDeployment(readDeployment());
    setAi(readModels());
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

  function choose(next: Models) {
    setAi(next);
    writeModels(next);
  }

  // Senza un accesso valido apre prima la finestra di Google, poi mostra l'elenco.
  async function browse(search: string) {
    const access = token || await login();
    if (!access) return;
    setPicker({ search });
    try {
      setPicker({ search, docs: await listDocuments(access, search) });
    } catch (e) {
      setPicker({ search, error: (e as Error).message });
    }
  }

  async function send(action: "avvia" | "riprendi" | "ferma" | "avanti") {
    setBusy(true);
    setError("");
    try {
      let request: Record<string, unknown> | undefined;
      if (action === "avvia") {
        const text = plainText(doc);
        let prepared: Edit[] = [];
        if (ai.provider !== "none") {
          // Il modello propone i punti in cui la prima stesura differisce dal testo finale.
          const settings = { provider: ai.provider, key: ai.keys[ai.provider], model: ai.models[ai.provider] };
          const id = `${settings.provider}\n${settings.model}\n${text}`;
          let proposals = proposed.get(id);
          if (!proposals) {
            setPhase(`${ai.provider === "claude" ? "Claude" : "Gemini"} prepara le alterazioni…`);
            proposals = await propose(settings, text, quota(text));
            proposed.set(id, proposals);
          }
          prepared = locate(text, proposals, plan);
        }
        setEdits(ai.provider === "none" ? undefined : prepared);
        setPhase("Invio al servizio…");
        request = { title: doc.title, text, stints: plan, rhythm, edits: prepared, docId: documentId(target) || undefined };
      }
      if (action === "riprendi" && status) {
        // Nuovo piano, con le impostazioni attuali, per la sola parte di testo non ancora scritta.
        const text = plainText(doc);
        if (text.length !== status.length) throw new Error("Il testo è cambiato dopo l’avvio: non si può riprendere. Avvia una nuova scrittura.");
        const rest = splitText(text.slice(status.position));
        const again = doc.plan && rest.some(p => p.text.trim()) ? schedule(doc.plan.settings, rest) : undefined;
        if (again?.error) throw new Error(again.error);
        request = { stints: again ? shift(stints(again.sessions, rest), status.position) :
          [{ start: Date.now(), end: Date.now() + 60_000, from: status.position, to: status.length }] };
      }
      const next = await call(token, deployment, action, request);
      setStatus(next);
      if (action === "avvia") save(doc.id, { rhythm, log: true, target: target.trim() || undefined, started: next.started, docId: next.docId, sheetId: next.sheetId });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      setPhase("");
    }
  }

  const percent = (value: number) => Math.round(value * 100);
  const number = (name: Exclude<keyof Rhythm, "sweep">, scale = 1) => ({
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
      <small>{status.counts.writes} scritture · {status.counts.typos} refusi · {status.counts.fixes ?? 0} correzioni · {status.counts.rethinks} ripensamenti · {status.counts.revisions ?? 0} revisioni di fine sessione</small>
      {status.error && <small className="danger">Ultimo errore: {status.error}</small>}
      {status.stalled && <small className="danger">Il servizio non dà segnali da più di cinque minuti: controlla in Apps Script che il trigger sia attivo, oppure ferma e riprendi.</small>}
    </div>}
    {doc.drip?.docId && <div className="drip-links">
      <a target="_blank" rel="noreferrer" href={`https://docs.google.com/document/d/${encodeURIComponent(doc.drip.docId)}/edit`}><FileText size={16} />Apri il documento <ExternalLink size={14} /></a>
      {doc.drip.sheetId && <a target="_blank" rel="noreferrer" href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(doc.drip.sheetId)}/edit`}><Table size={16} />Apri il registro <ExternalLink size={14} /></a>}
    </div>}

    <label>Documento di destinazione
      <input value={target} placeholder="https://docs.google.com/document/d/… (vuoto: nuovo documento)" onChange={e => { setTarget(e.target.value); setChosen(""); }} />
    </label>
    <div className="drip-links">
      <button className="secondary" disabled={busy || !configured} onClick={() => picker ? setPicker(undefined) : browse("")}><FolderSearch />{picker ? "Chiudi l’elenco" : "Scegli da Google Docs"}</button>
      {doc.drip?.docId && documentId(target) !== doc.drip.docId && <button className="secondary" onClick={() => { setTarget(`https://docs.google.com/document/d/${doc.drip!.docId}/edit`); setChosen("documento dell’ultima scrittura"); }}>Usa il documento dell’ultima scrittura</button>}
      {chosen && <small>Scelto: <strong>{chosen}</strong></small>}
    </div>
    {picker && <div className="picker">
      <input autoFocus value={picker.search} placeholder="Cerca per titolo…" onChange={e => browse(e.target.value)} />
      {picker.error ? <small className="danger">{picker.error}</small> : !picker.docs ? <small>Ricerca in corso…</small> :
        !picker.docs.length ? <small>Nessun documento trovato.</small> : <ul>
          {picker.docs.map(item => <li key={item.id}><button onClick={() => {
            setTarget(`https://docs.google.com/document/d/${item.id}/edit`);
            setChosen(item.name);
            setPicker(undefined);
          }}><FileText size={16} /><span>{item.name}</span><small>{day.format(new Date(item.modifiedTime))}</small></button></li>)}
        </ul>}
    </div>}
    {invalidTarget && <small className="danger">Incolla l’indirizzo o l’ID di un documento Google.</small>}
    <div className="drip-grid">
      <label>Velocità (parole/min)<input min={5} max={65} {...number("speed")} /></label>
      <label>Irregolarità del ritmo<input min={0} max={1.2} step={0.05} {...number("jitter")} /></label>
      <label>Refusi corretti (%)<input min={0} max={30} {...number("typos", 100)} /></label>
      <label>Ripensamenti (%)<input min={0} max={50} {...number("rethinks", 100)} /></label>
      <label>Parole per inserimento<input min={1} max={12} step={1} {...number("words")} /></label>
    </div>
    <details className="alterations">
      <summary>Alterazioni della stesura</summary>
      <small>Il servizio non si limita ad accodare il testo: inserisce refusi, piccole correzioni e cancellazioni e, a fine sessione, torna indietro a rivedere i passi lasciati in bozza.</small>
      <label className="restriction">
        <input type="checkbox" checked={rhythm.sweep} onChange={e => setRhythm({ ...rhythm, sweep: e.target.checked })} />
        Revisione di fine sessione
      </label>
      <label>Modello per le alterazioni
        <select value={ai.provider} onChange={e => choose({ ...ai, provider: e.target.value as Provider })}>
          <option value="none">Nessuno: solo refusi e ripensamenti meccanici</option>
          <option value="claude">Claude (Anthropic)</option>
          <option value="gemini">Gemini (Google)</option>
        </select>
      </label>
      {ai.provider !== "none" && <small>All’avvio il testo viene inviato una sola volta a {ai.provider === "claude" ? "Anthropic" : "Google"} dal tuo browser. Chiave e modello si impostano in <button className="link" onClick={openSettings}>Impostazioni</button>.</small>}
      {edits && <>
        <small>{edits.length} alterazioni generate con una sola chiamata al modello: {edits.filter(e => !e.sweep).length} corrette subito, {edits.filter(e => e.sweep).length} nella revisione di fine sessione. Un nuovo avvio sullo stesso testo le riusa.</small>
        <button className="secondary" onClick={() => { proposed.clear(); setEdits(undefined); }}>Scarta e rigenera al prossimo avvio</button>
        <ul className="edit-list">
          {edits.map(edit => <li key={edit.at}><del>{edit.draft}</del> <ins>{plainText(doc).substr(edit.at, edit.len)}</ins><small>{edit.sweep ? "revisione" : "subito"}</small></li>)}
        </ul>
      </>}
    </details>
    <small>Ritmo richiesto dal piano: {slowest === quickest ? quickest : `${slowest}–${quickest}`} parole al minuto per sessione. Sotto la velocità indicata il servizio alterna raffiche e soste; sopra, accelera.</small>
    {paces[fastest] > plausible && <small className="danger">La sessione di {clock.format(plan[fastest].start)} richiede {Math.round(paces[fastest])} parole al minuto: una stesura così rapida non è credibile. Allunga la durata o le sessioni.</small>}

    {!deploymentId(deployment) && <small className="danger">Il servizio di scrittura non è configurato. <button className="link" onClick={openSettings}>Apri Impostazioni</button></small>}
    {!configured && <small className="danger">Firebase non è configurato: apri Revisio dall’indirizzo pubblicato o segui il README.</small>}
    {!token && status && <small>Collega Google per aggiornare lo stato: la scrittura avviata prosegue comunque.</small>}
    {missingKey && <small className="danger">Manca la chiave API del modello scelto. <button className="link" onClick={openSettings}>Apri Impostazioni</button> oppure scegli «Nessuno».</small>}
    {status?.version !== undefined && status.version < serviceVersion || status && status.state !== "none" && status.version === undefined ? <small className="danger">Il servizio in Apps Script è di una versione precedente: aggiorna Code.gs e pubblica una nuova versione del deployment (README).</small> : null}
    {late && !active && <small className="danger">Il piano inizia nel passato: aggiorna l’inizio nelle impostazioni (pulsante «Ora») prima di avviare.</small>}
    {elsewhere && <small className="danger">Il servizio sta già scrivendo un altro documento: un nuovo avvio lo interrompe.</small>}
    {error && <p role="alert">{error}</p>}
    <div className="drip-actions">
      {!token ? <button className="secondary" disabled={busy || !configured} onClick={login}><GoogleMark />Collega Google</button> :
        <button className="primary" disabled={busy || !ready || late} onClick={() => send("avvia")}>
          <Play />{busy ? phase || "Attendere…" : active ? "Interrompi e riavvia" : "Avvia scrittura"}
        </button>}
      {own && status?.resumable && token && <button className="primary" disabled={busy || !ready || late} onClick={() => send("riprendi")}><RotateCw />Riprendi dal punto raggiunto</button>}
      {active && own && token && <button className="secondary" disabled={busy} onClick={() => send("avanti")} title="Fa scattare subito il prossimo gesto, saltando soste e pause"><FastForward />Prossimo gesto adesso</button>}
      {active && token && <button className="secondary" disabled={busy} onClick={() => send("ferma")}><Square />Ferma</button>}
    </div>
    {own && status?.resumable && <small>«Riprendi» continua nello stesso documento dal punto raggiunto, con un nuovo piano per il testo che resta; «Avvia scrittura» ricomincia da capo.</small>}
    <small>Il testo, com’è ora, viene accodato sul servizio e aggiunto in fondo al documento indicato; senza destinazione ne viene creato uno nuovo su Drive. Le modifiche successive nell’editor non raggiungono la scrittura in corso.</small>
  </section>;
}
