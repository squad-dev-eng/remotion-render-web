/**
 * A deliberately small expression evaluator for Remotion source files.
 *
 * The desktop app used `new Function()` to resolve constants. That executes
 * project code during inspection, which is not acceptable on a web server.
 * This evaluator supports numbers, strings, arithmetic, parentheses and a
 * whitelist of Math helpers. Anything else resolves to `undefined`.
 */

type Value = number | string;

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'op'; value: string }
  | { type: 'punct'; value: string };

const MATH_FUNCTIONS = new Set(['round', 'floor', 'ceil', 'abs', 'max', 'min']);
const MATH_CONSTANTS: Record<string, number> = { PI: Math.PI, E: Math.E };

function tokenize(input: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i]!;

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let value = '';
      i += 1;
      let closed = false;
      while (i < input.length) {
        const c = input[i]!;
        if (c === '\\') {
          const next = input[i + 1];
          if (next === undefined) return null;
          value += next;
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        if (quote === '`' && c === '$' && input[i + 1] === '{') return null;
        value += c;
        i += 1;
      }
      if (!closed) return null;
      tokens.push({ type: 'string', value });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(input[i + 1] ?? ''))) {
      let raw = '';
      while (i < input.length && /[0-9._]/.test(input[i]!)) {
        raw += input[i];
        i += 1;
      }
      const parsed = Number(raw.replace(/_/g, ''));
      if (!Number.isFinite(parsed)) return null;
      tokens.push({ type: 'number', value: parsed });
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let name = '';
      while (i < input.length && /[A-Za-z0-9_$]/.test(input[i]!)) {
        name += input[i];
        i += 1;
      }
      tokens.push({ type: 'ident', value: name });
      continue;
    }

    if ('+-*/%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    if ('(),.'.includes(ch)) {
      tokens.push({ type: 'punct', value: ch });
      i += 1;
      continue;
    }

    return null;
  }

  return tokens;
}

class Parser {
  private index = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly scope: Record<string, Value>
  ) {}

  parse(): Value | undefined {
    const result = this.parseAdditive();
    if (result === undefined) return undefined;
    if (this.index !== this.tokens.length) return undefined;
    return result;
  }

  private peek(): Token | undefined {
    return this.tokens[this.index];
  }

  private consume(): Token | undefined {
    const token = this.tokens[this.index];
    this.index += 1;
    return token;
  }

  private parseAdditive(): Value | undefined {
    let left = this.parseMultiplicative();
    if (left === undefined) return undefined;

    while (true) {
      const token = this.peek();
      if (!token || token.type !== 'op' || (token.value !== '+' && token.value !== '-')) break;
      this.consume();
      const right = this.parseMultiplicative();
      if (right === undefined) return undefined;

      if (token.value === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = String(left) + String(right);
        } else {
          left = left + right;
        }
      } else {
        if (typeof left !== 'number' || typeof right !== 'number') return undefined;
        left = left - right;
      }
    }

    return left;
  }

  private parseMultiplicative(): Value | undefined {
    let left = this.parseUnary();
    if (left === undefined) return undefined;

    while (true) {
      const token = this.peek();
      if (!token || token.type !== 'op' || !'*/%'.includes(token.value)) break;
      this.consume();
      const right = this.parseUnary();
      if (right === undefined) return undefined;
      if (typeof left !== 'number' || typeof right !== 'number') return undefined;

      if (token.value === '*') left = left * right;
      else if (token.value === '/') left = right === 0 ? NaN : left / right;
      else left = right === 0 ? NaN : left % right;
    }

    return left;
  }

  private parseUnary(): Value | undefined {
    const token = this.peek();
    if (token && token.type === 'op' && token.value === '-') {
      this.consume();
      const value = this.parseUnary();
      if (typeof value !== 'number') return undefined;
      return -value;
    }
    if (token && token.type === 'op' && token.value === '+') {
      this.consume();
      return this.parseUnary();
    }
    return this.parsePrimary();
  }

  private parsePrimary(): Value | undefined {
    const token = this.consume();
    if (!token) return undefined;

    if (token.type === 'number' || token.type === 'string') return token.value;

    if (token.type === 'punct' && token.value === '(') {
      const value = this.parseAdditive();
      const close = this.consume();
      if (!close || close.type !== 'punct' || close.value !== ')') return undefined;
      return value;
    }

    if (token.type === 'ident') {
      const next = this.peek();

      if (next && next.type === 'punct' && next.value === '.') {
        this.consume();
        const member = this.consume();
        if (!member || member.type !== 'ident') return undefined;
        if (token.value === 'Math' && member.value in MATH_CONSTANTS) {
          return MATH_CONSTANTS[member.value];
        }
        if (token.value === 'Math' && MATH_FUNCTIONS.has(member.value)) {
          return this.parseMathCall(member.value);
        }
        return undefined;
      }

      if (next && next.type === 'punct' && next.value === '(') {
        return undefined;
      }

      return Object.prototype.hasOwnProperty.call(this.scope, token.value)
        ? this.scope[token.value]
        : undefined;
    }

    return undefined;
  }

  private parseMathCall(name: string): Value | undefined {
    const open = this.consume();
    if (!open || open.type !== 'punct' || open.value !== '(') return undefined;

    const args: number[] = [];
    while (true) {
      const token = this.peek();
      if (token && token.type === 'punct' && token.value === ')') {
        this.consume();
        break;
      }
      const value = this.parseAdditive();
      if (typeof value !== 'number') return undefined;
      args.push(value);
      const next = this.peek();
      if (next && next.type === 'punct' && next.value === ',') {
        this.consume();
        continue;
      }
      if (next && next.type === 'punct' && next.value === ')') {
        this.consume();
        break;
      }
      return undefined;
    }

    switch (name) {
      case 'round':
        return Math.round(args[0] ?? 0);
      case 'floor':
        return Math.floor(args[0] ?? 0);
      case 'ceil':
        return Math.ceil(args[0] ?? 0);
      case 'abs':
        return Math.abs(args[0] ?? 0);
      case 'max':
        return Math.max(...args);
      case 'min':
        return Math.min(...args);
      default:
        return undefined;
    }
  }
}

export function safeEval(expression: string, scope: Record<string, Value>): Value | undefined {
  if (!expression || expression.length > 500) return undefined;
  // Arrow functions and objects are not evaluated. Constants only.
  if (expression.includes('=>') || expression.includes('{') || expression.includes('}')) {
    return undefined;
  }

  const tokens = tokenize(expression);
  if (!tokens || tokens.length === 0) return undefined;

  const result = new Parser(tokens, scope).parse();
  if (typeof result === 'number' && !Number.isFinite(result)) return undefined;
  return result;
}
