"use client";

import { useState } from "react";
import { diffWordsWithSpace } from "diff";
import { History, RotateCcw } from "lucide-react";
import type { Version } from "../lib/document";

export function dateLabel(at: number) {
  return new Date(at).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function Versions({ versions, restore }: { versions: Version[]; restore: (v: Version) => void }) {
  const [selected, setSelected] = useState(versions.length > 1 ? 1 : 0);
  const current = versions[0];
  const before = versions[selected];
  const chunks = diffWordsWithSpace(before.text, current.text, { maxEditLength: 1500 });
  return <div className="workspace">
    <section className="paper card">
      <div className="toolbar flex items-center justify-between">
        <strong>{selected ? "Confronto con la versione attuale" : "Versione attuale"}</strong>
        {selected > 0 && <button className="secondary" onClick={() => restore(before)}><RotateCcw /> Ripristina</button>}
      </div>
      <div className="comparison serif">
        {before.title !== current.title && <p><del>{before.title}</del> <ins>{current.title}</ins></p>}
        {chunks ? chunks.map((part, i) => part.added ? <ins key={i}>{part.value}</ins> :
          part.removed ? <del key={i}>{part.value}</del> : part.value) :
          <><del>{before.text}</del>{"\n\n"}<ins>{current.text}</ins></>}
      </div>
    </section>
    <aside className="card versions">
      <h2 className="flex items-center gap-2"><History className="accent" size={21} /> Versioni locali</h2>
      <p>Seleziona una versione per confrontarla con quella attuale.</p>
      {versions.map((version, i) =>
        <button key={i} className={`version ${i === selected ? "selected" : ""}`} onClick={() => setSelected(i)}>
          {i === 0 ? "Attuale" : `Versione del ${dateLabel(version.at)}`}
          <small>{i === 0 ? dateLabel(version.at) : version.title}</small>
        </button>)}
    </aside>
  </div>;
}
