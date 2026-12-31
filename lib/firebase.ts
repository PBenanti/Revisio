import type { Draft } from "./document";
import { remote, type Remote } from "./sync";

// Accesso Google e sincronizzazione dei documenti con Firebase. La configurazione arriva da
// Firebase Hosting (/__/firebase/init.json) oppure, in locale, da NEXT_PUBLIC_FIREBASE_CONFIG.
// Senza configurazione Revisio lavora solo in locale.

export type User = { uid: string; email: string | null };
export const exportScope = "https://www.googleapis.com/auth/drive.file";

async function start() {
  const local = process.env.NEXT_PUBLIC_FIREBASE_CONFIG;
  let options;
  if (local) options = JSON.parse(local);
  else {
    const response = await fetch("/__/firebase/init.json");
    if (!response.ok) throw new Error("Configurazione non disponibile.");
    options = await response.json();
  }
  const [{ initializeApp }, auth, store] = await Promise.all([
    import("firebase/app"), import("firebase/auth"), import("firebase/firestore"),
  ]);
  const app = initializeApp(options);
  return { auth, store, session: auth.getAuth(app), db: store.getFirestore(app) };
}

let services: Promise<Awaited<ReturnType<typeof start>> | null> | undefined;

export function firebase() {
  return services ??= start().catch(() => null);
}

// Apre la finestra di Google e restituisce un token per le API, valido circa un'ora.
// Firebase ricorda l'utente, non il token: dopo un ricaricamento va richiesto di nuovo.
// Con `hint` (l'indirizzo già collegato) Google non chiede di scegliere l'account: se i permessi
// sono già stati concessi la finestra si chiude da sola, ed è così che il permesso si rinnova.
export async function signIn(scope = exportScope, hint?: string) {
  const fb = await firebase();
  if (!fb) throw new Error("Firebase non è configurato: segui il README.");
  const provider = new fb.auth.GoogleAuthProvider();
  for (const item of scope.split(" ")) provider.addScope(item);
  if (hint) provider.setCustomParameters({ login_hint: hint });
  let token: string | undefined;
  try {
    const result = await fb.auth.signInWithPopup(fb.session, provider);
    token = fb.auth.GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code === "auth/unauthorized-domain") throw new Error("Dominio non autorizzato: aggiungilo in Firebase Authentication → Impostazioni → Domini autorizzati.");
    if (code === "auth/operation-not-allowed") throw new Error("Attiva il provider Google in Firebase Authentication.");
    throw new Error("Accesso annullato o finestra bloccata.");
  }
  if (!token) throw new Error("Autorizzazione non concessa.");
  return { access_token: token, expires_in: 3600 };
}

export async function signOut() {
  const fb = await firebase();
  if (fb) await fb.auth.signOut(fb.session);
}

export function watchUser(change: (user: User | null) => void) {
  let live = true;
  let stop = () => {};
  firebase().then(fb => {
    if (fb && live) stop = fb.auth.onAuthStateChanged(fb.session, user => change(user ? { uid: user.uid, email: user.email } : null));
  });
  return () => { live = false; stop(); };
}

export function watchDocuments(uid: string, change: (documents: Remote[]) => void, fail: () => void) {
  let live = true;
  let stop = () => {};
  firebase().then(fb => {
    if (fb && live) {
      stop = fb.store.onSnapshot(fb.store.collection(fb.db, "users", uid, "documents"),
        snapshot => change(snapshot.docs.map(item => item.data() as Remote)), fail);
    }
  });
  return () => { live = false; stop(); };
}

export async function pushDocument(uid: string, draft: Draft) {
  const fb = await firebase();
  if (fb) await fb.store.setDoc(fb.store.doc(fb.db, "users", uid, "documents", draft.id), remote(draft));
}
