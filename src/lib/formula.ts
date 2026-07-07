// 衍生指标公式解析、安全求值与 SQL 表达式生成
// 仅支持：指标编码标识符、数字、+ - * / ( )
// 零值保护（需求 R2.2.5）：除法分母为 0 或 NULL 时结果返回 0

type Token = { type: 'num' | 'id' | 'op' | 'lp' | 'rp'; value: string };

export function tokenize(formula: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const src = formula.replace(/[{}]/g, ''); // 兼容 {A} 变量占位符写法
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      tokens.push({ type: 'num', value: src.slice(i, j) });
      i = j;
    } else if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++;
      tokens.push({ type: 'id', value: src.slice(i, j) });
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

export function extractIdentifiers(formula: string): string[] {
  return Array.from(new Set(tokenize(formula).filter((t) => t.type === 'id').map((t) => t.value)));
}

export function validateFormula(formula: string): void {
  const ids = extractIdentifiers(formula);
  if (ids.length === 0) throw new Error('公式必须至少引用一个指标编码');
  const vars: Record<string, number> = {};
  ids.forEach((id) => (vars[id] = 1));
  evalFormula(formula, vars);
}

// ---------- AST ----------

type Node =
  | { kind: 'num'; value: number }
  | { kind: 'id'; name: string }
  | { kind: 'neg'; child: Node }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/'; left: Node; right: Node };

export function parseAst(formula: string): Node {
  const tokens = tokenize(formula);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => {
    const t = tokens[pos++];
    if (!t) throw new Error('公式意外结束');
    return t;
  };

  function parseExpr(): Node {
    let left = parseTerm();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value as '+' | '-';
      left = { kind: 'bin', op, left, right: parseTerm() };
    }
    return left;
  }
  function parseTerm(): Node {
    let left = parseFactor();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = next().value as '*' | '/';
      left = { kind: 'bin', op, left, right: parseFactor() };
    }
    return left;
  }
  function parseFactor(): Node {
    const t = peek();
    if (!t) throw new Error('公式意外结束');
    if (t.type === 'op' && t.value === '-') {
      next();
      return { kind: 'neg', child: parseFactor() };
    }
    if (t.type === 'num') {
      next();
      const n = Number(t.value);
      if (Number.isNaN(n)) throw new Error(`非法数字：${t.value}`);
      return { kind: 'num', value: n };
    }
    if (t.type === 'id') {
      next();
      return { kind: 'id', name: t.value };
    }
    if (t.type === 'lp') {
      next();
      const v = parseExpr();
      if (next().type !== 'rp') throw new Error('括号不匹配');
      return v;
    }
    throw new Error(`公式语法错误：${t.value}`);
  }

  const root = parseExpr();
  if (pos !== tokens.length) throw new Error('公式语法错误：存在多余内容');
  return root;
}

// 求值：变量为 null 传播为 null；除法分母为 0/NULL → 返回 0
export function evalFormula(formula: string, vars: Record<string, number | null>): number | null {
  function ev(n: Node): number | null {
    switch (n.kind) {
      case 'num':
        return n.value;
      case 'id':
        if (!(n.name in vars)) throw new Error(`未知指标编码：${n.name}`);
        return vars[n.name];
      case 'neg': {
        const v = ev(n.child);
        return v === null ? null : -v;
      }
      case 'bin': {
        const l = ev(n.left);
        const r = ev(n.right);
        if (n.op === '/') {
          if (r === null || r === 0) return 0; // 零值保护
          return l === null ? null : l / r;
        }
        if (l === null || r === null) return null;
        return n.op === '+' ? l + r : n.op === '-' ? l - r : l * r;
      }
    }
  }
  return ev(parseAst(formula));
}

// 生成 SQL 表达式：标识符替换为给定 SQL 片段（如标量子查询），除法自动加零值保护
// a / b → COALESCE((a) / NULLIF((b), 0), 0)
export function toSqlExpr(formula: string, memberSql: Record<string, string>): string {
  function gen(n: Node): string {
    switch (n.kind) {
      case 'num':
        return String(n.value);
      case 'id': {
        const sql = memberSql[n.name];
        if (!sql) throw new Error(`缺少指标 SQL 片段：${n.name}`);
        return `(${sql})`;
      }
      case 'neg':
        return `(-${gen(n.child)})`;
      case 'bin': {
        const l = gen(n.left);
        const r = gen(n.right);
        if (n.op === '/') return `COALESCE(${l} / NULLIF(${r}, 0), 0)`;
        return `(${l} ${n.op} ${r})`;
      }
    }
  }
  return gen(parseAst(formula));
}
