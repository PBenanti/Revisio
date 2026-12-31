"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Check, CircleAlert, CircleCheck, ExternalLink, FastForward, FileText, Play, Presentation, RefreshCw,
  RotateCw, Square, Table,
} from "lucide-react";
import { locate, propose, quota, type Edit, type Proposal, type Provider } from "../lib/alter";
import { plainText, splitText, type Draft } from "../lib/document";
import {
  apply, busiest, call, dailyBudget, deploymentId, documentId, events as readEvents, grace, pace, plausible, profiles,
  serviceVersion, shift, stints, type Event, type Profile, type Rhythm, type Status,
} from "../lib/drip";
import { defaults, localDateTime, schedule, type Settings } from "../lib/planning";
import { readDeployment, readModels, type Models } from "../lib/settings";
import { createDocument, move, root, type Folder } from "../lib/drive";
import { GoogleMark } from "./dialogs";
import Drive from "./drive";
import "./writing.css";

type Drip = NonNullable<Draft["drip"]>;
type WritingProps = {
  doc: Draft; token: string;
  login: () => Promise<string | undefined>;
  go: (section: "testi" | "aula" | "impostazioni") => void;
  save: (id: string, drip: Draft["drip"]) => void;
};

const steps = ["Testo", "Destinazione", "Tempi", "Stesura", "Avvio"];
const durations: [number, string][] = [
  [10, "10 minuti (demo)"], [30, "30 minuti"], [60, "1 ora"], [180, "3 ore"], [1440, "1 giorno"], [4320, "3 giorni"], [10080, "1 settimana"],
];
const days = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
const clock = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });
const second = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dayTime = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });
export const states: Record<string, string> = {
  none: "Da preparare", active: "In corso", done: "Conclusa", stopped: "Ferma", failed: "Interrotta da un errore",
};
// Tipi di gesto: etichetta e classe di colore, uguali nel Monitor e nell'Aula.
export const gestures: Record<string, [string, string]> = {
  scrittura: ["Scrittura", "write"], refuso: ["Refuso", "typo"], cancellazione: ["Cancellazione", "erase"],
  bozza: ["Bozza", "draft"], correzione: ["Correzione", "fix"], ripensamento: ["Ripensamento", "fix"],
  revisione: ["Revisione", "sweep"], sosta: ["Sosta", "idle"], fine: ["Fine", "done"],
};
// Le proposte del modello restano in memoria finché la pagina è aperta: per lo stesso testo e lo
// stesso modello la chiamata (a pagamento) parte una volta sola.
const proposed = new Map<string, Proposal[]>();

const irregular = (value: number) => value < 0.2 ? "regolare" : value < 0.6 ? "irregolare" : "molto irregolare";

