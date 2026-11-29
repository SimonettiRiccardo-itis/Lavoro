export const COLS = 100;
export const ROWS = 100;

export function colToName(c) {
  let n = c + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function nameToCol(name) {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

export function parseRef(text) {
  const m = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(text);
  if (!m) return null;
  return { r: parseInt(m[2], 10) - 1, c: nameToCol(m[1]) };
}

export function inGrid(r, c) {
  return r >= 0 && r < ROWS && c >= 0 && c < COLS;
}

export function cellId(r, c) {
  return r * COLS + c;
}

export function cellName(r, c) {
  return colToName(c) + (r + 1);
}
