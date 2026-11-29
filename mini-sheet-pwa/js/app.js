import { COLS, ROWS, colToName, cellName } from './coordinates.js';
import { Sheet, formatValue, isError } from './engine.js';

const STORAGE_KEY = 'mini-sheet-pwa:v1';
const OVERSCAN = 4;
const sheet = new Sheet();
const $ = (id) => document.getElementById(id);
const scroller = $('scroller');
const colHeadBox = $('colHeads');
const rowHeadBox = $('rowHeads');
const body = $('cells');
const editor = $('editor');
const selBox = $('selBox');
const rowBand = $('rowBand');
const colBand = $('colBand');
const formula = $('formula');
const nameBox = $('nameBox');
const statusLeft = $('statusLeft');
const statusRight = $('statusRight');
const installBtn = $('install');

const cells = new Map();
const colHeads = new Map();
const rowHeads = new Map();
const pool = [];
let m = readMetrics();
let sel = { r: 0, c: 0 };
let editing = null;
let formulaDirty = false;
let saveTimer = 0;
let ticking = false;
let deferredPrompt = null;

function readMetrics() {
  const s = getComputedStyle(document.documentElement);
  const p = (k) => parseFloat(s.getPropertyValue(k));
  return { cw: p('--cw'), rh: p('--rh'), hw: p('--hw'), hh: p('--hh') };
}

function place(el, x, y) {
  el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
}

function take(cls) {
  const el = pool.pop() || document.createElement('div');
  el.className = cls;
  el.removeAttribute('title');
  return el;
}

function visible() {
  const top = scroller.scrollTop;
  const left = scroller.scrollLeft;
  const vh = scroller.clientHeight - m.hh;
  const vw = scroller.clientWidth - m.hw;
  return {
    r0: Math.max(0, Math.floor(top / m.rh) - OVERSCAN),
    r1: Math.min(ROWS - 1, Math.ceil((top + vh) / m.rh) + OVERSCAN),
    c0: Math.max(0, Math.floor(left / m.cw) - OVERSCAN),
    c1: Math.min(COLS - 1, Math.ceil((left + vw) / m.cw) + OVERSCAN)
  };
}

function paint(el, id) {
  const v = sheet.values.get(id);
  const t = formatValue(v);
  if (el.textContent !== t) el.textContent = t;
  const cls = typeof v === 'number' ? 'cell num' : isError(v) ? 'cell err' : 'cell';
  if (el.className !== cls) el.className = cls;
  if (isError(v)) el.title = v.message;
  else if (el.hasAttribute('title')) el.removeAttribute('title');
}

function syncHeaders(map, box, lo, hi, horizontal) {
  for (const [k, el] of map) {
    if (k < lo || k > hi) {
      el.remove();
      pool.push(el);
      map.delete(k);
    }
  }
  const frag = document.createDocumentFragment();
  for (let k = lo; k <= hi; k++) {
    if (map.has(k)) continue;
    const el = take('hc');
    el.dataset.i = k;
    el.textContent = horizontal ? colToName(k) : String(k + 1);
    if (horizontal) place(el, k * m.cw, 0);
    else place(el, 0, k * m.rh);
    map.set(k, el);
    frag.appendChild(el);
  }
  box.appendChild(frag);
  const current = horizontal ? sel.c : sel.r;
  for (const [k, el] of map) el.classList.toggle('active', k === current);
}

function render() {
  const { r0, r1, c0, c1 } = visible();
  for (const [id, el] of cells) {
    const r = (id / COLS) | 0;
    const c = id % COLS;
    if (r < r0 || r > r1 || c < c0 || c > c1) {
      el.remove();
      pool.push(el);
      cells.delete(id);
    }
  }
  const frag = document.createDocumentFragment();
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const id = r * COLS + c;
      if (cells.has(id)) continue;
      const el = take('cell');
      el.dataset.id = id;
      place(el, c * m.cw, r * m.rh);
      paint(el, id);
      cells.set(id, el);
      frag.appendChild(el);
    }
  }
  body.appendChild(frag);
  syncHeaders(colHeads, colHeadBox, c0, c1, true);
  syncHeaders(rowHeads, rowHeadBox, r0, r1, false);
}

