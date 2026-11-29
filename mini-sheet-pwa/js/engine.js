import { COLS, parseRef, inGrid } from './coordinates.js';

export class CellError {
  constructor(code, message) {
    this.code = code;
    this.message = message;
  }
}

export const ERR = {
  DIV0: new CellError('#DIV/0!', 'Divisione per zero'),
  VALORE: new CellError('#VALORE!', 'Valore non valido per l\'operazione'),
  RIF: new CellError('#RIF!', 'Riferimento a una cella inesistente'),
  NOME: new CellError('#NOME?', 'Funzione o nome non riconosciuto'),
  CIRC: new CellError('#CIRC!', 'Riferimento circolare')
};

export const isError = (v) => v instanceof CellError;

const NUM = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

export function parseNumber(text) {
  const s = text.trim();
  if (!NUM.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function formatNumber(n) {
  return String(Number(n.toPrecision(12)));
}

export function formatValue(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return formatNumber(v);
  if (typeof v === 'boolean') return v ? 'VERO' : 'FALSO';
  if (isError(v)) return v.code;
  return v;
}

class ParseError extends Error {}

const REF = /^(\$?[A-Za-z]+\$?\d+)(?::(\$?[A-Za-z]+\$?\d+))?(?![A-Za-z0-9_.$(])/;
const NUMTOK = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/;
const NAME = /^[A-Za-z_][A-Za-z0-9_.]*/;
const OPS = ['<>', '<=', '>=', '+', '-', '*', '/', '^', '&', '=', '<', '>', '(', ')', ';', ','];

function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = rest[0];
    if (ch === ' ' || ch === '\t') {
      i++;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let s = '';
      while (true) {
        if (j >= src.length) throw new ParseError();
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            s += '"';
            j += 2;
            continue;
          }
          break;
        }
        s += src[j++];
      }
      out.push({ t: 'str', v: s });
      i = j + 1;
      continue;
    }
    let m = REF.exec(rest);
    if (m) {
      out.push({ t: 'ref', a: parseRef(m[1]), b: m[2] ? parseRef(m[2]) : null });
      i += m[0].length;
      continue;
    }
    m = NUMTOK.exec(rest);
    if (m) {
      out.push({ t: 'num', v: Number(m[0]) });
      i += m[0].length;
      continue;
    }
    m = NAME.exec(rest);
    if (m) {
      out.push({ t: 'name', v: m[0].toUpperCase() });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => rest.startsWith(o));
    if (!op) throw new ParseError();
    out.push({ t: 'op', v: op });
    i += op.length;
  }
  return out;
}

function parseFormula(src) {
  const tk = tokenize(src);
  let i = 0;
  const isOp = (v) => tk[i] && tk[i].t === 'op' && tk[i].v === v;

  function level(sub, ops) {
    return () => {
      let l = sub();
      while (tk[i] && tk[i].t === 'op' && ops.includes(tk[i].v)) {
        const op = tk[i++].v;
        l = { k: 'bin', op, l, r: sub() };
      }
      return l;
    };
  }

  function refNode(t) {
    const a = t.a;
    if (!t.b) return inGrid(a.r, a.c) ? { k: 'ref', r: a.r, c: a.c } : { k: 'bad' };
    const b = t.b;
    if (!inGrid(a.r, a.c) || !inGrid(b.r, b.c)) return { k: 'bad' };
    return {
      k: 'range',
      r1: Math.min(a.r, b.r),
      c1: Math.min(a.c, b.c),
      r2: Math.max(a.r, b.r),
      c2: Math.max(a.c, b.c)
    };
  }

  function primary() {
    const t = tk[i++];
    if (!t) throw new ParseError();
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'ref') return refNode(t);
    if (t.t === 'name') {
      if (!isOp('(')) return { k: 'name', v: t.v };
      i++;
      const args = [];
      if (isOp(')')) {
        i++;
        return { k: 'fn', name: t.v, args };
      }
      while (true) {
        args.push(expr());
        if (isOp(';') || isOp(',')) {
          i++;
          continue;
        }
        if (isOp(')')) {
          i++;
          break;
        }
        throw new ParseError();
      }
      return { k: 'fn', name: t.v, args };
    }
    if (t.t === 'op' && t.v === '(') {
      const e = expr();
      if (!isOp(')')) throw new ParseError();
      i++;
      return e;
    }
    throw new ParseError();
  }

  function unary() {
    if (isOp('-') || isOp('+')) {
      const op = tk[i++].v;
      return { k: 'un', op, e: unary() };
    }
    return primary();
  }

  const power = level(unary, ['^']);
  const term = level(power, ['*', '/']);
  const add = level(term, ['+', '-']);
  const cat = level(add, ['&']);
  const expr = level(cat, ['=', '<>', '<', '>', '<=', '>=']);

  const ast = expr();
  if (i < tk.length) throw new ParseError();
  return ast;
}

