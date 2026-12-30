"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FastForward, Maximize, Minimize, Moon, Pause, Play, RefreshCw, RotateCcw, Sun, X } from "lucide-react";
import { call, deploymentId, events as readEvents, type Event, type Status } from "../lib/drip";
import { playback, Reel, tally, type Mark } from "../lib/replay";
import { readDeployment } from "../lib/settings";
import { gestures } from "./writing";
import "./aula.css";

type AulaProps = {
  token: string; texts: { title: string; started?: number }[];
  login: () => Promise<string | undefined>;
  go: (section: "scrittura" | "impostazioni") => void;
};

const second = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const minute = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });
const speeds = [1, 5, 20];
const legend: [Mark, string][] = [
  ["typofix", "Refuso corretto"], ["fixed", "Correzione immediata"], ["draft", "Bozza in attesa di revisione"],
  ["revised", "Rivisto a fine sessione"], ["ghost", "Appena cancellato"],
];

function span(milliseconds: number) {
  const minutes = Math.max(0, Math.round(milliseconds / 60_000));
  return minutes < 1 ? "meno di un minuto" : minutes < 60 ? `${minutes} ${minutes === 1 ? "minuto" : "minuti"}` :
    `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

// Vista da proiettare: occupa tutta la finestra e non mostra account, chiavi né dati tecnici.
export default function Aula({ token, texts, login, go }: AulaProps) {
  const [deployment, setDeployment] = useState<string>();
  const [status, setStatus] = useState<Status>();
  const [log, setLog] = useState<Event[]>([]);
  const [error, setError] = useState("");
  const [live, setLive] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const [at, setAt] = useState(0); // tempo di riproduzione, in millisecondi
  const [now, setNow] = useState(Date.now);
  const [dark, setDark] = useState(true);
  const [size, setSize] = useState(24);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const loaded = useRef({ cursor: 0, started: 0 });
  const caret = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const service = deployment ? deploymentId(deployment) : "";
  const title = texts.find(item => item.started && item.started === status?.started)?.title ?? "Scrittura programmata";
  const active = status?.state === "active";

  useEffect(() => {
    setDeployment(readDeployment());
    root.current?.focus(); // la barra spaziatrice deve arrivare all'Aula, non al menu rimasto sotto
    try {
      setDark(localStorage.getItem("revisio-aula-theme") !== "light");
      setSize(Number(localStorage.getItem("revisio-aula-size")) || 24);
    } catch {}
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const screen = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", screen);
    return () => { window.clearInterval(clock); document.removeEventListener("fullscreenchange", screen); };
  }, []);

  // Stato della scrittura: ogni cinque secondi finché è attiva.
  useEffect(() => {
    if (!token || !deployment || !service) return;
    let on = true;
    const refresh = () => call(token, deployment, "stato")
      .then(next => { if (on) { setStatus(next); setError(""); } })
      .catch(e => { if (on) setError((e as Error).message); });
    refresh();
    const interval = active ? window.setInterval(refresh, 5000) : undefined;
    return () => { on = false; window.clearInterval(interval); };
  }, [token, deployment, service, active]);

  // Registro degli eventi: tutto dall'inizio, poi solo i nuovi.
  const total = status?.events ?? 0;
  const started = status?.started ?? 0;
  useEffect(() => {
    if (!token || !deployment || !service || !started) return;
    let on = true;
    if (loaded.current.started !== started) { loaded.current = { cursor: 0, started }; setLog([]); }
    (async () => {
      try {
        while (on && loaded.current.cursor < total) {
          const page = await readEvents(token, deployment, loaded.current.cursor);
          if (!on || !page.events.length) break;
          loaded.current.cursor = page.next;
          setLog(previous => [...previous, ...page.events]);
        }
      } catch (e) {
        if (on) setError((e as Error).message);
      }
    })();
    return () => { on = false; };
  }, [token, deployment, service, total, started]);

  const times = useMemo(() => playback(log), [log]);
  const reel = useMemo(() => new Reel(log), [log]);
  const length = times.length ? times[times.length - 1] : 0;

  // Riproduzione: l'orologio avanza alla velocità scelta e si ferma alla fine.
  useEffect(() => {
    if (live || !playing) return;
    const tick = window.setInterval(() => setAt(value => {
      if (value >= length) { setPlaying(false); return length; }
      return Math.min(length, value + 100 * speed);
    }), 100);
    return () => window.clearInterval(tick);
  }, [live, playing, speed, length]);

  let shown = log.length;
  if (!live) { shown = 0; while (shown < log.length && times[shown] <= at) ++shown; }
  const instant = live ? now : shown ? log[shown - 1][0] + (at - times[shown - 1]) : 0;
  const { runs, text } = reel.seek(shown, instant);
  const counts = tally(log, shown);
  const recent = log.slice(Math.max(0, shown - 7), shown).reverse();
  const first = log[0]?.[0] ?? started;
  const words = text.match(/\S+/g)?.length ?? 0;

  useEffect(() => {
    caret.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);

  async function forward() {
    if (!token || !deployment || busy) return;
    setBusy(true);
    try { setStatus(await call(token, deployment, "avanti")); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  // Barra spaziatrice: dal vivo fa scattare il prossimo gesto, in riproduzione avvia o ferma.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.code !== "Space" || (event.target as HTMLElement).closest("button, input, select, textarea, a")) return;
      event.preventDefault();
      if (live) { if (active) void forward(); } else setPlaying(value => !value);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  function theme() {
    setDark(!dark);
    try { localStorage.setItem("revisio-aula-theme", dark ? "light" : "dark"); } catch {}
  }

  function resize(change: number) {
    const next = Math.min(44, Math.max(16, size + change));
    setSize(next);
    try { localStorage.setItem("revisio-aula-size", String(next)); } catch {}
  }

  function replay() {
    setLive(false);
    setAt(0);
    setPlaying(true);
  }

  const empty = !token ? <>
    <p>Per mostrare la scrittura in aula Revisio deve poter leggere lo stato dal servizio.</p>
    <button className="aula-button strong" onClick={login}><RefreshCw size={18} />Collega Google</button>
  </> : deployment !== undefined && !service ? <>
    <p>Il servizio di scrittura non è configurato.</p>
    <button className="aula-button strong" onClick={() => go("impostazioni")}>Apri Impostazioni</button>
  </> : status && status.state === "none" ? <>
    <p>Non c’è nessuna scrittura da mostrare. Avviane una da Scrittura programmata.</p>
    <button className="aula-button strong" onClick={() => go("scrittura")}>Vai a Scrittura programmata</button>
  </> : !status ? <p>{error || "Collegamento al servizio…"}</p> : null;

  return <div ref={root} tabIndex={-1} className={`aula ${dark ? "" : "light"}`}>
    <header>
      <div className="aula-title">
        <h1>Aula</h1>
        {status && status.state !== "none" && <span>{title} · sessione {status.stint} di {status.stints} · {minute.format(live ? now : instant || now)}</span>}
      </div>
      <div className="aula-tools">
        <button className="aula-button" aria-pressed={live} onClick={() => { setLive(true); setPlaying(false); }}>Dal vivo</button>
        <button className="aula-button" aria-pressed={!live} disabled={!log.length} onClick={replay}><RotateCcw size={17} />Rivedi dall’inizio</button>
        <span className="aula-sep" />
        <button className="aula-button icon-only" title="Testo più piccolo" onClick={() => resize(-2)}>A−</button>
        <button className="aula-button icon-only" title="Testo più grande" onClick={() => resize(2)}>A+</button>
        <button className="aula-button icon-only" title={dark ? "Tema chiaro, per aule luminose" : "Tema scuro"} onClick={theme}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
        <button className="aula-button icon-only" title={full ? "Esci dallo schermo intero" : "Schermo intero"} onClick={() => full ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})}>{full ? <Minimize size={18} /> : <Maximize size={18} />}</button>
        <button className="aula-button" onClick={() => { if (full) void document.exitFullscreen(); go("scrittura"); }}><X size={17} />Esci dall’aula</button>
      </div>
    </header>

    {empty ? <div className="aula-empty">{empty}</div> : <div className="aula-body">
      <section className="aula-doc" aria-label="Documento">
        <div className="aula-caption">
          <span>{live ? "Il documento su Google Docs, adesso" : `Il documento alle ${instant ? second.format(instant) : "—"}`}</span>
          <span>{words} parole</span>
        </div>
        <div className="aula-page" style={{ fontSize: size }}>
          {!runs.length || (runs.length === 1 && !runs[0].text) ? <p className="aula-wait">{active ? "Il primo gesto arriva entro un minuto dall’avvio." : "Nessun gesto registrato."}</p> :
            runs.map((run, i) => <span key={i} className={`m-${run.mark}`}>{run.text}{run.caret && <span ref={caret} className="aula-caret" />}</span>)}
        </div>
        <ul className="aula-legend">
          {legend.map(([mark, label]) => <li key={mark}><span className={`m-${mark}`}>Aa</span>{label}</li>)}
        </ul>
        {live ? <div className="aula-bar">
          {active ? <button className="aula-button strong" disabled={busy} onClick={forward} title="Barra spaziatrice"><FastForward size={18} />Prossimo gesto adesso</button> :
            <span>{status?.state === "done" ? "Scrittura conclusa." : status?.state === "stopped" ? "Scrittura ferma." : "Scrittura interrotta."} Usa «Rivedi dall’inizio» per ripercorrerla.</span>}
          {active && status && status.waitingUntil > now && <span>In pausa fino alle {minute.format(status.waitingUntil)}</span>}
        </div> : <div className="aula-bar">
          <button className="aula-button strong icon-only" aria-label={playing ? "Pausa" : "Riproduci"} title="Barra spaziatrice" onClick={() => { if (at >= length) setAt(0); setPlaying(!playing); }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
          <input type="range" aria-label="Posizione nella riproduzione" min={0} max={Math.max(1, length)} step={100} value={at} onChange={e => { setAt(Number(e.target.value)); setPlaying(false); }} />
          <span className="aula-count">{shown} di {log.length} gesti</span>
          <div role="radiogroup" aria-label="Velocità" className="aula-speeds">
            {speeds.map(value => <button key={value} role="radio" aria-checked={speed === value} className="aula-button" onClick={() => setSpeed(value)}>{value}×</button>)}
          </div>
        </div>}
      </section>

      <aside className="aula-side">
        <section className="aula-card">
          <h2>Che cosa racconta la cronologia</h2>
          <div className="aula-compare">
            <div><small>Sembra</small><p>Un autore al lavoro da {span((live ? now : instant) - first)}{counts.typos ? `, che sbaglia ${counts.typos} ${counts.typos === 1 ? "volta" : "volte"} e si corregge` : ""}{counts.revisions ? `, e a fine sessione rilegge e ritocca ${counts.revisions} ${counts.revisions === 1 ? "passo" : "passi"}` : ""}.</p></div>
            <div><small>In realtà</small><p>Un testo già finito, consegnato a un servizio alle {minute.format(started)} in un solo invio. Nessuno sta scrivendo{counts.drafts ? `: le ${counts.drafts} «prime stesure» le ha proposte un modello linguistico` : ""}.</p></div>
          </div>
        </section>
        <section className="aula-card aula-numbers" aria-label="Conteggi">
          <div><strong>{counts.writes}</strong><small>modifiche nella cronologia</small></div>
          <div><strong className="c-typo">{counts.typos}</strong><small>refusi</small></div>
          <div><strong className="c-fix">{counts.fixes + counts.rethinks}</strong><small>correzioni</small></div>
          <div><strong className="c-draft">{counts.drafts + counts.revisions}</strong><small>bozze e revisioni</small></div>
        </section>
        <section className="aula-card aula-feed">
          <h2>Ultimi gesti simulati</h2>
          {!recent.length ? <p>—</p> : <ol>
            {recent.map((event, i) => <li key={`${event[0]}-${i}`}>
              <time>{second.format(event[0])}</time>
              <span className={`g-${gestures[event[1]]?.[1] ?? "idle"}`}>{gestures[event[1]]?.[0] ?? event[1]}</span>
              <span>{event[4] ? `«${event[4].replace(/\n/g, "↵")}»` : event[3] ? `${event[3]} caratteri cancellati` : event[1] === "sosta" ? "pausa" : ""}</span>
            </li>)}
          </ol>}
        </section>
        {error && <p className="aula-error" role="alert">{error}</p>}
      </aside>
    </div>}
  </div>;
}
