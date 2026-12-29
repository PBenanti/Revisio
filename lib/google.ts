import type { Draft } from "./document";

export const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim();
export const exportScope = "https://www.googleapis.com/auth/drive.file";
const api = "https://docs.googleapis.com/v1/documents";

type Token = { access_token: string; expires_in: number; scope?: string; error?: string };
type Identity = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    callback: (token: Token) => void;
    error_callback: () => void;
  }): { requestAccessToken(): void };
};

declare global {
  interface Window {
    google?: { accounts: { oauth2: Identity } };
  }
}

export function loadIdentity() {
  return new Promise<void>((resolve, reject) => {
    if (window.google?.accounts.oauth2) return resolve();
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("Google non è raggiungibile. Controlla la connessione."));
    };
    document.head.append(script);
  });
}

export function authorize(scope = exportScope) {
  return new Promise<Token>((resolve, reject) => {
    if (!window.google || !clientId) return reject(new Error("OAuth non configurato."));
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope,
      callback: token => {
        const granted = token.scope?.split(" ");
        if (token.error || !token.access_token) reject(new Error("Autorizzazione non concessa."));
        else if (granted && !scope.split(" ").every(item => granted.includes(item))) {
          reject(new Error("Autorizzazione incompleta: concedi tutti i permessi richiesti."));
        } else resolve(token);
      },
      error_callback: () => reject(new Error("Accesso annullato o finestra bloccata.")),
    });
    client.requestAccessToken();
  });
}

async function post(token: string, path: string, body: unknown) {
  const response = await fetch(api + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 401) throw new Error("Sessione scaduta. Ricollega Google.");
  if (response.status === 403) throw new Error("Controlla i permessi e l’attivazione di Google Docs API.");
  if (response.status === 400 && path) {
    throw new Error("Aggiornamento rifiutato. La versione online potrebbe essere cambiata. Controllala o crea una copia.");
  }
  if (!response.ok) throw new Error(`Google Docs: errore ${response.status}. Verifica l’account e il documento.`);
  return response.json();
}

export async function publish(token: string, title: string, text: string, previous?: Draft["google"]) {
  // Docs removes these characters; rejecting them keeps stored UTF-16 indices accurate.
  if (/[\u0000-\u0008\u000c-\u001f\ue000-\uf8ff]/.test(text)) {
    throw new Error("Il testo contiene caratteri non supportati da Google Docs.");
  }
  let target = previous;
  if (!target) {
    const created = await post(token, "", { title });
    target = { id: created.documentId, revision: created.revisionId, length: 0 };
  }
  if (!target.revision || !target.id) throw new Error("Versione Google non disponibile.");
  const requests = [];
  if (target.length) {
    requests.push({ deleteContentRange: { range: { startIndex: 1, endIndex: target.length + 1 } } });
  }
  requests.push({ insertText: { location: { index: 1 }, text } });
  const result = await post(token, `/${encodeURIComponent(target.id)}:batchUpdate`, {
    writeControl: { requiredRevisionId: target.revision },
    requests,
  });
  const revision = result.writeControl?.requiredRevisionId;
  if (!revision) throw new Error("Verifica il documento su Drive: Google non ha restituito la revisione.");
  return { id: target.id, revision: String(revision), length: text.length };
}