function collect(n, refs, ranges) {
  if (n.k === 'ref') refs.add(n.r * COLS + n.c);
  else if (n.k === 'range') ranges.push(n);
  else if (n.k === 'un') collect(n.e, refs, ranges);
  else if (n.k === 'bin') {
    collect(n.l, refs, ranges);
    collect(n.r, refs, ranges);
  } else if (n.k === 'fn') n.args.forEach((a) => collect(a, refs, ranges));
}

function toNum(v) {
  if (v === null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (isError(v)) return v;
  const n = parseNumber(v);
  return n === null ? ERR.VALORE : n;
}

const toText = (v) => (v === null ? '' : formatValue(v));

function compare(a, b) {
  if (a === null) a = typeof b === 'string' ? '' : 0;
  if (b === null) b = typeof a === 'string' ? '' : 0;
  const ta = typeof a;
  const tb = typeof b;
  if (ta === 'string' && tb === 'string') {
    a = a.toLowerCase();
    b = b.toLowerCase();
    return a < b ? -1 : a > b ? 1 : 0;
  }
  if (ta === 'string') return 1;
  if (tb === 'string') return -1;
  a = Number(a);
  b = Number(b);
  return a < b ? -1 : a > b ? 1 : 0;
}

function binary(n, ctx) {
  const l = evaluate(n.l, ctx);
  if (isError(l)) return l;
  const r = evaluate(n.r, ctx);
  if (isError(r)) return r;
  switch (n.op) {
    case '&': return toText(l) + toText(r);
    case '=': return compare(l, r) === 0;
    case '<>': return compare(l, r) !== 0;
    case '<': return compare(l, r) < 0;
    case '>': return compare(l, r) > 0;
    case '<=': return compare(l, r) <= 0;
    case '>=': return compare(l, r) >= 0;
  }
  const a = toNum(l);
  if (isError(a)) return a;
  const b = toNum(r);
  if (isError(b)) return b;
  switch (n.op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? ERR.DIV0 : a / b;
    case '^': return Math.pow(a, b);
  }
  return ERR.VALORE;
}

function asRange(n) {
  if (n.k === 'range') return n;
  if (n.k === 'ref') return { k: 'range', r1: n.r, c1: n.c, r2: n.r, c2: n.c };
  return n.k === 'bad' ? ERR.RIF : null;
}

function eachValue(g, ctx, fn) {
  const area = (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1);
  const values = ctx.values;
  if (area > values.size) {
    for (const [id, v] of values) {
      if (id === ctx.self) continue;
      const r = (id / COLS) | 0;
      const c = id % COLS;
      if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) fn(v);
    }
    return;
  }
  for (let r = g.r1; r <= g.r2; r++) {
    for (let c = g.c1; c <= g.c2; c++) {
      const id = r * COLS + c;
      if (id === ctx.self) continue;
      const v = values.get(id);
      if (v !== undefined) fn(v);
    }
  }
}

