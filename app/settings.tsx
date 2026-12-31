"use client";

import { useEffect, useState } from "react";
import { CircleCheck, KeyRound, LogOut, Palette, PlugZap, RefreshCw, UserRound } from "lucide-react";
import { defaults as modelDefaults } from "../lib/alter";
import { call, deploymentId, serviceVersion } from "../lib/drip";
import { firebase, type User } from "../lib/firebase";
import { readDeployment, readModels, writeDeployment, writeModels, type Models, type Theme } from "../lib/settings";
import { GoogleMark } from "./dialogs";
import Version from "./version";

type SettingsProps = {
  user: User | null; token: string; expires: number; build: string;
  login: () => Promise<string | undefined>; logout: () => void;
  theme: Theme; setTheme: (theme: Theme) => void;
};

const themes: [Theme, string][] = [["light", "Chiaro"], ["dark", "Scuro"], ["system", "Come il sistema"]];

export default function Settings({ user, token, expires, build, login, logout, theme, setTheme }: SettingsProps) {
  const [configured, setConfigured] = useState(true);
  const [deployment, setDeployment] = useState("");
  const [models, setModels] = useState<Models>();
  const [probe, setProbe] = useState<{ state: "idle" | "busy" | "ok" | "error"; message?: string }>({ state: "idle" });
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    setDeployment(readDeployment());
    setModels(readModels());
    firebase().then(fb => setConfigured(Boolean(fb)));
    const interval = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(interval);
  }, []);

  const minutes = Math.max(0, Math.round((expires - now) / 60_000));

  async function test() {
    setProbe({ state: "busy" });
    try {
      const access = token || await login();
      if (!access) { setProbe({ state: "idle" }); return; }
      const status = await call(access, deployment, "stato");
      if ((status.version ?? 0) < serviceVersion) setProbe({ state: "error", message: "Raggiungibile, ma di una versione precedente: aggiorna Code.gs in Apps Script e pubblica una nuova versione del deployment." });
      else setProbe({ state: "ok", message: status.state === "active" ? "Raggiungibile e aggiornato · una scrittura è in corso" : "Raggiungibile e aggiornato" });
    } catch (e) {
      setProbe({ state: "error", message: (e as Error).message });
    }
  }

  function change(next: Models) {
    setModels(next);
    writeModels(next);
  }

  return <div className="settings-page">
    <section className="card panel">
      <h2><UserRound className="accent" size={20} />Account Google</h2>
      {!configured ? <p>L’accesso Google passa da Firebase, che qui non è configurato: apri Revisio dall’indirizzo pubblicato oppure segui il README. I testi restano disponibili su questo dispositivo.</p> :
        !user ? <>
          <p>Con l’accesso i testi si sincronizzano tra i tuoi dispositivi e Revisio può esportare, scegliere il documento di destinazione e comandare la scrittura programmata.</p>
          <div><button className="secondary" onClick={login}><GoogleMark />Continua con Google</button></div>
        </> : <>
          <div className="panel-row">
            <div><strong>{user.email}</strong><small className="success">Collegato · testi sincronizzati</small></div>
            <button className="secondary" onClick={logout}><LogOut />Esci</button>
          </div>
          <div className={`notice ${token && minutes > 10 ? "" : "warn"}`}>
            <span>{token ? `Revisio può dare comandi a Google ancora per ${minutes} ${minutes === 1 ? "minuto" : "minuti"}.` : "Il permesso con cui Revisio dà comandi a Google è scaduto."} Dura un’ora: in Scrittura programmata e in Aula Revisio lo rinnova da sé al primo clic, con una finestra di Google che si chiude da sola. Serve per esportare, scegliere il documento, avviare, fermare e seguire una scrittura. Una scrittura già avviata prosegue anche a permesso scaduto.</span>
            <button className={token && minutes > 10 ? "secondary" : "primary"} onClick={login}><RefreshCw />Rinnova</button>
          </div>
        </>}
    </section>

    <section className="card panel">
      <h2><PlugZap className="accent" size={20} />Servizio di scrittura</h2>
      <p>Il servizio Apps Script installato nel tuo account, che scrive nel documento secondo il piano. Si configura una volta.</p>
      <label>Indirizzo dell’eseguibile API
        <input value={deployment} placeholder="https://script.googleapis.com/v1/scripts/…:run" onChange={e => { setDeployment(e.target.value); writeDeployment(e.target.value); setProbe({ state: "idle" }); }} />
      </label>
      {deployment.trim() && !deploymentId(deployment) && <small className="danger">Incolla l’URL dell’eseguibile API o l’ID del deployment.</small>}
      <div className="panel-row start">
        <button className="secondary" disabled={!deploymentId(deployment) || probe.state === "busy" || !configured} onClick={test}>{probe.state === "busy" ? "Verifica…" : "Prova il collegamento"}</button>
        {probe.state === "ok" && <small className="success"><CircleCheck size={16} />{probe.message}</small>}
        {probe.state === "error" && <small className="danger">{probe.message}</small>}
      </div>
      <small>L’indirizzo non è un segreto: il servizio risponde solo al tuo accesso Google. L’installazione è descritta nel README, alla voce «Installare il servizio».</small>
    </section>

    {models && <section className="card panel">
      <h2><KeyRound className="accent" size={20} />Modelli per la prima stesura</h2>
      <p>Un modello può proporre i punti in cui la prima stesura sarebbe stata diversa dal testo finale. Quale usare si sceglie a ogni scrittura.</p>
      <div className="panel-grid">
        {(["claude", "gemini"] as const).map(provider => <div key={provider} className="stack">
          <label>Chiave API di {provider === "claude" ? "Claude" : "Gemini"}
            <input type="password" autoComplete="off" value={models.keys[provider]} placeholder="Non impostata"
              onChange={e => change({ ...models, keys: { ...models.keys, [provider]: e.target.value } })} />
          </label>
          <label>Modello
            <input value={models.models[provider]} placeholder={modelDefaults[provider]}
              onChange={e => change({ ...models, models: { ...models.models, [provider]: e.target.value } })} />
          </label>
          <small className={models.keys[provider].trim() ? "success" : ""}>{models.keys[provider].trim() ? "Chiave salvata in questo browser" : "Senza chiave questo modello non è disponibile"}</small>
        </div>)}
      </div>
      <small>Le chiavi restano in questo browser: non vengono sincronizzate né inviate al servizio di scrittura. Usando un modello, il testo viene inviato ad Anthropic o a Google.</small>
    </section>}

    <section className="card panel">
      <h2><Palette className="accent" size={20} />Aspetto e versione</h2>
      <div className="panel-row">
        <div role="radiogroup" aria-label="Tema" className="choices">
          {themes.map(([value, label]) => <button key={value} role="radio" aria-checked={theme === value} onClick={() => setTheme(value)}>{label}</button>)}
        </div>
        <div className="stack tight"><Version />{build && <small>Versione del {build}</small>}</div>
      </div>
    </section>
  </div>;
}
