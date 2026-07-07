// 复合指标公式解析与安全求值
// 仅支持：指标编码标识符、数字、+ - * / ( )

type Token = { type: 'num' | 'id' | 'op' | 'lp' | 'rp'; value: string };

export function tokenize(formula: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < formula.length && /[0-9.]/.test(formula[j])) j++;
      tokens.push({ type: 'num', value: formula.slice(i, j) });
      i = j;
    } else if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < formula.length && /[a-zA-Z0-9_]/.test(formula[j])) j++;
      tokens.push({ type: 'id', value: formula.slice(i, j) });
      i = j;
    } else if ('+-*/'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
    } else if (ch === '(') {
      tokens.push({ type: 'lp', value: ch });
      i++;
    } else if (ch === ')') {
      tokens.push({ type: 'rp', value: ch });
      i++;
    } else {
      throw new Error(`公式包含非法字符：${ch}`);
    }
  }
  return tokens;
}

// 提取公式中引用的指标编码
export function extractIdentifiers(formula: string): string[] {
  return Array.from(new Set(tokenize(formula).filter((t) => t.type === 'id').map((t) => t.value)));
}

// 校验公式语法（抛错表示非法）
export function validateFormula(formula: string): void {
  const ids = extractIdentifiers(formula);
  if (ids.length === 0) throw new Error('公式必须至少引用一个指标编码');
  const vars: Record<string, number> = {};
  ids.forEach((id) => (vars[id] = 1));
  evalFormula(formula, vars);
}

// 递归下降求值。任一变量为 null / 除数为 0 时返回 null
export function evalFormula(formula: string, vars: Record<string, number | null>): number | null {
  const tokens = tokenize(formula);
  let pos = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }
  function next(): Token {
    const t = tokens[pos++];
    if (!t) throw new Error('公式意外结束');
    return t;
  }

  function parseExpr(): number | null {
    let left = parseTerm();
    while (peek() && peek()!.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
      const op = next().value;
      const right = parseTerm();
      if (left === null || right === null) left = null;
      else left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    while (peek() && peek()!.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
      const op = next().value;
      const right = parseFactor();
      if (left === null || right === null) left = null;
      else if (op === '*') left = left * right;
      else left = right === 0 ? null : left / right;
    }
    return left;
  }

  function parseFactor(): number | null {
    const t = peek();
    if (!t) throw new Error('公式意外结束');
    if (t.type === 'op' && t.value === '-') {
      next();
      const v = parseFactor();
      return v === null ? null : -v;
    }
    if (t.type === 'num') {
      next();
      const n = Number(t.value);
      if (Number.isNaN(n)) throw new Error(`非法数字：${t.value}`);
      return n;
    }
    if (t.type === 'id') {
      next();
      if (!(t.value in vars)) throw new Error(`未知指标编码：${t.value}`);
      return vars[t.value];
    }
    if (t.type === 'lp') {
      next();
      const v = parseExpr();
      const rp = next();
      if (rp.type !== 'rp') throw new Error('括号不匹配');
      return v;
    }
    throw new Error(`公式语法错误：${t.value}`);
  }

  const result = parseExpr();
  if (pos !== tokens.length) throw new Error('公式语法错误：存在多余内容');
  return result;
}
