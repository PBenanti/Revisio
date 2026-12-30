// Legge il testo di un file Word (.docx) nel browser, senza librerie: un .docx è un archivio zip
// e il testo sta in word/document.xml. Revisio scrive testo semplice, quindi la formattazione
// (grassetti, titoli, elenchi numerati, note, immagini) non viene importata.

const u16 = (bytes: Uint8Array, at: number) => bytes[at] | bytes[at + 1] << 8;
const u32 = (bytes: Uint8Array, at: number) => (bytes[at] | bytes[at + 1] << 8 | bytes[at + 2] << 16 | bytes[at + 3] << 24) >>> 0;

/** Estrae un file dall'archivio zip, cercandolo nell'indice in fondo al file. */
export async function unzip(bytes: Uint8Array, name: string): Promise<Uint8Array | undefined> {
  let end = bytes.length - 22;
  while (end >= 0 && u32(bytes, end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Il file non è un documento Word valido.");
  let at = u32(bytes, end + 16);
  for (let left = u16(bytes, end + 10); left > 0 && u32(bytes, at) === 0x02014b50; left--) {
    const method = u16(bytes, at + 10), size = u32(bytes, at + 20), nameLength = u16(bytes, at + 28);
    const entry = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (entry === name) {
      const local = u32(bytes, at + 42);
      const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data;
      if (method !== 8) throw new Error("Il documento usa una compressione non supportata.");
      const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    at += 46 + nameLength + u16(bytes, at + 30) + u16(bytes, at + 32);
  }
  return undefined;
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code: string) =>
  code[0] !== "#" ? entities[code] ?? all : String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1))));

/** I capoversi del documento, nell'ordine: testo, tabulazioni e a capo; le revisioni cancellate restano fuori. */
export function paragraphs(xml: string): string[] {
  const body = xml.replace(/<mc:Fallback[\s>][\s\S]*?<\/mc:Fallback>/g, "").replace(/<w:del\s[\s\S]*?<\/w:del>/g, "");
  const result: string[] = [];
  for (const [paragraph] of body.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)) {
    let text = "";
    for (const [, tag, attributes, content] of paragraph.matchAll(/<w:(t|tab|br|cr|noBreakHyphen)(\s[^>]*?)?(?:\/>|>([^<]*)<\/w:t>)/g)) {
      if (tag === "t") text += decode(content ?? "");
      else if (tag === "tab") text += "\t";
      else if (tag === "noBreakHyphen") text += "-";
      else if (!/w:type="(page|column)"/.test(attributes ?? "")) text += "\n";
    }
    for (const line of text.split("\n")) if (line.trim()) result.push(line.replace(/[ \t]+$/, ""));
  }
  return result;
}

export async function readDocx(buffer: ArrayBuffer): Promise<string> {
  const xml = await unzip(new Uint8Array(buffer), "word/document.xml");
  if (!xml) throw new Error("Il file non è un documento Word (.docx).");
  return paragraphs(new TextDecoder().decode(xml)).join("\n\n");
}
