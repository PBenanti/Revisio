"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlignCenter, AlignJustify, AlignLeft, Check, ChevronDown, ChevronLeft,
  ChevronRight, CircleCheck, ListChecks, Maximize2, Minimize2, Minus,
  Plus, Redo2, Undo2,
} from "lucide-react";
import { type Content, plainText, replaceParagraph } from "../lib/document";

type EditorProps = {
  doc: Content;
  startAt?: number;
  change: (next: Content) => boolean;
  undo?: () => void;
  redo?: () => void;
  onReview: (doc: Content) => void;
  // La colonna della revisione guidata compare solo nella scheda Revisione.
  review?: boolean;
};

export default function Editor({ doc, startAt, change, undo, redo, onReview, review: guided = true }: EditorProps) {
  const [active, setActive] = useState(startAt ?? 0);
  const [size, setSize] = useState(19);
  const [serif, setSerif] = useState(true);
  const [align, setAlign] = useState<"left" | "center" | "justify">("left");
  const [focus, setFocus] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const pending = useRef(startAt === undefined ? null : { index: startAt, cursor: 0 });
  const { paragraphs } = doc;
  const index = Math.min(active, paragraphs.length - 1);
  const count = paragraphs.filter(p => p.reviewed).length;
  const percent = Math.round(count * 100 / paragraphs.length);
  const all = count === paragraphs.length;

  function go(i: number, cursor?: number) {
    const area = body.current?.querySelectorAll("textarea")[i];
    if (!area) return;
    setActive(i);
    area.focus({ preventScroll: true });
    if (cursor != null) area.setSelectionRange(cursor, cursor);
    area.scrollIntoView({ block: "nearest" });
  }

  useLayoutEffect(() => {
    const container = body.current!;
    function resize() {
      const fields = container.querySelectorAll("textarea");
      fields.forEach(field => { field.style.height = "0"; });
      const heights = Array.from(fields, field => field.scrollHeight);
      fields.forEach((field, i) => { field.style.height = `${heights[i]}px`; });
    }
    if (!CSS.supports("field-sizing", "content")) {
      resize();
      window.addEventListener("resize", resize);
      document.fonts.ready.then(resize);
    }
    if (pending.current) {
      go(pending.current.index, pending.current.cursor);
      pending.current = null;
    }
    return () => window.removeEventListener("resize", resize);
  }, [paragraphs, size, serif, focus]);

  useEffect(() => {
    const item = body.current?.closest(".workspace")?.querySelector<HTMLElement>(".item.selected");
    const list = item?.parentElement;
    if (item && list) {
      const top = item.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (top < 0 || top + item.offsetHeight > list.clientHeight) list.scrollTop += top;
    }
  }, [index]);

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") setFocus(false);
      if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (e.shiftKey || e.key.toLowerCase() === "y") redo?.();
        else undo?.();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [undo, redo]);

  function review(i: number, advance: boolean) {
    const next = paragraphs.map((p, j) => j === i ? { ...p, reviewed: advance || !p.reviewed } : p);
    onReview({ title: doc.title, paragraphs: next });
    if (advance) {
      const after = next.findIndex((p, j) => j > i && !p.reviewed);
      const target = after >= 0 ? after : next.findIndex(p => !p.reviewed);
      if (target >= 0) go(target, 0);
    }
  }

  function merge(i: number) {
    const next = paragraphs.slice();
    const cursor = next[i].text.length;
    next.splice(i, 2, { text: next[i].text + next[i + 1].text, gap: next[i + 1].gap, reviewed: false });
    if (change({ title: doc.title, paragraphs: next })) pending.current = { index: i, cursor };
  }

  return <div className={`workspace ${focus ? "focus" : ""} ${guided ? "" : "solo"}`}>
    <section className="paper card" aria-label="Editor di testo">
      <div className="toolbar flex items-center">
        <button className="icon" title="Annulla (Ctrl+Z)" disabled={!undo} onClick={undo}><Undo2 /></button>
        <button className="icon" title="Ripeti (Ctrl+Y)" disabled={!redo} onClick={redo}><Redo2 /></button>
        <span className="line" />
        <label className="font-choice">
          <select aria-label="Carattere di lettura" value={serif ? "Serif" : "Sans"} onChange={e => setSerif(e.target.value === "Serif")}>
            <option>Serif</option><option>Sans</option>
          </select>
          <ChevronDown size={14} />
        </label>
        <span className="line" />
        <button className="icon" title="Riduci carattere" disabled={size <= 15} onClick={() => setSize(size - 1)}><Minus /></button>
        <span className="size-label">{size}</span>
        <button className="icon" title="Ingrandisci carattere" disabled={size >= 28} onClick={() => setSize(size + 1)}><Plus /></button>
        <span className="line alignment" />
        {([["left", "Sinistra", AlignLeft], ["center", "Centro", AlignCenter], ["justify", "Giustifica", AlignJustify]] as const).map(([key, label, Icon]) =>
          <button key={key} className="icon alignment" title={label} aria-pressed={align === key} onClick={() => setAlign(key)}><Icon /></button>)}
        <button className="icon ml-auto" title={focus ? "Esci da modalità focus" : "Modalità focus"} onClick={() => setFocus(!focus)}>
          {focus ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div ref={body} className={`document ${serif ? "serif" : ""}`} style={{ fontSize: size, textAlign: align }}>
        {paragraphs.map((p, i) =>
          <div key={i} className={`paragraph ${i === index ? "current" : ""}`} onClick={() => go(i)}>
            <textarea aria-label={`Paragrafo ${i + 1}`} rows={1} value={p.text} placeholder="Scrivi qui…" spellCheck
              onFocus={() => setActive(i)}
              onChange={e => {
                const { value, selectionStart } = e.target;
                const updated = replaceParagraph(doc, i, value);
                if (change(updated) && value.includes("\n")) {
                  const parts = value.slice(0, selectionStart).split(/\n+/);
                  pending.current = { index: i + parts.length - 1, cursor: parts.at(-1)!.length };
                }
              }}
              onKeyDown={e => {
                const field = e.currentTarget;
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  review(i, true);
                } else if (field.selectionStart === field.selectionEnd) {
                  if (e.key === "Backspace" && !field.selectionStart && i > 0) {
                    e.preventDefault();
                    merge(i - 1);
                  } else if (e.key === "Delete" && field.selectionEnd === p.text.length && i + 1 < paragraphs.length) {
                    e.preventDefault();
                    merge(i);
                  }
                }
              }}
            />
          </div>)}
      </div>
      <footer className="flex items-center justify-between">
        <span>Paragrafo {index + 1} di {paragraphs.length}</span>
        <span>{plainText(doc).length.toLocaleString("it")} caratteri</span>
      </footer>
    </section>
    {guided && <aside className="card review">
      <div className="review-header">
        <div className="flex items-center gap-2.5"><ListChecks className="accent" size={22} /><h2>Revisione guidata</h2></div>
        <div className="progress-label flex justify-between"><span>{count} di {paragraphs.length} paragrafi</span><strong>{percent}%</strong></div>
        <progress value={count} max={paragraphs.length} />
      </div>
      <div className="paragraph-list">
        {paragraphs.map((p, i) =>
          <div key={i} className={`item flex items-center ${i === index ? "selected" : ""}`}>
            <button className="jump" onClick={() => go(i, 0)} aria-current={i === index} title={p.text}>
              <span className="number">{i + 1}</span>
              <span className="truncate">{p.text || "Paragrafo vuoto"}</span>
            </button>
            <button className="check" role="checkbox" aria-checked={p.reviewed} aria-label={`Paragrafo ${i + 1} rivisto`} onClick={() => review(i, false)}>
              {p.reviewed ? <CircleCheck size={19} /> : <span />}
            </button>
          </div>)}
      </div>
      <div className="review-actions">
        {all ? <p className="success flex justify-center gap-2"><CircleCheck size={19} /> Revisione completata</p> :
          <button className="primary w-full" onClick={() => review(index, true)}><Check />{paragraphs[index].reviewed ? "Prossimo da rivedere" : count === paragraphs.length - 1 ? "Completa revisione" : "Conferma e avanza"}</button>}
        <div className="flex items-center justify-between">
          <button className="icon" title="Paragrafo precedente" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft /></button>
          <span>{index + 1} / {paragraphs.length}</span>
          <button className="icon" title="Paragrafo successivo" disabled={index === paragraphs.length - 1} onClick={() => go(index + 1)}><ChevronRight /></button>
        </div>
      </div>
    </aside>}
  </div>;
}