function numbers(args, ctx, skipErrors) {
  const nums = [];
  let err = null;
  for (const a of args) {
    const g = asRange(a);
    if (isError(g)) return g;
    if (g) {
      eachValue(g, ctx, (v) => {
        if (typeof v === 'number') nums.push(v);
        else if (isError(v) && !skipErrors && !err) err = v;
      });
      if (err) return err;
      continue;
    }
    const v = evaluate(a, ctx);
    if (isError(v)) {
      if (skipErrors) continue;
      return v;
    }
    const n = toNum(v);
    if (isError(n)) {
      if (skipErrors) continue;
      return n;
    }
    nums.push(n);
  }
  return nums;
}

function criterion(v) {
  if (typeof v === 'number') return { op: '=', num: v };
  if (v === null) return { op: '=', num: 0 };
  let s = typeof v === 'boolean' ? formatValue(v) : v;
  const m = /^(>=|<=|<>|>|<|=)/.exec(s);
  let op = '=';
  if (m) {
    op = m[1];
    s = s.slice(op.length);
  }
  const num = parseNumber(s);
  return num === null ? { op, text: s.toLowerCase() } : { op, num };
}

function test(c, op) {
  switch (op) {
    case '=': return c === 0;
    case '<>': return c !== 0;
    case '>': return c > 0;
    case '<': return c < 0;
    case '>=': return c >= 0;
  }
  return c <= 0;
}

function wildcard(t, p) {
  if (!/[*?]/.test(p)) return t === p;
  const re = p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp('^' + re + '$').test(t);
}

function matches(v, k) {
  if (isError(v)) return false;
  if (k.num !== undefined) {
    if (typeof v === 'number') return test(v < k.num ? -1 : v > k.num ? 1 : 0, k.op);
    return k.op === '<>';
  }
  if (typeof v === 'string') {
    const t = v.toLowerCase();
    if (k.op === '=') return wildcard(t, k.text);
    if (k.op === '<>') return !wildcard(t, k.text);
    return test(t < k.text ? -1 : t > k.text ? 1 : 0, k.op);
  }
  if (v === null && k.text === '') return k.op === '=';
  return k.op === '<>';
}

function conditional(name, a, ctx) {
  const count = name === 'CONTA.SE';
  if (a.length < 2 || a.length > 3 || (count && a.length !== 2)) return ERR.VALORE;
  const g = asRange(a[0]);
  if (isError(g)) return g;
  if (!g) return ERR.VALORE;
  const cv = evaluate(a[1], ctx);
  if (isError(cv)) return cv;
  let s = g;
  if (a.length === 3) {
    s = asRange(a[2]);
    if (isError(s)) return s;
    if (!s) return ERR.VALORE;
  }
  const crit = criterion(cv);
  let total = 0;
  let hits = 0;
  for (let r = g.r1; r <= g.r2; r++) {
    for (let c = g.c1; c <= g.c2; c++) {
      const id = r * COLS + c;
      if (id === ctx.self) continue;
      const v = ctx.values.get(id);
      if (!matches(v === undefined ? null : v, crit)) continue;
      if (count) {
        hits++;
        continue;
      }
      const sr = s.r1 + (r - g.r1);
      const sc = s.c1 + (c - g.c1);
      if (!inGrid(sr, sc) || sr * COLS + sc === ctx.self) continue;
      const t = ctx.values.get(sr * COLS + sc);
      if (isError(t)) return t;
      if (typeof t === 'number') {
        total += t;
        hits++;
      }
    }
  }
  if (count) return hits;
  if (name === 'SOMMA.SE') return total;
  return hits ? total / hits : ERR.DIV0;
}

function roundTo(x, d) {
  const sign = x < 0 ? -1 : 1;
  const shifted = Math.round(Number(Math.abs(x) + 'e' + d));
  const back = Number(shifted + 'e' + -d);
  return Number.isFinite(back) ? sign * back : ERR.VALORE;
}

