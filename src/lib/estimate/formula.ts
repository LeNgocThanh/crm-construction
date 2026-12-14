/**
 * Bo tinh bieu thuc an toan cho cong thuc template/rule du toan.
 * Thay cho new Function(...) (co the chay lenh tuy y tren server).
 *
 * Ho tro:
 * - so: 12, 3.5, .5
 * - bien: ten fact (a-z, 0-9, _, co the co dau cham: block.area)
 * - toan tu: + - * / ^ (luy thua), dau ngoac, dau tru mot ngoi
 * - ham: min, max, round, ceil, floor, abs, sqrt, pow, clamp, if_gt(a,b,yes,no)
 *   (cho phep viet kieu cu Math.max(...) -> max(...))
 *
 * Bien khong co trong facts -> loi (UnknownFactError) de bao ro cho nguoi sua cong thuc.
 * Gia tri fact: number giu nguyen, boolean -> 1/0, null/undefined -> 0, chuoi so -> so, chuoi khac -> NaN.
 */

export class FormulaError extends Error {}
export class UnknownFactError extends FormulaError {
  constructor(public readonly factKey: string) {
    super(`Fact khong ton tai: ${factKey}`)
  }
}

type Token =
  | { t: 'num'; v: number }
  | { t: 'id'; v: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '^' }
  | { t: '(' }
  | { t: ')' }
  | { t: ',' }

const FUNCS: Record<string, (args: number[]) => number> = {
  min: (a) => (a.length ? Math.min(...a) : NaN),
  max: (a) => (a.length ? Math.max(...a) : NaN),
  round: (a) => {
    const digits = a.length > 1 ? Math.max(0, Math.min(6, Math.trunc(a[1]))) : 0
    const f = 10 ** digits
    return Math.round(a[0] * f) / f
  },
  ceil: (a) => Math.ceil(a[0]),
  floor: (a) => Math.floor(a[0]),
  abs: (a) => Math.abs(a[0]),
  sqrt: (a) => Math.sqrt(a[0]),
  pow: (a) => a[0] ** a[1],
  clamp: (a) => Math.min(Math.max(a[0], a[1]), a[2]),
  if_gt: (a) => (a[0] > a[1] ? a[2] : a[3]),
}

const MAX_LENGTH = 2000
const MAX_DEPTH = 64

function tokenize(src: string): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue }
    if ((c >= '0' && c <= '9') || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i
      while (j < src.length && /[0-9.]/.test(src[j])) j++
      if (j < src.length && (src[j] === 'e' || src[j] === 'E') && /[0-9+-]/.test(src[j + 1] || '')) {
        j++
        if (src[j] === '+' || src[j] === '-') j++
        while (j < src.length && /[0-9]/.test(src[j])) j++
      }
      const v = Number(src.slice(i, j))
      if (!Number.isFinite(v)) throw new FormulaError(`So khong hop le: ${src.slice(i, j)}`)
      out.push({ t: 'num', v })
      i = j
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i
      while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++
      let id = src.slice(i, j)
      if (id.startsWith('Math.')) id = id.slice(5)
      out.push({ t: 'id', v: id })
      i = j
      continue
    }
    if (c === '+' || c === '-' || c === '*' || c === '/' || c === '^') { out.push({ t: 'op', v: c }); i++; continue }
    if (c === '(') { out.push({ t: '(' }); i++; continue }
    if (c === ')') { out.push({ t: ')' }); i++; continue }
    if (c === ',') { out.push({ t: ',' }); i++; continue }
    throw new FormulaError(`Ky tu khong hop le '${c}' tai vi tri ${i + 1}`)
  }
  return out
}

function factValue(facts: Record<string, unknown>, key: string): number {
  if (!Object.prototype.hasOwnProperty.call(facts, key)) throw new UnknownFactError(key)
  const v = facts[key]
  if (v === null || v === undefined) return 0
  if (typeof v === 'boolean') return v ? 1 : 0
  if (typeof v === 'number') return v
  if (typeof v === 'string') {
    const s = v.trim()
    return s === '' ? 0 : Number(s)
  }
  return NaN
}

