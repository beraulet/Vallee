// Lecture minimale d'un fichier .xlsx dans le navigateur (zip + XML), sans bibliothèque.
// Renvoie [{ name, rows: [[valeur, …], …] }] ; les dates restent des numéros de série.

async function unzip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not-xlsx');
  const files = new Map();
  let p = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    const nameLen = view.getUint16(p + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    files.set(name, { method: view.getUint16(p + 10, true), size: view.getUint32(p + 20, true), at: view.getUint32(p + 42, true) });
    p += 46 + nameLen + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.at + 30 + view.getUint16(f.at + 26, true) + view.getUint16(f.at + 28, true);
    const data = new Blob([bytes.subarray(start, start + f.size)]);
    const text = f.method === 0 ? await data.text()
      : await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    return new DOMParser().parseFromString(text, 'application/xml');
  };
}

const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
const textOf = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
const colIndex = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function cellValue(c, strings) {
  const type = c.getAttribute('t');
  if (type === 'inlineStr') return textOf(c);
  const v = all(c, 'v')[0]?.textContent;
  if (v == null || v === '') return null;
  if (type === 's') return strings[Number(v)] ?? null;
  if (type === 'str' || type === 'd') return v;
  if (type === 'e') return null;
  return Number(v);
}

export async function readXlsx(file) {
  const read = await unzip(await file.arrayBuffer());
  const book = await read('xl/workbook.xml');
  const rels = await read('xl/_rels/workbook.xml.rels');
  if (!book || !rels) throw new Error('not-xlsx');
  const shared = await read('xl/sharedStrings.xml');
  const strings = shared ? all(shared, 'si').map(textOf) : [];
  const target = Object.fromEntries(all(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const sheets = [];
  for (const s of all(book, 'sheet')) {
    const id = [...s.attributes].find((a) => a.localName === 'id' && a.name !== 'id')?.value;
    const path = target[id] || '';
    const doc = await read(path.startsWith('/') ? path.slice(1) : `xl/${path}`);
    if (!doc) continue;
    const rows = [];
    all(doc, 'row').forEach((r, i) => {
      const row = [];
      all(r, 'c').forEach((c, j) => { row[c.getAttribute('r') ? colIndex(c.getAttribute('r')) : j] = cellValue(c, strings); });
      rows[r.getAttribute('r') ? Number(r.getAttribute('r')) - 1 : i] = row;
    });
    sheets.push({ name: s.getAttribute('name'), rows: Array.from(rows, (r) => r || []) });
  }
  return sheets;
}