function call(n, ctx) {
  const a = n.args;
  switch (n.name) {
    case 'SOMMA':
    case 'MEDIA':
    case 'CONTA':
    case 'MAX':
    case 'MIN': {
      if (!a.length) return ERR.VALORE;
      const nums = numbers(a, ctx, n.name === 'CONTA');
      if (isError(nums)) return nums;
      if (n.name === 'CONTA') return nums.length;
      if (n.name === 'SOMMA') return nums.reduce((s, x) => s + x, 0);
      if (n.name === 'MEDIA') return nums.length ? nums.reduce((s, x) => s + x, 0) / nums.length : ERR.DIV0;
      if (!nums.length) return 0;
      return nums.reduce((m, x) => (n.name === 'MAX' ? Math.max(m, x) : Math.min(m, x)));
    }
    case 'CONTA.VALORI': {
      if (!a.length) return ERR.VALORE;
      let k = 0;
      for (const x of a) {
        const g = asRange(x);
        if (isError(g)) return g;
        if (g) eachValue(g, ctx, () => { k++; });
        else k++;
      }
      return k;
    }
    case 'SOMMA.SE':
    case 'MEDIA.SE':
    case 'CONTA.SE':
      return conditional(n.name, a, ctx);
    case 'SE': {
      if (a.length < 2 || a.length > 3) return ERR.VALORE;
      const c = evaluate(a[0], ctx);
      if (isError(c)) return c;
      let t;
      if (typeof c === 'boolean') t = c;
      else if (c === null) t = false;
      else {
        const x = toNum(c);
        if (isError(x)) return x;
        t = x !== 0;
      }
      if (t) return evaluate(a[1], ctx);
      return a.length === 3 ? evaluate(a[2], ctx) : false;
    }
    case 'CONCAT': {
      let s = '';
      for (const x of a) {
        const g = asRange(x);
        if (isError(g)) return g;
        if (g) {
          for (let r = g.r1; r <= g.r2; r++) {
            for (let c = g.c1; c <= g.c2; c++) {
              const id = r * COLS + c;
              if (id === ctx.self) continue;
              const v = ctx.values.get(id);
              if (isError(v)) return v;
              if (v !== undefined) s += toText(v);
            }
          }
        } else {
          const v = evaluate(x, ctx);
          if (isError(v)) return v;
          s += toText(v);
        }
      }
      return s;
    }
    case 'ARROTONDA': {
      if (a.length < 1 || a.length > 2) return ERR.VALORE;
      const x = toNum(evaluate(a[0], ctx));
      if (isError(x)) return x;
      const d = a.length === 2 ? toNum(evaluate(a[1], ctx)) : 0;
      if (isError(d)) return d;
      return roundTo(x, Math.trunc(d));
    }
  }
  return ERR.NOME;
}

function evaluate(n, ctx) {
  switch (n.k) {
    case 'num':
    case 'str':
      return n.v;
    case 'ref': {
      const v = ctx.values.get(n.r * COLS + n.c);
      return v === undefined ? null : v;
    }
    case 'bad': return ERR.RIF;
    case 'name': return ERR.NOME;
    case 'range': return ERR.VALORE;
    case 'un': {
      const v = toNum(evaluate(n.e, ctx));
      if (isError(v)) return v;
      return n.op === '-' ? -v : v;
    }
    case 'bin': return binary(n, ctx);
    case 'fn': return call(n, ctx);
  }
  return ERR.VALORE;
}

export class Sheet {
  constructor() {
    this.raw = new Map();
    this.values = new Map();
    this.formulas = new Map();
    this.dependents = new Map();
    this.rangeFormulas = new Map();
    this.ctx = { values: this.values, self: -1 };
  }

  getRaw(r, c) {
    return this.raw.get(r * COLS + c) || '';
  }

  getValue(r, c) {
    const v = this.values.get(r * COLS + c);
    return v === undefined ? null : v;
  }

  exportRaw() {
    return Object.fromEntries(this.raw);
  }