/** Tinh bieu thuc. Nem FormulaError neu sai cu phap / thieu fact. */
export function evaluateFormula(expr: string, facts: Record<string, unknown>): number {
  const src = String(expr || '').trim()
  if (!src) throw new FormulaError('Cong thuc rong')
  if (src.length > MAX_LENGTH) throw new FormulaError('Cong thuc qua dai')
  const tokens = tokenize(src)
  let pos = 0
  let depth = 0

  const peek = () => tokens[pos]
  const expect = (t: Token['t']) => {
    const tok = tokens[pos]
    if (!tok || tok.t !== t) throw new FormulaError(`Thieu '${t}' tai token ${pos + 1}`)
    pos++
  }

  // expr := term (('+'|'-') term)*
  function parseExpr(): number {
    if (++depth > MAX_DEPTH) throw new FormulaError('Cong thuc long qua sau')
    let v = parseTerm()
    for (;;) {
      const tok = peek()
      if (tok?.t === 'op' && (tok.v === '+' || tok.v === '-')) {
        pos++
        const r = parseTerm()
        v = tok.v === '+' ? v + r : v - r
      } else break
    }
    depth--
    return v
  }
  // term := unary (('*'|'/') unary)*
  function parseTerm(): number {
    let v = parseUnary()
    for (;;) {
      const tok = peek()
      if (tok?.t === 'op' && (tok.v === '*' || tok.v === '/')) {
        pos++
        const r = parseUnary()
        v = tok.v === '*' ? v * r : v / r
      } else break
    }
    return v
  }
  // unary := ('-'|'+') unary | power   (-2^2 = -(2^2) = -4)
  function parseUnary(): number {
    const tok = peek()
    if (tok?.t === 'op' && (tok.v === '-' || tok.v === '+')) {
      pos++
      const v = parseUnary()
      return tok.v === '-' ? -v : v
    }
    return parsePower()
  }
  // power := primary ('^' unary)?   (ket hop phai: 2^3^2 = 2^9)
  function parsePower(): number {
    const base = parsePrimary()
    const tok = peek()
    if (tok?.t === 'op' && tok.v === '^') {
      pos++
      return base ** parseUnary()
    }
    return base
  }
  function parsePrimary(): number {
    const tok = tokens[pos++]
    if (!tok) throw new FormulaError('Cong thuc ket thuc dot ngot')
    if (tok.t === 'num') return tok.v
    if (tok.t === '(') {
      const v = parseExpr()
      expect(')')
      return v
    }
    if (tok.t === 'id') {
      if (peek()?.t === '(') {
        const fn = FUNCS[tok.v.toLowerCase()]
        if (!fn) throw new FormulaError(`Ham khong ho tro: ${tok.v}`)
        pos++
        const args: number[] = []
        if (peek()?.t !== ')') {
          args.push(parseExpr())
          while (peek()?.t === ',') { pos++; args.push(parseExpr()) }
        }
        expect(')')
        return fn(args)
      }
      return factValue(facts, tok.v)
    }
    throw new FormulaError(`Token khong mong doi tai vi tri ${pos}`)
  }

  const value = parseExpr()
  if (pos !== tokens.length) throw new FormulaError(`Thua ky tu sau vi tri ${pos}`)
  return value
}

/** Tra ve so huu han, hoac null neu loi / NaN / Infinity. */
export function tryEvaluateFormula(expr: string, facts: Record<string, unknown>): number | null {
  if (!expr || !String(expr).trim()) return null
  try {
    const v = evaluateFormula(expr, facts)
    return Number.isFinite(v) ? v : null
  } catch {
    return null
  }
}

/** Kiem tra cong thuc (dung cho man hinh sua template): tra loi neu co. */
export function validateFormula(expr: string, facts: Record<string, unknown>): { ok: true; value: number } | { ok: false; error: string } {
  try {
    const v = evaluateFormula(expr, facts)
    if (!Number.isFinite(v)) return { ok: false, error: 'Ket qua khong phai so huu han' }
    return { ok: true, value: v }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Cong thuc loi' }
  }
}