function placeSelection() {
  place(selBox, sel.c * m.cw, sel.r * m.rh);
  place(rowBand, 0, sel.r * m.rh);
  place(colBand, sel.c * m.cw, 0);
}

function ensureVisible() {
  const vw = scroller.clientWidth - m.hw;
  const vh = scroller.clientHeight - m.hh;
  const left = sel.c * m.cw;
  const top = sel.r * m.rh;
  if (left < scroller.scrollLeft) scroller.scrollLeft = left;
  else if (left + m.cw > scroller.scrollLeft + vw) scroller.scrollLeft = left + m.cw - vw;
  if (top < scroller.scrollTop) scroller.scrollTop = top;
  else if (top + m.rh > scroller.scrollTop + vh) scroller.scrollTop = top + m.rh - vh;
}

function syncBar() {
  nameBox.textContent = cellName(sel.r, sel.c);
  if (document.activeElement !== formula) {
    formula.value = sheet.getRaw(sel.r, sel.c);
    formulaDirty = false;
  }
  const v = sheet.values.get(sel.r * COLS + sel.c);
  statusLeft.textContent = isError(v) ? v.code + ' - ' + v.message : 'Pronto';
}

function select(r, c) {
  sel = {
    r: Math.min(ROWS - 1, Math.max(0, r)),
    c: Math.min(COLS - 1, Math.max(0, c))
  };
  placeSelection();
  ensureVisible();
  render();
  syncBar();
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sheet.exportRaw()));
    } catch (e) {
    }
  }, 400);
}

function applyValue(r, c, text) {
  const t0 = performance.now();
  const affected = sheet.setRaw(r, c, text);
  for (const [id, el] of cells) {
    if (affected.has(id)) paint(el, id);
  }
  statusRight.textContent = affected.size + ' celle ricalcolate in ' + (performance.now() - t0).toFixed(1) + ' ms';
  syncBar();
  scheduleSave();
}

function startEdit(initial) {
  if (editing) return;
  editing = { r: sel.r, c: sel.c, typed: initial !== undefined };
  place(editor, sel.c * m.cw, sel.r * m.rh);
  editor.style.display = 'block';
  editor.value = initial !== undefined ? initial : sheet.getRaw(sel.r, sel.c);
  formula.value = editor.value;
  editor.focus();
}

function finishEdit(apply, dr, dc, refocus) {
  if (!editing) return;
  const { r, c } = editing;
  const value = editor.value;
  editing = null;
  editor.style.display = 'none';
  if (apply) applyValue(r, c, value);
  if (refocus) scroller.focus({ preventScroll: true });
  select(r + dr, c + dc);
}

function editorKey(e) {
  const k = e.key;
  if (k === 'Enter') {
    e.preventDefault();
    finishEdit(true, e.shiftKey ? -1 : 1, 0, true);
  } else if (k === 'Tab') {
    e.preventDefault();
    finishEdit(true, 0, e.shiftKey ? -1 : 1, true);
  } else if (k === 'Escape') {
    e.preventDefault();
    finishEdit(false, 0, 0, true);
  } else if (editing && editing.typed) {
    const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (d) {
      e.preventDefault();
      finishEdit(true, d[0], d[1], true);
    }
  }
}

