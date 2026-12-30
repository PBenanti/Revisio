import assert from "node:assert/strict";
import test from "node:test";
import { deflateRawSync } from "node:zlib";
import { paragraphs, readDocx, unzip } from "../lib/docx.ts";

// Un archivio zip minimo, scritto a mano: intestazioni locali, indice, chiusura.
function zip(files: Record<string, string>, compress = true) {
  const parts: Buffer[] = [], index: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = compress ? deflateRawSync(raw) : raw, label = Buffer.from(name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(compress ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(compress ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, label, data); index.push(entry, label);
    offset += 30 + label.length + data.length;
  }
  const directory = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...parts, directory, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

const xml = `<?xml version="1.0"?><w:document><w:body>
<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>L&#8217;arte di rallentare</w:t></w:r></w:p>
<w:p></w:p>
<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Viviamo in un mondo </w:t></w:r><w:r><w:t>veloce &amp; distratto.</w:t></w:r></w:p>
<w:p><w:r><w:t>Prima riga</w:t><w:br/><w:t>seconda riga</w:t><w:tab/><w:t>dopo il tab</w:t><w:br w:type="page"/></w:r></w:p>
<w:p><w:del w:id="1"><w:r><w:delText>tolto</w:delText></w:r></w:del><w:ins w:id="2"><w:r><w:t>aggiunto</w:t></w:r></w:ins></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>cella</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>`;

test("docx: i capoversi nell'ordine, senza formattazione né testo cancellato", () => {
  assert.deepEqual(paragraphs(xml), ["L’arte di rallentare", "Viviamo in un mondo veloce & distratto.", "Prima riga", "seconda riga\tdopo il tab", "aggiunto", "cella"]);
});

test("docx: il testo si legge dall'archivio, compresso o no", async () => {
  for (const compress of [true, false]) {
    const text = await readDocx(zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": xml }, compress));
    assert.ok(text.startsWith("L’arte di rallentare\n\nViviamo in un mondo veloce & distratto."));
  }
  assert.equal(await unzip(new Uint8Array(zip({ "a.txt": "x" })), "manca"), undefined);
});

test("docx: un file che non è Word viene rifiutato con un messaggio chiaro", async () => {
  await assert.rejects(readDocx(new TextEncoder().encode("solo testo, nessun archivio qui dentro").buffer as ArrayBuffer), /documento Word valido/);
  await assert.rejects(readDocx(zip({ "altro.xml": "<a/>" })), /documento Word \(\.docx\)/);
});