export default function Writing({ doc, token, login, go, save }: WritingProps) {
  const saved = doc.drip;
  const [step, setStep] = useState(0);
  const [fresh, setFresh] = useState(false); // «Nuova scrittura»: mostra il percorso anche se ne esiste una
  const [rhythm, setRhythm] = useState<Rhythm>(() => ({ ...profiles.naturale.rhythm, ...saved?.rhythm }));
  const [profile, setProfile] = useState(() => saved?.profile ?? "naturale");
  const [target, setTarget] = useState(() => saved?.target ?? "");
  const [targetName, setTargetName] = useState(() => saved?.targetName ?? "");
  const [times, setTimes] = useState<Settings>(() => saved?.times ?? doc.plan?.settings ?? defaults());
  const [immediate, setImmediate] = useState(() => saved?.immediate ?? true);
  const [provider, setProvider] = useState<Provider>(() => saved?.provider ?? "none");
  const [models, setModels] = useState<Models>();
  const [deployment, setDeployment] = useState("");
  const [status, setStatus] = useState<Status>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [now, setNow] = useState(Date.now);
  const [existing, setExisting] = useState(() => Boolean(saved?.target));
  const [folder, setFolder] = useState<Folder>(() => saved?.folderId ? { id: saved.folderId, name: saved.folderName ?? "Cartella" } : root);
  const [edits, setEdits] = useState<Edit[]>();
  const [excluded, setExcluded] = useState<number[]>([]);
  const [details, setDetails] = useState(false);
  const [feed, setFeed] = useState<{ at: number; kind: string; text: string }[]>([]);
  const log = useRef({ cursor: 0, text: "", started: 0 });

  const text = plainText(doc);
  const words = text.match(/\S+/g)?.length ?? 0;
  const service = deploymentId(deployment);
  const active = status?.state === "active";
  const own = Boolean(status && status.state !== "none" && status.started === saved?.started);
  const monitoring = own && !fresh;

  useEffect(() => {
    setDeployment(readDeployment());
    const stored = readModels();
    setModels(stored);
    if (!saved?.provider) setProvider(stored.provider);
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stato del servizio: all'apertura e, a scrittura attiva, ogni dieci secondi.
  useEffect(() => {
    if (!token || !service) return;
    let live = true;
    const refresh = () => call(token, deployment, "stato")
      .then(next => { if (live) { setStatus(next); setError(""); } })
      .catch(e => { if (live) setError((e as Error).message); });
    refresh();
    const interval = active ? window.setInterval(refresh, 10_000) : undefined;
    return () => { live = false; window.clearInterval(interval); };
  }, [token, deployment, service, active]);

  // Ricorda l'ultimo stato noto della scrittura di questo testo (serve all'elenco).
  const known = own ? status?.state : undefined;
  useEffect(() => {
    if (known && saved && saved.state !== known) save(doc.id, { ...saved, state: known });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known]);

  // Monitor: legge i nuovi eventi e ricostruisce che cosa è stato scritto e cancellato.
  const total = own ? status?.events ?? 0 : 0;
  const started = status?.started ?? 0;
  useEffect(() => {
    if (!token || !service || !own) return;
    let live = true;
    if (log.current.started !== started) { log.current = { cursor: 0, text: "", started }; setFeed([]); }
    (async () => {
      try {
        while (live && log.current.cursor < total) {
          const page = await readEvents(token, deployment, log.current.cursor);
          if (!live || !page.events.length) break;
          const lines = page.events.map((event: Event) => {
            const removed = log.current.text.slice(event[2], event[2] + event[3]);
            log.current.text = apply(log.current.text, event);
            return { at: event[0], kind: event[1], text: event[4] || removed };
          });
          log.current.cursor = page.next;
          setFeed(previous => [...lines.reverse(), ...previous].slice(0, 60));
        }
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => { live = false; };
  }, [token, deployment, service, own, total, started]);

  const result = schedule(immediate ? { ...times, start: localDateTime(new Date(now)) } : times, doc.paragraphs, 5);
  const plan = result.error ? [] : stints(result.sessions, doc.paragraphs);
  const paces = plan.map(pace);
  const late = !immediate && plan.length > 0 && plan[0].start < now - grace;
  const linear = profile === "lineare";
  const model = linear ? "none" : provider;
  const missingKey = model !== "none" && !models?.keys[model].trim();
  const outdated = status && (status.version ?? 0) < serviceVersion;
  const invalidTarget = Boolean(target.trim()) && !documentId(target);
  const kept = edits?.filter(edit => !excluded.includes(edit.at));

  function remember(change: Partial<Drip>) {
    save(doc.id, { rhythm, log: true, profile, target: target.trim() || undefined, targetName, folderId: folder.id === root.id ? undefined : folder.id, folderName: folder.name, times, immediate, provider,
      started: saved?.started, docId: saved?.docId, sheetId: saved?.sheetId, state: saved?.state, ...change });
  }

  function pick(name: Profile) {
    setProfile(name);
    setRhythm({ ...profiles[name].rhythm });
  }

  function tune(change: Partial<Rhythm>) {
    setRhythm({ ...rhythm, ...change });
    setProfile("personalizzato");
  }

  // Il modello propone i punti in cui la prima stesura differisce dal testo finale: una sola chiamata.
  async function prepare(force = false) {
    if (model === "none" || !models) return [];
    const settings = { provider: model, key: models.keys[model], model: models.models[model] };
    const id = `${settings.provider}\n${settings.model}\n${text}`;
    if (force) proposed.delete(id);
    let proposals = proposed.get(id);
    if (!proposals) {
      setBusy(`${model === "claude" ? "Claude" : "Gemini"} prepara le alterazioni…`);
      proposals = await propose(settings, text, quota(text));
      proposed.set(id, proposals);
    }
    const located = locate(text, proposals, plan);
    setEdits(located);
    return located;
  }

  async function act(action: "avvia" | "riprendi" | "ferma" | "avanti" | "anteprima") {
    setBusy(action === "avvia" ? "Avvio…" : "Attendere…");
    setError("");
    try {
      if (action === "anteprima") { await prepare(true); setExcluded([]); return; }
      let request: Record<string, unknown> | undefined;
      if (action === "avvia") {
        const prepared = (await prepare()).filter(edit => !excluded.includes(edit.at));
        setBusy("Invio al servizio…");
        request = { title: doc.title, text, stints: plan, rhythm: linear ? { ...rhythm, typos: 0, rethinks: 0, sweep: false } : rhythm,
          edits: prepared, docId: documentId(target) || undefined };
        // Documento nuovo in una cartella: lo crea Revisio lì, vuoto, e il servizio lo riceve come esistente.
        if (!request.docId && folder.id !== root.id) request.docId = (await createDocument(token, folder.id, doc.title)).id;
      }
      if (action === "riprendi" && status) {
        // Nuovo piano, con i tempi attuali, per la sola parte di testo non ancora scritta.
        if (text.length !== status.length) throw new Error("Il testo è cambiato dopo l’avvio: non si può riprendere. Avvia una nuova scrittura.");
        const rest = splitText(text.slice(status.position));
        const again = rest.some(p => p.text.trim()) ? schedule({ ...times, start: localDateTime(new Date()) }, rest, 5) : undefined;
        if (again?.error) throw new Error(again.error);
        request = { stints: again ? shift(stints(again.sessions, rest), status.position) :
          [{ start: Date.now(), end: Date.now() + 60_000, from: status.position, to: status.length }] };
      }
      const next = await call(token, deployment, action, request);
      setStatus(next);
      if (action === "avvia") {
        // Il registro nasce nella radice di Drive: va accanto al documento, se la cartella è stata scelta.
        if (folder.id !== root.id && next.sheetId) await move(token, next.sheetId, folder.id).catch(() => undefined);
        remember({ started: next.started, docId: next.docId, sheetId: next.sheetId, state: next.state });
        setFresh(false);
        setStep(0);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  const summary = <aside className="card rail" aria-label="Riepilogo">
    <h2>Riepilogo</h2>
    <dl>
      <dt>Testo</dt><dd>{words} parole, {doc.paragraphs.filter(p => p.text.trim()).length} paragrafi</dd>
      <dt>Documento</dt><dd>{documentId(target) ? targetName || "Documento esistente" : folder.id === root.id ? "Nuovo documento" : `Nuovo, in «${folder.name}»`}</dd>
      <dt>Inizio</dt><dd>{immediate ? "Subito" : plan.length ? dayTime.format(plan[0].start) : "—"}</dd>
      <dt>Durata</dt><dd>{durations.find(([value]) => value === times.duration)?.[1] ?? `${times.duration} minuti`}{plan.length ? `, ${plan.length} ${plan.length === 1 ? "sessione" : "sessioni"}` : ""}</dd>
      <dt>Profilo</dt><dd>{profiles[profile as Profile]?.label ?? "Personalizzato"}{model !== "none" ? `, con ${model === "claude" ? "Claude" : "Gemini"}` : ""}</dd>
    </dl>
    {plan.length > 0 && <Timeline plan={plan} />}
  </aside>;

  // ---------- Monitor ----------
  if (monitoring && status) {
    const percent = Math.round(status.position / Math.max(1, status.length) * 100);
    return <div className="monitor">
      <section className="card panel">
        <div className="panel-row">
          <div>
            <strong className={`state ${status.state}`}>{states[status.state]}{status.state === "active" && status.waitingUntil > now ? ` · in pausa fino alle ${clock.format(status.waitingUntil)}` : ""}</strong>
            <small>Sessione {status.stint} di {status.stints} · {status.position.toLocaleString("it")} di {status.length.toLocaleString("it")} caratteri</small>
          </div>
          <strong className="percent">{percent}%</strong>
        </div>
        <progress value={status.position} max={status.length} aria-label="Testo scritto" />
        {status.stalled && <p className="notice warn">Il servizio non dà segnali da più di cinque minuti: controlla in Apps Script che il trigger sia attivo, oppure ferma e riprendi.</p>}
        {status.error && <p className="notice warn">Ultimo errore del servizio: {status.error}</p>}
        {outdated && <p className="notice warn">Il servizio in Apps Script è di una versione precedente: aggiorna Code.gs e pubblica una nuova versione del deployment.</p>}
        {!token && <p className="notice warn"><span>Il permesso verso Google è scaduto: lo stato qui non si aggiorna, ma la scrittura prosegue. Si rinnova al prossimo clic.</span><button className="primary" onClick={login}><RefreshCw />Rinnova</button></p>}
        {error && <p role="alert">{error}</p>}
        <div className="wz-actions">
          {active && <button className="secondary" disabled={!!busy || !token} onClick={() => act("avanti")} title="Fa scattare subito il prossimo gesto, saltando soste e pause"><FastForward />Prossimo gesto adesso</button>}
          {active && <button className="secondary danger-outline" disabled={!!busy || !token} onClick={() => act("ferma")}><Square />Ferma</button>}
          {status.resumable && <button className="primary" disabled={!!busy || !token} onClick={() => act("riprendi")}><RotateCw />Riprendi dal punto raggiunto</button>}
          <button className="secondary" onClick={() => go("aula")}><Presentation />Mostra in aula</button>
          {saved?.docId && <a className="secondary" target="_blank" rel="noreferrer" href={`https://docs.google.com/document/d/${encodeURIComponent(saved.docId)}/edit`}><FileText />Apri il documento <ExternalLink size={14} /></a>}
          {saved?.sheetId && <a className="secondary" target="_blank" rel="noreferrer" href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(saved.sheetId)}/edit`}><Table />Apri il registro <ExternalLink size={14} /></a>}
          {!active && <button className="secondary" onClick={() => { setFresh(true); setStep(0); }}><Play />Nuova scrittura</button>}
        </div>
        {active && <small>Puoi chiudere Revisio: la scrittura prosegue dai server di Google. Riaprendo l’app ritrovi qui lo stato.</small>}
        {status.resumable && <small>«Ferma» sospende: la ripresa continua nello stesso documento, con i tempi impostati, per il testo che resta.</small>}
      </section>
      <div className="monitor-grid">
        <section className="card panel">
          <h2>Che cosa accade nel documento</h2>
          {!feed.length ? <p>{active ? "Il primo gesto arriva entro un minuto dall’avvio." : "Nessun gesto registrato."}</p> :
            <ol className="feed">
              {feed.map((line, i) => <li key={`${line.at}-${i}`}>
                <time>{second.format(line.at)}</time>
                <span className={`pill ${gestures[line.kind]?.[1] ?? "idle"}`}>{gestures[line.kind]?.[0] ?? line.kind}</span>
                <span className={line.kind === "cancellazione" || line.kind === "ripensamento" ? "gone" : ""}>{line.text ? `«${line.text.replace(/\n/g, "↵")}»` : line.kind === "sosta" ? "pausa nella scrittura" : ""}</span>
              </li>)}
            </ol>}
        </section>
        <section className="card panel counters" aria-label="Conteggi">
          <div><strong>{status.counts.writes}</strong><small>inserimenti</small></div>
          <div><strong>{status.counts.typos}</strong><small>refusi</small></div>
          <div><strong>{status.counts.fixes ?? 0}</strong><small>correzioni</small></div>
          <div><strong>{status.counts.rethinks}</strong><small>ripensamenti</small></div>
          <div><strong>{status.counts.revisions ?? 0}</strong><small>revisioni di fine sessione</small></div>
        </section>
      </div>
    </div>;
  }

  // ---------- Percorso guidato ----------
  const checks: [boolean, string, (() => void)?, string?][] = [
    [words > 0, words > 0 ? "Il testo è pronto" : "Il testo è vuoto"],
    [Boolean(token), token ? "Google collegato" : "Google non collegato", () => { void login(); }, "Collega"],
    [Boolean(service), service ? "Servizio di scrittura configurato" : "Servizio di scrittura non configurato", () => go("impostazioni"), "Impostazioni"],
    [!outdated, outdated ? "Il servizio è di una versione precedente: aggiorna Code.gs" : "Servizio aggiornato"],
    [!result.error && !late, result.error ?? (late ? "L’inizio programmato è già passato" : "I tempi sono validi"), () => setStep(2), "Tempi"],
    [!invalidTarget, invalidTarget ? "Il documento di destinazione non è valido" : "Destinazione valida", () => setStep(1), "Destinazione"],
    [!missingKey, missingKey ? `Manca la chiave API di ${model === "claude" ? "Claude" : "Gemini"}` : model === "none" ? "Nessun modello: solo gesti meccanici" : "Chiave del modello presente", () => go("impostazioni"), "Impostazioni"],
  ];
  const ready = checks.every(([ok]) => ok);

  return <div className="wizard">
    <ol className="steps" aria-label="Passi">
      {steps.map((label, i) => <li key={label}>
        <button aria-current={step === i ? "step" : undefined} className={i < step ? "past" : ""} onClick={() => { remember({}); setStep(i); }}>
          <span>{i < step ? <Check size={14} /> : i + 1}</span>{label}
        </button>
      </li>)}
    </ol>
    {own && fresh && <p className="notice"><span>Per questo testo esiste già una scrittura ({states[status?.state ?? "none"].toLowerCase()}).</span><button className="secondary" onClick={() => setFresh(false)}>Torna al Monitor</button></p>}
    {active && !own && <p className="notice warn">Il servizio sta scrivendo un altro testo: un nuovo avvio lo interrompe.</p>}

    <div className="wz-body">
      <div className="wz-main">
        {step === 0 && <section className="card panel">
          <h2>Il testo da far scrivere</h2>
          <p>Revisio farà comparire nel documento questo testo, già finito, a piccoli frammenti.</p>
          <div className="quote"><strong>{doc.title}</strong><span>{doc.paragraphs.find(p => p.text.trim())?.text ?? "Testo vuoto"}</span>
            <small>{words} parole · {text.length.toLocaleString("it")} caratteri</small></div>
          <div className="wz-actions">
            <button className="secondary" onClick={() => go("testi")}>Modifica o cambia testo</button>
          </div>
          <small>Il testo viene inviato al servizio al momento dell’avvio: le modifiche successive non raggiungono la scrittura in corso.</small>
        </section>}

        {step === 1 && <section className="card panel">
          <h2>Dove scrivere</h2>
          <div className="options">
            <button aria-pressed={!existing} onClick={() => { setExisting(false); setTarget(""); setTargetName(""); }}>
              <strong>Un documento nuovo</strong><span>Creato con il titolo del testo in «{folder.name}».</span>
            </button>
            <button aria-pressed={existing} onClick={() => setExisting(true)}>
              <strong>Un documento esistente</strong><span>{documentId(target) ? targetName || "Documento scelto" : "Scelto tra i tuoi documenti Google."}</span>
            </button>
          </div>
          <small>{existing ? "Apri le cartelle e scegli il documento in cui scrivere." : "Apri la cartella in cui creare il documento: vale quella mostrata nel percorso."} Dai tre puntini si rinomina, si sposta o si cestina.</small>
          <Drive token={token} login={login} choose={existing} picked={documentId(target)} folder={folder} onFolder={setFolder}
            onPick={item => { setTarget(`https://docs.google.com/document/d/${item.id}/edit`); setTargetName(item.name); }}
            onChange={(item, gone) => {
              if (item.id === folder.id) setFolder(gone ? root : { id: item.id, name: item.name });
              if (item.id !== documentId(target)) return;
              if (gone) { setTarget(""); setTargetName(""); } else setTargetName(item.name);
            }} />
          {saved?.docId && documentId(target) !== saved.docId && <div><button className="link" onClick={() => { setExisting(true); setTarget(`https://docs.google.com/document/d/${saved.docId}/edit`); setTargetName("Documento dell’ultima scrittura"); }}>Usa il documento dell’ultima scrittura</button></div>}
          {existing && <label>Oppure incolla l’indirizzo del documento
            <input value={target} placeholder="https://docs.google.com/document/d/…" onChange={e => { setTarget(e.target.value); setTargetName(""); }} />
          </label>}
          {existing && invalidTarget && <small className="danger">Incolla l’indirizzo o l’ID di un documento Google.</small>}
          <small>In un documento che contiene già del testo la scrittura comincia in fondo, da un nuovo capoverso. Non modificarlo a mano durante la scrittura.</small>
        </section>}

        {step === 2 && <section className="card panel">
          <h2>Quando e per quanto</h2>
          <div className="options">
            <button aria-pressed={immediate} onClick={() => setImmediate(true)}><strong>Avvia subito</strong><span>La prima scrittura arriva entro un minuto dall’avvio.</span></button>
            <button aria-pressed={!immediate} onClick={() => { setImmediate(false); setTimes({ ...times, start: defaults().start }); }}><strong>Programma l’inizio</strong><span>Scegli giorno e ora.</span></button>
          </div>
          {!immediate && <label>Inizio · ora locale<input type="datetime-local" value={times.start} onChange={e => setTimes({ ...times, start: e.target.value })} /></label>}
          <div className="panel-grid">
            <label>Durata complessiva
              <select value={durations.some(([value]) => value === times.duration) ? times.duration : "custom"} onChange={e => {
                if (e.target.value !== "custom") setTimes({ ...times, duration: Number(e.target.value), work: Math.min(times.work, Number(e.target.value)) });
                else setTimes({ ...times, duration: 45 });
              }}>
                {durations.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                <option value="custom">Personalizzata</option>
              </select>
            </label>
            {!durations.some(([value]) => value === times.duration) && <label>Durata in minuti<input type="number" min={5} max={10080} value={times.duration || ""} onChange={e => setTimes({ ...times, duration: Number(e.target.value) })} /></label>}
            <label>Sessione di scrittura (minuti)<input type="number" min={5} max={120} value={times.work || ""} onChange={e => setTimes({ ...times, work: Number(e.target.value) })} /></label>
            <label>Pausa tra le sessioni (minuti)<input type="number" min={0} max={60} value={times.pause} onChange={e => setTimes({ ...times, pause: Number(e.target.value) })} /></label>
          </div>
          <fieldset><legend>Giorni in cui scrivere</legend>
            <div className="weekdays">
              {[1, 2, 3, 4, 5, 6, 0].map(day => {
                const checked = times.days.includes(day);
                return <button type="button" key={day} aria-label={days[day]} aria-pressed={checked}
                  onClick={() => setTimes({ ...times, days: checked ? times.days.filter(d => d !== day) : [...times.days, day] })}>{days[day].slice(0, 2)}</button>;
              })}
            </div>
          </fieldset>
          <label className="tick"><input type="checkbox" checked={times.restricted} onChange={e => setTimes({ ...times, restricted: e.target.checked })} />Scrivi solo in una fascia oraria</label>
          {times.restricted && <div className="panel-grid">
            <label>Dalle<input type="time" value={times.from} onChange={e => setTimes({ ...times, from: e.target.value })} /></label>
            <label>Alle<input type="time" value={times.to} onChange={e => setTimes({ ...times, to: e.target.value })} /></label>
          </div>}
          {result.error ? <small className="danger">{result.error}</small> : <>
            <Timeline plan={plan} labels />
            <small>{plan.length} {plan.length === 1 ? "sessione" : "sessioni"}, dalle {dayTime.format(plan[0].start)} alle {dayTime.format(plan[plan.length - 1].end)}. Ritmo richiesto: {Math.round(Math.min(...paces))}{Math.round(Math.max(...paces)) !== Math.round(Math.min(...paces)) ? `–${Math.round(Math.max(...paces))}` : ""} parole al minuto.</small>
            {busiest(plan) > dailyBudget.personal && <small className={busiest(plan) > dailyBudget.workspace ? "danger" : ""}>
              Nel giorno più carico il piano prevede {Math.floor(busiest(plan) / 60)} ore e {busiest(plan) % 60} minuti di scrittura. Apps Script concede al servizio circa 90 minuti al giorno con un account Google personale e 6 ore con un account Workspace: oltre, la scrittura si ferma fino al giorno dopo. Distribuisci le sessioni su più giorni.</small>}
            {Math.max(...paces) > plausible && <small className="danger">Una sessione richiede {Math.round(Math.max(...paces))} parole al minuto: una stesura così rapida non è credibile. Allunga la durata o le sessioni.</small>}
          </>}
        </section>}

        {step === 3 && <>
          <section className="card panel">
            <h2>Come deve sembrare la stesura</h2>
            <div className="options four">
              {(Object.keys(profiles) as Profile[]).map(name => <button key={name} aria-pressed={profile === name} onClick={() => pick(name)}>
                <strong>{profiles[name].label}</strong><span>{profiles[name].note}</span>
              </button>)}
            </div>
            {profile === "personalizzato" && <small>Profilo personalizzato: hai modificato i dettagli.</small>}
            <button className="link" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? "Nascondi i dettagli" : "Regola i dettagli"}</button>
            {details && <div className="sliders">
              <label><span>Velocità<em>{rhythm.speed} parole al minuto</em></span><input type="range" min={5} max={65} value={rhythm.speed} onChange={e => tune({ speed: Number(e.target.value) })} /></label>
              <label><span>Regolarità<em>{irregular(rhythm.jitter)}</em></span><input type="range" min={0} max={1.2} step={0.05} value={rhythm.jitter} onChange={e => tune({ jitter: Number(e.target.value) })} /></label>
              <label><span>Refusi<em>{Math.round(rhythm.typos * 100)} ogni 100 inserimenti</em></span><input type="range" min={0} max={0.3} step={0.01} value={rhythm.typos} onChange={e => tune({ typos: Number(e.target.value) })} /></label>
              <label><span>Ripensamenti<em>{Math.round(rhythm.rethinks * 100)} ogni 100 frasi</em></span><input type="range" min={0} max={0.5} step={0.01} value={rhythm.rethinks} onChange={e => tune({ rethinks: Number(e.target.value) })} /></label>
              <label><span>Inserimenti<em>{rhythm.words === 1 ? "parole singole" : `blocchi fino a ${rhythm.words} parole`}</em></span><input type="range" min={1} max={12} value={rhythm.words} onChange={e => tune({ words: Number(e.target.value) })} /></label>
              <label className="tick"><input type="checkbox" checked={Boolean(rhythm.steady)} onChange={e => tune({ steady: e.target.checked })} />Ritmo uniforme, senza raffiche e soste</label>
              <label className="tick"><input type="checkbox" checked={rhythm.sweep} onChange={e => tune({ sweep: e.target.checked })} />Revisione a fine sessione: torna sui passi lasciati in bozza</label>
            </div>}
          </section>
          <section className="card panel">
            <h2>Prima stesura proposta da un modello</h2>
            {linear ? <p>Il profilo Lineare non usa alterazioni: il testo viene solo aggiunto in coda.</p> : <>
              <p>Il modello legge il testo una sola volta e indica i punti in cui una prima stesura sarebbe stata diversa. Il servizio scrive la bozza e poi la corregge, subito o a fine sessione.</p>
              <div className="choices" role="radiogroup" aria-label="Modello">
                {(["none", "claude", "gemini"] as const).map(value => <button key={value} role="radio" aria-checked={provider === value} onClick={() => { setProvider(value); setEdits(undefined); }}>
                  {value === "none" ? "Nessuno" : value === "claude" ? "Claude" : "Gemini"}</button>)}
              </div>
              {missingKey && <small className="danger">Manca la chiave API. <button className="link" onClick={() => go("impostazioni")}>Apri Impostazioni</button></small>}
              {model !== "none" && !missingKey && <>
                <small>Il testo viene inviato a {model === "claude" ? "Anthropic" : "Google"} dal tuo browser, a consumo sulla tua chiave.</small>
                <div className="wz-actions">
                  <button className="secondary" disabled={!!busy || result.error !== undefined} onClick={() => act("anteprima")}>{busy || (edits ? "Rigenera le alterazioni" : "Genera l’anteprima delle alterazioni")}</button>
                </div>
                {edits && <>
                  <small>{kept?.length} di {edits.length} alterazioni attive: {kept?.filter(e => !e.sweep).length} corrette subito, {kept?.filter(e => e.sweep).length} a fine sessione. Togli la spunta a quelle che non vuoi.</small>
                  <ul className="edit-list">
                    {edits.map(edit => <li key={edit.at}><label className="tick"><input type="checkbox" checked={!excluded.includes(edit.at)}
                      onChange={e => setExcluded(e.target.checked ? excluded.filter(at => at !== edit.at) : [...excluded, edit.at])} />
                      <span><del>{edit.draft}</del> <ins>{text.substr(edit.at, edit.len)}</ins></span></label><small>{edit.sweep ? "a fine sessione" : "subito"}</small></li>)}
                  </ul>
                </>}
              </>}
            </>}
          </section>
        </>}

        {step === 4 && <section className="card panel">
          <h2>Prima di avviare</h2>
          <ul className="checks">
            {checks.map(([ok, label, fix, action]) => <li key={label} className={ok ? "ok" : "ko"}>
              {ok ? <CircleCheck size={18} /> : <CircleAlert size={18} />}<span>{label}</span>
              {!ok && fix && <button className="link" onClick={fix}>{action}</button>}
            </li>)}
          </ul>
          {error && <p role="alert">{error}</p>}
          <div className="wz-actions">
            {!token ? <button className="secondary" onClick={login}><GoogleMark />Collega Google</button> :
              <button className="primary big" disabled={!ready || !!busy} onClick={() => act("avvia")}><Play />{busy || (immediate ? "Avvia adesso" : "Programma la scrittura")}</button>}
          </div>
          <small>Con l’avvio il testo viene accodato sul servizio di scrittura{model !== "none" ? ` e inviato una volta a ${model === "claude" ? "Anthropic" : "Google"} per le alterazioni` : ""}. Poi puoi chiudere Revisio.</small>
        </section>}

        <div className="wz-nav">
          <button className="secondary" disabled={step === 0} onClick={() => { remember({}); setStep(step - 1); }}><ArrowLeft />Indietro</button>
          {step < 4 && <button className="primary" onClick={() => { remember({}); setStep(step + 1); }}>Continua: {steps[step + 1]}<ArrowRight /></button>}
        </div>
      </div>
      <details className="rail-wrap" open>
        <summary>Riepilogo</summary>
        {summary}
      </details>
    </div>
  </div>;
}

function Timeline({ plan, labels }: { plan: { start: number; end: number }[]; labels?: boolean }) {
  const from = plan[0].start;
  const span = Math.max(1, plan[plan.length - 1].end - from);
  // Su durate lunghe le sessioni sarebbero fili invisibili: hanno una larghezza minima.
  return <div className="timeline">
    <div className="track" role="img" aria-label={`${plan.length} sessioni di scrittura`}>
      {plan.map(session => <i key={session.start} style={{ left: `${(session.start - from) / span * 100}%`, width: `max(4px, ${(session.end - session.start) / span * 100}%)` }} />)}
    </div>
    {labels && <div className="track-labels"><span>{dayTime.format(from)}</span><span>{dayTime.format(plan[plan.length - 1].end)}</span></div>}
  </div>;
}