scroller.addEventListener('keydown', (e) => {
  if (e.target === editor) {
    editorKey(e);
    return;
  }
  if (e.target !== scroller) return;
  const page = Math.max(1, Math.floor((scroller.clientHeight - m.hh) / m.rh) - 1);
  const k = e.key;
  switch (k) {
    case 'ArrowUp': e.preventDefault(); select(sel.r - 1, sel.c); return;
    case 'ArrowDown': e.preventDefault(); select(sel.r + 1, sel.c); return;
    case 'ArrowLeft': e.preventDefault(); select(sel.r, sel.c - 1); return;
    case 'ArrowRight': e.preventDefault(); select(sel.r, sel.c + 1); return;
    case 'Tab': e.preventDefault(); select(sel.r, sel.c + (e.shiftKey ? -1 : 1)); return;
    case 'Enter': e.preventDefault(); select(sel.r + (e.shiftKey ? -1 : 1), sel.c); return;
    case 'PageUp': e.preventDefault(); select(sel.r - page, sel.c); return;
    case 'PageDown': e.preventDefault(); select(sel.r + page, sel.c); return;
    case 'Home': e.preventDefault(); select(e.ctrlKey ? 0 : sel.r, 0); return;
    case 'End': e.preventDefault(); select(e.ctrlKey ? ROWS - 1 : sel.r, COLS - 1); return;
    case 'Delete':
    case 'Backspace': e.preventDefault(); applyValue(sel.r, sel.c, ''); return;
    case 'F2': e.preventDefault(); startEdit(); return;
  }
  if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    startEdit(k);
  }
});

editor.addEventListener('input', () => {
  formula.value = editor.value;
});

editor.addEventListener('blur', () => finishEdit(true, 0, 0, false));

formula.addEventListener('input', () => {
  formulaDirty = true;
});

formula.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    scroller.focus({ preventScroll: true });
    select(sel.r + 1, sel.c);
  } else if (e.key === 'Escape') {
    formulaDirty = false;
    formula.value = sheet.getRaw(sel.r, sel.c);
    scroller.focus({ preventScroll: true });
  }
});

formula.addEventListener('blur', () => {
  if (!formulaDirty) return;
  formulaDirty = false;
  applyValue(sel.r, sel.c, formula.value);
});

body.addEventListener('click', (e) => {
  const el = e.target.closest('.cell');
  if (!el) return;
  const id = Number(el.dataset.id);
  const r = (id / COLS) | 0;
  const c = id % COLS;
  if (r === sel.r && c === sel.c && e.pointerType === 'touch') {
    startEdit();
    return;
  }
  select(r, c);
  scroller.focus({ preventScroll: true });
});

body.addEventListener('dblclick', (e) => {
  if (e.target.closest('.cell')) startEdit();
});

colHeadBox.addEventListener('click', (e) => {
  const h = e.target.closest('.hc');
  if (h) select(sel.r, Number(h.dataset.i));
});

rowHeadBox.addEventListener('click', (e) => {
  const h = e.target.closest('.hc');
  if (h) select(Number(h.dataset.i), sel.c);
});

scroller.addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    render();
  });
}, { passive: true });

window.addEventListener('resize', () => {
  const n = readMetrics();
  if (n.cw !== m.cw || n.rh !== m.rh || n.hw !== m.hw || n.hh !== m.hh) {
    m = n;
    for (const map of [cells, colHeads, rowHeads]) {
      for (const el of map.values()) el.remove();
      map.clear();
    }
    placeSelection();
  }
  render();
});

$('export').addEventListener('click', () => {
  const b = sheet.bounds();
  const rows = [];
  for (let r = 0; r <= b.r; r++) {
    const row = [];
    for (let c = 0; c <= b.c; c++) {
      const t = formatValue(sheet.values.get(r * COLS + c));
      row.push(/[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t);
    }
    rows.push(row.join(';'));
  }
  const blob = new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'mini-foglio.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('clear').addEventListener('click', () => {
  if (!confirm('Cancellare tutto il contenuto del foglio?')) return;
  sheet.clear();
  for (const [id, el] of cells) paint(el, id);
  statusRight.textContent = '';
  syncBar();
  scheduleSave();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.classList.remove('d-none');
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.classList.add('d-none');
});

window.addEventListener('appinstalled', () => installBtn.classList.add('d-none'));

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' });
  });
}

document.documentElement.style.setProperty('--cols', COLS);
document.documentElement.style.setProperty('--rows', ROWS);
m = readMetrics();

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    sheet.loadRaw(Object.entries(JSON.parse(saved)).map(([k, v]) => [Number(k), v]));
  }
} catch (e) {
}

placeSelection();
render();
syncBar();
scroller.focus({ preventScroll: true });