  bounds() {
    let r = -1;
    let c = -1;
    for (const id of this.raw.keys()) {
      r = Math.max(r, (id / COLS) | 0);
      c = Math.max(c, id % COLS);
    }
    return { r, c };
  }

  clear() {
    this.raw.clear();
    this.values.clear();
    this.formulas.clear();
    this.dependents.clear();
    this.rangeFormulas.clear();
  }

  loadRaw(entries) {
    for (const [id, text] of entries) this.apply(id, text);
    this.recalc([...this.formulas.keys()]);
  }

  setRaw(r, c, text) {
    const id = r * COLS + c;
    this.apply(id, text);
    return this.recalc([id]);
  }

  unregister(id) {
    const f = this.formulas.get(id);
    if (!f) return;
    for (const ref of f.refs) {
      const set = this.dependents.get(ref);
      if (!set) continue;
      set.delete(id);
      if (!set.size) this.dependents.delete(ref);
    }
    this.rangeFormulas.delete(id);
    this.formulas.delete(id);
  }

  apply(id, text) {
    this.unregister(id);
    if (!text) {
      this.raw.delete(id);
      this.values.delete(id);
      return;
    }
    this.raw.set(id, text);
    if (text.charAt(0) === '=' && text.length > 1) {
      const info = { ast: null, error: ERR.VALORE, refs: new Set() };
      const ranges = [];
      try {
        info.ast = parseFormula(text.slice(1));
        collect(info.ast, info.refs, ranges);
      } catch (e) {
        info.ast = null;
      }
      this.formulas.set(id, info);
      for (const ref of info.refs) {
        if (!this.dependents.has(ref)) this.dependents.set(ref, new Set());
        this.dependents.get(ref).add(id);
      }
      if (ranges.length) this.rangeFormulas.set(id, ranges);
      this.values.delete(id);
    } else {
      const n = parseNumber(text);
      this.values.set(id, n === null ? text : n);
    }
  }

  dependentsOf(id) {
    const out = new Set(this.dependents.get(id));
    const r = (id / COLS) | 0;
    const c = id % COLS;
    for (const [f, ranges] of this.rangeFormulas) {
      if (f === id) continue;
      for (const g of ranges) {
        if (r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2) {
          out.add(f);
          break;
        }
      }
    }
    return out;
  }

  evaluateCell(id) {
    const f = this.formulas.get(id);
    if (!f) return;
    if (!f.ast) {
      this.values.set(id, f.error);
      return;
    }
    this.ctx.self = id;
    let v;
    try {
      v = evaluate(f.ast, this.ctx);
    } catch (e) {
      v = ERR.VALORE;
    }
    if (v === null) v = 0;
    if (typeof v === 'number' && !Number.isFinite(v)) v = ERR.VALORE;
    this.values.set(id, v);
  }

  recalc(startIds) {
    const seen = new Set(startIds);
    const queue = [...seen];
    const adj = new Map();
    for (let i = 0; i < queue.length; i++) {
      const deps = this.dependentsOf(queue[i]);
      adj.set(queue[i], deps);
      for (const d of deps) {
        if (!seen.has(d)) {
          seen.add(d);
          queue.push(d);
        }
      }
    }
    const indeg = new Map();
    for (const id of queue) indeg.set(id, 0);
    for (const deps of adj.values()) for (const d of deps) indeg.set(d, indeg.get(d) + 1);
    const ready = queue.filter((id) => indeg.get(id) === 0);
    for (let i = 0; i < ready.length; i++) {
      const id = ready[i];
      this.evaluateCell(id);
      for (const d of adj.get(id)) {
        const k = indeg.get(d) - 1;
        indeg.set(d, k);
        if (k === 0) ready.push(d);
      }
    }
    if (ready.length < queue.length) {
      for (const id of queue) {
        if (indeg.get(id) > 0 && this.formulas.has(id)) this.values.set(id, ERR.CIRC);
      }
    }
    return seen;
  }
}
