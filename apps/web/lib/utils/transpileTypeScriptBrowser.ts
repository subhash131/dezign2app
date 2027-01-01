/**
 * Lightweight, synchronous, zero-dependency TypeScript-to-JavaScript transpiler
 * for running user/AI-authored transformer snippets inside in-browser
 * `AsyncFunction` sandboxes without bundling the full `typescript` compiler.
 */

const STATEMENT_BOUNDARY_KEYWORDS = new Set([
  "return",
  "throw",
  "case",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "await",
  "yield",
  "else",
  "do",
  "new",
]);

const RESERVED_AS_OR_SATISFIES_FOLLOW = new Set([
  "const",
  "typeof",
  "keyof",
  "readonly",
  "infer",
  "unknown",
  "any",
  "never",
  "void",
  "null",
  "undefined",
  "string",
  "number",
  "boolean",
  "bigint",
  "symbol",
  "object",
]);

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

function skipWhitespace(src: string, idx: number): number {
  let i = idx;
  while (i < src.length && /\s/.test(src[i]!)) i++;
  return i;
}

function scanQuoted(src: string, start: number): number {
  const quote = src[start]!;
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    i++;
  }
  return src.length;
}

function scanRegex(src: string, start: number): number {
  let i = start + 1;
  let inClass = false;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      i++;
      continue;
    }
    if (ch === "]" && inClass) {
      inClass = false;
      i++;
      continue;
    }
    if (ch === "/" && !inClass) {
      i++;
      while (i < src.length && /[a-z]/i.test(src[i]!)) i++;
      return i;
    }
    if (ch === "\n") {
      return i;
    }
    i++;
  }
  return src.length;
}

function canStartRegex(prevNonWsChar: string, prevWord: string): boolean {
  if (!prevNonWsChar) return true;
  if ("([{},;:?!&|^~+-*/%<>=".includes(prevNonWsChar)) return true;
  if (isIdentPart(prevNonWsChar) && STATEMENT_BOUNDARY_KEYWORDS.has(prevWord)) {
    return true;
  }
  return false;
}

function findMatchingDelimiter(
  src: string,
  start: number,
  open: string,
  close: string,
): number {
  let depth = 0;
  let i = start;
  let prevChar = "";
  let prevWord = "";

  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'") {
      i = scanQuoted(src, i);
      prevChar = ch;
      prevWord = "";
      continue;
    }
    if (ch === "`") {
      i = scanTemplateEnd(src, i);
      prevChar = "`";
      prevWord = "";
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      i = nl === -1 ? src.length : nl + 1;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (ch === "/" && canStartRegex(prevChar, prevWord)) {
      i = scanRegex(src, i);
      prevChar = "/";
      prevWord = "";
      continue;
    }
    if (ch === "=" && src[i + 1] === ">") {
      i += 2;
      prevChar = ">";
      prevWord = "";
      continue;
    }
    if (ch === open) {
      depth++;
    } else if (ch === close) {
      depth--;
      if (depth === 0) return i + 1;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < src.length && isIdentPart(src[j]!)) j++;
      prevWord = src.slice(i, j);
      prevChar = src[j - 1]!;
      i = j;
      continue;
    }
    if (!/\s/.test(ch)) {
      prevChar = ch;
      prevWord = "";
    }
    i++;
  }
  return -1;
}

function scanTemplateEnd(src: string, start: number): number {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === "`") {
      return i + 1;
    }
    if (ch === "$" && src[i + 1] === "{") {
      const endBrace = findMatchingDelimiter(src, i + 1, "{", "}");
      i = endBrace === -1 ? src.length : endBrace;
      continue;
    }
    i++;
  }
  return src.length;
}

/**
 * Checks whether `<` at `start` looks like a TypeScript generic parameter/argument
 * list `<T, U extends V>` rather than a `<` comparison operator.
 * Returns the index immediately after the matching `>`, or -1 if not a balanced generic.
 */
function tryMatchTypeGenerics(src: string, start: number): number {
  if (src[start] !== "<") return -1;
  let depth = 0;
  let i = start;
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '"' || ch === "'") {
      i = scanQuoted(src, i);
      continue;
    }
    if (ch === "`") {
      i = scanTemplateEnd(src, i);
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      i = nl === -1 ? src.length : nl + 1;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }
    if (ch === "=" && src[i + 1] === ">") {
      i += 2;
      continue;
    }
    if (ch === "<") {
      depth++;
    } else if (ch === ">") {
      depth--;
      if (depth === 0) return i + 1;
    } else if (ch === ";") {
      return -1;
    }
    i++;
  }
  return -1;
}

/**
 * Scans a TypeScript type expression starting after `:` or `as` / `satisfies`.
 * Stops before an initializer `=` (not `=>`), `;`, `,`, closing delimiters at depth 0,
 * or expression operators depending on `mode`.
 */
function scanTypeAnnotationEnd(
  src: string,
  start: number,
  mode: "var_decl" | "param" | "return_type" | "as_expr" | "type_alias",
): number {
  let i = start;
  let angle = 0;
  let paren = 0;
  let bracket = 0;
  let brace = 0;

  while (i < src.length) {
    const ch = src[i]!;

    if (ch === '"' || ch === "'") {
      i = scanQuoted(src, i);
      continue;
    }
    if (ch === "`") {
      i = scanTemplateEnd(src, i);
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      i = nl === -1 ? src.length : nl + 1;
      if (mode === "type_alias" && angle === 0 && paren === 0 && bracket === 0 && brace === 0) {
        return i;
      }
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? src.length : end + 2;
      continue;
    }

    // Arrow `=>` inside a function type (e.g. `(x: string) => number`)
    if (ch === "=" && src[i + 1] === ">") {
      if (
        mode === "return_type" &&
        angle === 0 &&
        paren === 0 &&
        bracket === 0 &&
        brace === 0
      ) {
        return i;
      }
      i += 2;
      continue;
    }

    if (ch === "<") {
      angle++;
      i++;
      continue;
    }
    if (ch === ">" && angle > 0) {
      angle--;
      i++;
      continue;
    }
    if (ch === "(") {
      paren++;
      i++;
      continue;
    }
    if (ch === ")" && paren > 0) {
      paren--;
      i++;
      continue;
    }
    if (ch === "[") {
      bracket++;
      i++;
      continue;
    }
    if (ch === "]" && bracket > 0) {
      bracket--;
      i++;
      continue;
    }
    if (ch === "{") {
      if (
        mode === "return_type" &&
        angle === 0 &&
        paren === 0 &&
        bracket === 0 &&
        brace === 0
      ) {
        // Distinguish function body `{` from an object return type `{ a: string } {`
        const afterBlock = findMatchingDelimiter(src, i, "{", "}");
        if (afterBlock !== -1) {
          const nextNonWs = skipWhitespace(src, afterBlock);
          if (src[nextNonWs] === "{" || src.slice(nextNonWs, nextNonWs + 2) === "=>") {
            brace++;
            i++;
            continue;
          }
        }
        return i;
      }
      brace++;
      i++;
      continue;
    }
    if (ch === "}" && brace > 0) {
      brace--;
      i++;
      continue;
    }

    if (angle === 0 && paren === 0 && bracket === 0 && brace === 0) {
      if (mode === "var_decl") {
        if ((ch === "=" && src[i + 1] !== ">") || ch === ";" || ch === ",") {
          return i;
        }
        if (ch === "\n") {
          const nextIdx = skipWhitespace(src, i + 1);
          const nextCh = src[nextIdx];
          if (
            nextCh &&
            nextCh !== "|" &&
            nextCh !== "&" &&
            nextCh !== "=" &&
            nextCh !== "." &&
            nextCh !== "[" &&
            nextCh !== "<"
          ) {
            // If we hit a new statement without `=`, stop for `let`/`var` ASI
            const prevSlice = src.slice(start, i);
            if (!/\|\s*$/.test(prevSlice) && !/&\s*$/.test(prevSlice)) {
              return i;
            }
          }
        }
      } else if (mode === "param") {
        if ((ch === "=" && src[i + 1] !== ">") || ch === "," || ch === ")") {
          return i;
        }
      } else if (mode === "return_type") {
        if (ch === "{" || ch === ";" || ch === "," || ch === ")") {
          return i;
        }
      } else if (mode === "type_alias") {
        if (ch === ";") {
          return i + 1;
        }
        if (ch === "\n") {
          const nextIdx = skipWhitespace(src, i + 1);
          const nextCh = src[nextIdx];
          const prevSlice = src.slice(start, i).trimEnd();
          if (
            nextCh &&
            nextCh !== "|" &&
            nextCh !== "&" &&
            !prevSlice.endsWith("|") &&
            !prevSlice.endsWith("&") &&
            !prevSlice.endsWith("=")
          ) {
            return i + 1;
          }
        }
      } else if (mode === "as_expr") {
        if (
          ch === ";" ||
          ch === "," ||
          ch === ")" ||
          ch === "]" ||
          ch === "}" ||
          ch === "=" ||
          ch === "?" ||
          ch === ":" ||
          ch === "+" ||
          ch === "-" ||
          ch === "*" ||
          ch === "%" ||
          ch === "<" ||
          ch === ">" ||
          ch === "!" ||
          (ch === "/" && src[i + 1] !== "/" && src[i + 1] !== "*") ||
          (ch === "|" && src[i + 1] === "|") ||
          (ch === "&" && src[i + 1] === "&")
        ) {
          return i;
        }
        if (ch === "\n") {
          const nextIdx = skipWhitespace(src, i + 1);
          const nextCh = src[nextIdx];
          if (nextCh !== "|" && nextCh !== "&") {
            return i;
          }
        }
        if (ch === ".") {
          const nextCh = src[i + 1];
          if (!nextCh || !isIdentStart(nextCh)) {
            return i;
          }
        }
      }
    }

    i++;
  }

  return src.length;
}

/**
 * Strips TypeScript parameter modifiers, `: Type`, and optional `?` markers
 * inside a parenthesized function/arrow parameter list (without the outer parens).
 */
function stripParamListTypes(innerParams: string): string {
  const parts: string[] = [];
  let i = 0;
  let partStart = 0;
  let angle = 0;
  let paren = 0;
  let bracket = 0;
  let brace = 0;

  while (i <= innerParams.length) {
    const ch = i < innerParams.length ? innerParams[i]! : ",";
    if (i < innerParams.length) {
      if (ch === '"' || ch === "'") {
        i = scanQuoted(innerParams, i);
        continue;
      }
      if (ch === "`") {
        i = scanTemplateEnd(innerParams, i);
        continue;
      }
      if (ch === "/" && innerParams[i + 1] === "/") {
        const nl = innerParams.indexOf("\n", i);
        i = nl === -1 ? innerParams.length : nl + 1;
        continue;
      }
      if (ch === "/" && innerParams[i + 1] === "*") {
        const end = innerParams.indexOf("*/", i + 2);
        i = end === -1 ? innerParams.length : end + 2;
        continue;
      }
      if (ch === "=" && innerParams[i + 1] === ">") {
        i += 2;
        continue;
      }
      if (ch === "<") angle++;
      else if (ch === ">" && angle > 0) angle--;
      else if (ch === "(") paren++;
      else if (ch === ")" && paren > 0) paren--;
      else if (ch === "[") bracket++;
      else if (ch === "]" && bracket > 0) bracket--;
      else if (ch === "{") brace++;
      else if (ch === "}" && brace > 0) brace--;
    }

    if (
      i === innerParams.length ||
      (ch === "," && angle === 0 && paren === 0 && bracket === 0 && brace === 0)
    ) {
      const rawParam = innerParams.slice(partStart, i);
      parts.push(stripSingleParam(rawParam));
      partStart = i + 1;
    }
    i++;
  }

  return parts.join(",");
}

function stripSingleParam(rawParam: string): string {
  if (!rawParam.trim()) return rawParam;

  // Strip parameter accessibility/readonly modifiers (`public x: string`)
  const leadingWs = rawParam.match(/^\s*/)?.[0] ?? "";
  const work = rawParam.slice(leadingWs.length).replace(/^(?:(?:public|private|protected|readonly)\s+)+/, "");

  // Walk past optional `...` and binding pattern (`ident`, `{...}`, or `[...]`)
  let i = 0;
  if (work.startsWith("...")) {
    i = 3;
    i = skipWhitespace(work, i);
  }
  if (i < work.length && (work[i] === "{" || work[i] === "[")) {
    const close = work[i] === "{" ? "}" : "]";
    const endPattern = findMatchingDelimiter(work, i, work[i]!, close);
    if (endPattern === -1) return rawParam;
    i = endPattern;
  } else if (i < work.length && isIdentStart(work[i]!)) {
    while (i < work.length && isIdentPart(work[i]!)) i++;
  } else {
    return rawParam;
  }

  const patternPart = work.slice(0, i);
  let restIdx = skipWhitespace(work, i);

  // Strip optional `?` marker
  if (work[restIdx] === "?") {
    restIdx = skipWhitespace(work, restIdx + 1);
  }

  // Strip `: Type` annotation before `=` or end of param
  if (work[restIdx] === ":") {
    const typeEnd = scanTypeAnnotationEnd(work, restIdx + 1, "param");
    restIdx = skipWhitespace(work, typeEnd);
  }

  const trailing = work.slice(restIdx);
  if (!trailing) {
    return `${leadingWs}${patternPart}`;
  }
  // Recursively transpile default value after `=`
  const eqMatch = trailing.match(/^=\s*([\s\S]*)$/);
  if (eqMatch) {
    const transpiledDefault = stripTypeScriptSyntax(eqMatch[1]!);
    return `${leadingWs}${patternPart} = ${transpiledDefault}`;
  }
  return `${leadingWs}${patternPart} ${trailing}`;
}

function stripTypeScriptSyntax(code: string): string {
  let out = "";
  let i = 0;
  const len = code.length;
  let prevChar = "";
  let prevWord = "";

  const isAtStatementBoundary = (): boolean => {
    const trimmed = out.trimEnd();
    if (!trimmed) return true;
    const last = trimmed[trimmed.length - 1]!;
    return last === ";" || last === "{" || last === "}";
  };

  const isAtLineOrStatementStart = (): boolean => {
    let j = out.length - 1;
    while (j >= 0 && (out[j] === " " || out[j] === "\t")) j--;
    if (j < 0) return true;
    const ch = out[j]!;
    return ch === "\n" || ch === "\r" || ch === ";" || ch === "{" || ch === "}";
  };

  while (i < len) {
    const ch = code[i]!;

    // 1. Quoted string literals
    if (ch === '"' || ch === "'") {
      const end = scanQuoted(code, i);
      out += code.slice(i, end);
      prevChar = ch;
      prevWord = "";
      i = end;
      continue;
    }

    // 2. Template literals (recursively transpile `${...}` expressions)
    if (ch === "`") {
      let chunk = "`";
      i++;
      while (i < len) {
        const tc = code[i]!;
        if (tc === "\\") {
          chunk += code.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (tc === "`") {
          chunk += "`";
          i++;
          break;
        }
        if (tc === "$" && code[i + 1] === "{") {
          const endBrace = findMatchingDelimiter(code, i + 1, "{", "}");
          if (endBrace === -1) {
            chunk += code.slice(i);
            i = len;
            break;
          }
          const innerExpr = code.slice(i + 2, endBrace - 1);
          chunk += "${" + stripTypeScriptSyntax(innerExpr) + "}";
          i = endBrace;
          continue;
        }
        chunk += tc;
        i++;
      }
      out += chunk;
      prevChar = "`";
      prevWord = "";
      continue;
    }

    // 3. Comments
    if (ch === "/" && code[i + 1] === "/") {
      const nl = code.indexOf("\n", i);
      const end = nl === -1 ? len : nl + 1;
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const close = code.indexOf("*/", i + 2);
      const end = close === -1 ? len : close + 2;
      out += code.slice(i, end);
      i = end;
      continue;
    }

    // 4. Regex literals
    if (ch === "/" && canStartRegex(prevChar, prevWord)) {
      const end = scanRegex(code, i);
      out += code.slice(i, end);
      prevChar = "/";
      prevWord = "";
      i = end;
      continue;
    }

    // 5. Identifier-started constructs
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentPart(code[j]!)) j++;
      const word = code.slice(i, j);
      const prevBoundary = isAtStatementBoundary();
      const prevLineBoundary = isAtLineOrStatementStart();

      // 5a. Top-level `import ...` statements (when user pasted module imports)
      if (word === "import" && (prevBoundary || prevLineBoundary)) {
        const afterKw = skipWhitespace(code, j);
        // Ignore dynamic `import(...)` and `import.meta`
        if (code[afterKw] !== "(" && code[afterKw] !== ".") {
          let k = afterKw;
          while (k < len && code[k] !== ";" && code[k] !== "\n") {
            if (code[k] === '"' || code[k] === "'") {
              k = scanQuoted(code, k);
              continue;
            }
            k++;
          }
          if (code[k] === ";") k++;
          i = k;
          prevChar = ";";
          prevWord = "";
          continue;
        }
      }

      // 5b. `export` keyword at statement start
      if (word === "export" && (prevBoundary || prevLineBoundary)) {
        const afterExport = skipWhitespace(code, j);
        // `export type ...` or `export interface ...` handled when loop reaches `type`/`interface`
        // `export default` -> skip `export default`
        if (code.slice(afterExport).startsWith("default")) {
          const afterDefault = afterExport + "default".length;
          if (afterDefault >= len || !isIdentPart(code[afterDefault]!)) {
            i = skipWhitespace(code, afterDefault);
            continue;
          }
        }
        i = afterExport;
        continue;
      }

      // 5c. `interface Name<...> { ... }`
      if (word === "interface" && (prevBoundary || prevLineBoundary)) {
        let k = skipWhitespace(code, j);
        if (k < len && isIdentStart(code[k]!)) {
          while (k < len && isIdentPart(code[k]!)) k++;
          k = skipWhitespace(code, k);
          if (code[k] === "<") {
            const genEnd = tryMatchTypeGenerics(code, k);
            if (genEnd !== -1) k = skipWhitespace(code, genEnd);
          }
          // Skip `extends ...` up to `{`
          while (k < len && code[k] !== "{" && code[k] !== ";") k++;
          if (code[k] === "{") {
            const blockEnd = findMatchingDelimiter(code, k, "{", "}");
            if (blockEnd !== -1) {
              i = blockEnd;
              prevChar = "}";
              prevWord = "";
              continue;
            }
          }
        }
      }

      // 5d. `type Name<...> = ...;`
      if (word === "type" && (prevBoundary || prevLineBoundary)) {
        let k = skipWhitespace(code, j);
        if (k < len && isIdentStart(code[k]!)) {
          while (k < len && isIdentPart(code[k]!)) k++;
          k = skipWhitespace(code, k);
          if (code[k] === "<") {
            const genEnd = tryMatchTypeGenerics(code, k);
            if (genEnd !== -1) k = skipWhitespace(code, genEnd);
          }
          if (code[k] === "=") {
            const typeEnd = scanTypeAnnotationEnd(code, k + 1, "type_alias");
            i = typeEnd;
            prevChar = ";";
            prevWord = "";
            continue;
          }
        }
      }

      // 5e. `const|let|var <binding>[!]: <Type> [= ...]`
      if ((word === "const" || word === "let" || word === "var") && prevChar !== ".") {
        const k = skipWhitespace(code, j);
        let bindingEnd = -1;
        if (k < len && (code[k] === "{" || code[k] === "[")) {
          const close = code[k] === "{" ? "}" : "]";
          bindingEnd = findMatchingDelimiter(code, k, code[k]!, close);
        } else if (k < len && isIdentStart(code[k]!)) {
          let m = k + 1;
          while (m < len && isIdentPart(code[m]!)) m++;
          bindingEnd = m;
        }

        if (bindingEnd !== -1) {
          let afterBinding = skipWhitespace(code, bindingEnd);
          // Optional definite-assignment `!` (e.g. `let x!: string;`)
          let hasBang = false;
          if (code[afterBinding] === "!") {
            hasBang = true;
            afterBinding = skipWhitespace(code, afterBinding + 1);
          }

          if (code[afterBinding] === ":") {
            const typeEnd = scanTypeAnnotationEnd(code, afterBinding + 1, "var_decl");
            out += `${word}${code.slice(j, bindingEnd)}`;
            const nextCh = code[typeEnd];
            if (nextCh === "=") {
              out += " ";
            }
            i = typeEnd;
            prevChar = word[word.length - 1]!;
            prevWord = word;
            continue;
          } else if (hasBang) {
            out += `${word}${code.slice(j, bindingEnd)}`;
            i = afterBinding;
            prevChar = word[word.length - 1]!;
            prevWord = word;
            continue;
          }
        }
      }

      // 5f. `function [name][<...>](params)[: ReturnType] {`
      if (word === "function" && prevChar !== ".") {
        let k = skipWhitespace(code, j);
        let fnNameSlice = "";
        if (code[k] === "*") {
          fnNameSlice += "*";
          k = skipWhitespace(code, k + 1);
        }
        if (k < len && isIdentStart(code[k]!)) {
          const nameStart = k;
          while (k < len && isIdentPart(code[k]!)) k++;
          fnNameSlice += (fnNameSlice ? "" : " ") + code.slice(nameStart, k);
          k = skipWhitespace(code, k);
        }
        if (code[k] === "<") {
          const genEnd = tryMatchTypeGenerics(code, k);
          if (genEnd !== -1) k = skipWhitespace(code, genEnd);
        }
        if (code[k] === "(") {
          const parenEnd = findMatchingDelimiter(code, k, "(", ")");
          if (parenEnd !== -1) {
            const strippedParams = stripParamListTypes(code.slice(k + 1, parenEnd - 1));
            let afterParen = skipWhitespace(code, parenEnd);
            if (code[afterParen] === ":") {
              const retEnd = scanTypeAnnotationEnd(code, afterParen + 1, "return_type");
              afterParen = skipWhitespace(code, retEnd);
            }
            if (code[afterParen] === "{") {
              out += `function${fnNameSlice}(${strippedParams}) `;
              i = afterParen;
              prevChar = ")";
              prevWord = "";
              continue;
            }
          }
        }
      }

      // 5g. `as <Type>` and `satisfies <Type>`
      if (
        (word === "as" || word === "satisfies") &&
        prevChar &&
        prevChar !== "." &&
        (isIdentPart(prevChar) || prevChar === ")" || prevChar === "]" || prevChar === "}" || prevChar === '"' || prevChar === "'" || prevChar === "`")
      ) {
        const afterWord = skipWhitespace(code, j);
        // Must have whitespace after `as`/`satisfies`, and not be `as:` object property
        if (afterWord > j && code[afterWord] !== ":" && code[afterWord] !== "," && code[afterWord] !== ";" && code[afterWord] !== ")") {
          const nextCh = code[afterWord] ?? "";
          let nextIdent = "";
          if (isIdentStart(nextCh)) {
            let m = afterWord + 1;
            while (m < len && isIdentPart(code[m]!)) m++;
            nextIdent = code.slice(afterWord, m);
          }
          if (
            isIdentStart(nextCh) ||
            nextCh === "{" ||
            nextCh === "[" ||
            nextCh === "(" ||
            nextCh === '"' ||
            nextCh === "'" ||
            RESERVED_AS_OR_SATISFIES_FOLLOW.has(nextIdent)
          ) {
            const typeEnd = scanTypeAnnotationEnd(code, afterWord, "as_expr");
            // Trim trailing space before `as` if any
            if (out.endsWith(" ")) {
              out = out.slice(0, -1);
            }
            i = typeEnd;
            continue;
          }
        }
      }

      out += word;
      prevChar = word[word.length - 1]!;
      prevWord = word;
      i = j;
      continue;
    }

    // 6. Arrow function parameter list `(...): ReturnType =>` or `(...) =>`
    if (ch === "(") {
      const parenEnd = findMatchingDelimiter(code, i, "(", ")");
      if (parenEnd !== -1) {
        const afterParen = skipWhitespace(code, parenEnd);
        let retEnd = afterParen;
        let isArrow = false;

        if (code[afterParen] === ":") {
          const candidateRetEnd = scanTypeAnnotationEnd(code, afterParen + 1, "return_type");
          const afterRet = skipWhitespace(code, candidateRetEnd);
          if (code.slice(afterRet, afterRet + 2) === "=>") {
            retEnd = afterRet;
            isArrow = true;
          }
        } else if (code.slice(afterParen, afterParen + 2) === "=>") {
          isArrow = true;
        }

        if (isArrow) {
          const strippedParams = stripParamListTypes(code.slice(i + 1, parenEnd - 1));
          out += `(${strippedParams}) `;
          i = retEnd;
          prevChar = ")";
          prevWord = "";
          continue;
        }
      }
    }

    // 7. Generic arrow `<T>(...): R =>`
    if (ch === "<" && (prevChar === "" || "=(,:;[?!&|".includes(prevChar) || prevWord === "async" || prevWord === "return")) {
      const genEnd = tryMatchTypeGenerics(code, i);
      if (genEnd !== -1) {
        const afterGen = skipWhitespace(code, genEnd);
        if (code[afterGen] === "(") {
          const parenEnd = findMatchingDelimiter(code, afterGen, "(", ")");
          if (parenEnd !== -1) {
            const afterParen = skipWhitespace(code, parenEnd);
            let retEnd = afterParen;
            let isArrow = false;
            if (code[afterParen] === ":") {
              const candidateRetEnd = scanTypeAnnotationEnd(code, afterParen + 1, "return_type");
              const afterRet = skipWhitespace(code, candidateRetEnd);
              if (code.slice(afterRet, afterRet + 2) === "=>") {
                retEnd = afterRet;
                isArrow = true;
              }
            } else if (code.slice(afterParen, afterParen + 2) === "=>") {
              isArrow = true;
            }
            if (isArrow) {
              const strippedParams = stripParamListTypes(code.slice(afterGen + 1, parenEnd - 1));
              out += `(${strippedParams}) `;
              i = retEnd;
              prevChar = ")";
              prevWord = "";
              continue;
            }
          }
        }
      }
    }

    // 8. Postfix non-null assertion `!` (`x!.y`, `arr[i]!`, `fn()!`)
    if (
      ch === "!" &&
      code[i + 1] !== "=" &&
      (isIdentPart(prevChar) || prevChar === "]" || prevChar === ")") &&
      !STATEMENT_BOUNDARY_KEYWORDS.has(prevWord)
    ) {
      i++;
      continue;
    }

    out += ch;
    if (!/\s/.test(ch)) {
      prevChar = ch;
      prevWord = "";
    }
    i++;
  }

  return out;
}

export interface BrowserTranspileResult {
  jsCode: string;
  /** If the code defines a top-level function without a top-level return, its name and param info. */
  topLevelFunction?: {
    name: string;
    isDestructured: boolean;
    paramNames: string[];
  };
}

/**
 * Checks whether code has a top-level `return` statement (at brace depth 0).
 */
function hasTopLevelReturn(js: string): boolean {
  let i = 0;
  let braceDepth = 0;
  let prevChar = "";
  let prevWord = "";

  while (i < js.length) {
    const ch = js[i]!;
    if (ch === '"' || ch === "'") {
      i = scanQuoted(js, i);
      prevChar = ch;
      prevWord = "";
      continue;
    }
    if (ch === "`") {
      i = scanTemplateEnd(js, i);
      prevChar = "`";
      prevWord = "";
      continue;
    }
    if (ch === "/" && js[i + 1] === "/") {
      const nl = js.indexOf("\n", i);
      i = nl === -1 ? js.length : nl + 1;
      continue;
    }
    if (ch === "/" && js[i + 1] === "*") {
      const end = js.indexOf("*/", i + 2);
      i = end === -1 ? js.length : end + 2;
      continue;
    }
    if (ch === "/" && canStartRegex(prevChar, prevWord)) {
      i = scanRegex(js, i);
      prevChar = "/";
      prevWord = "";
      continue;
    }
    if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < js.length && isIdentPart(js[j]!)) j++;
      const word = js.slice(i, j);
      if (word === "return" && braceDepth === 0 && prevChar !== ".") {
        return true;
      }
      prevWord = word;
      prevChar = word[word.length - 1]!;
      i = j;
      continue;
    }
    if (!/\s/.test(ch)) {
      prevChar = ch;
      prevWord = "";
    }
    i++;
  }
  return false;
}

/**
 * Finds the first top-level function declaration (or one matching `preferredName`)
 * in transpiled JavaScript code.
 */
function findTopLevelFunctionDecl(
  js: string,
  preferredName?: string,
): BrowserTranspileResult["topLevelFunction"] | undefined {
  let i = 0;
  let braceDepth = 0;
  let prevChar = "";
  let prevWord = "";
  const candidates: NonNullable<BrowserTranspileResult["topLevelFunction"]>[] = [];

  while (i < js.length) {
    const ch = js[i]!;
    if (ch === '"' || ch === "'") {
      i = scanQuoted(js, i);
      prevChar = ch;
      prevWord = "";
      continue;
    }
    if (ch === "`") {
      i = scanTemplateEnd(js, i);
      prevChar = "`";
      prevWord = "";
      continue;
    }
    if (ch === "/" && js[i + 1] === "/") {
      const nl = js.indexOf("\n", i);
      i = nl === -1 ? js.length : nl + 1;
      continue;
    }
    if (ch === "/" && js[i + 1] === "*") {
      const end = js.indexOf("*/", i + 2);
      i = end === -1 ? js.length : end + 2;
      continue;
    }
    if (ch === "/" && canStartRegex(prevChar, prevWord)) {
      i = scanRegex(js, i);
      prevChar = "/";
      prevWord = "";
      continue;
    }
    if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < js.length && isIdentPart(js[j]!)) j++;
      const word = js.slice(i, j);
      if (word === "function" && braceDepth === 0 && prevChar !== ".") {
        let k = skipWhitespace(js, j);
        if (js[k] === "*") k = skipWhitespace(js, k + 1);
        if (k < js.length && isIdentStart(js[k]!)) {
          const nameStart = k;
          while (k < js.length && isIdentPart(js[k]!)) k++;
          const fnName = js.slice(nameStart, k);
          k = skipWhitespace(js, k);
          if (js[k] === "(") {
            const parenEnd = findMatchingDelimiter(js, k, "(", ")");
            if (parenEnd !== -1) {
              const rawParams = js.slice(k + 1, parenEnd - 1).trim();
              const isDestructured = rawParams.startsWith("{");
              const paramNames = isDestructured || !rawParams
                ? []
                : rawParams
                    .split(",")
                    .map((p) => p.trim().split("=")[0]?.trim() ?? "")
                    .filter((p) => isIdentStart(p[0] ?? ""));
              candidates.push({ name: fnName, isDestructured, paramNames });
            }
          }
        }
      }
      prevWord = word;
      prevChar = word[word.length - 1]!;
      i = j;
      continue;
    }
    if (!/\s/.test(ch)) {
      prevChar = ch;
      prevWord = "";
    }
    i++;
  }

  if (candidates.length === 0) return undefined;
  if (preferredName) {
    const match = candidates.find((c) => c.name === preferredName);
    if (match) return match;
  }
  return candidates[0];
}

const VALID_JS_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const JS_RESERVED_KEYWORDS = new Set([
  "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "enum", "export", "extends", "false", "finally", "for",
  "function", "if", "import", "in", "instanceof", "new", "null", "return", "super",
  "switch", "this", "throw", "true", "try", "typeof", "var", "void", "while",
  "with", "await", "yield", "let", "static", "implements", "interface", "package",
  "private", "protected", "public", "arguments", "eval",
]);

/** Checks if a name is a safe JavaScript parameter/destructuring identifier. */
export function isSafeJsIdentifier(name: string, disallowVarName = "__inputs__"): boolean {
  return name !== disallowVarName && VALID_JS_IDENT_RE.test(name) && !JS_RESERVED_KEYWORDS.has(name);
}

/**
 * Strips TypeScript syntax from transformer code so it can execute inside
 * an in-browser `AsyncFunction` sandbox.
 */
export function transpileTypeScriptForBrowser(
  code: string,
  preferredFunctionName?: string,
): BrowserTranspileResult {
  const jsCode = stripTypeScriptSyntax(code);
  const topLevelFunction = hasTopLevelReturn(jsCode)
    ? undefined
    : findTopLevelFunctionDecl(jsCode, preferredFunctionName);

  return { jsCode, topLevelFunction };
}

/**
 * Transpiles a TypeScript expression (e.g. an inline reducer arrow function)
 * for safe embedding inside `(...)`.
 */
export function transpileTypeScriptExpression(code: string): string {
  return stripTypeScriptSyntax(code).trim().replace(/;+\s*$/, "");
}

/**
 * Builds an executable JavaScript function body for transformer code,
 * supporting both inner body statements (with input destructuring) and
 * full top-level function declarations.
 */
export function buildTranspiledTransformerBody(options: {
  code: string;
  functionName?: string;
  inputsVarName?: string;
  inputKeys: string[];
  awaitCall?: boolean;
}): string {
  const {
    code,
    functionName,
    inputsVarName = "__inputs__",
    inputKeys,
    awaitCall = true,
  } = options;

  const { jsCode, topLevelFunction } = transpileTypeScriptForBrowser(code, functionName);
  const safeInputNames = inputKeys.filter((k) => isSafeJsIdentifier(k, inputsVarName));

  if (topLevelFunction) {
    const inputSet = new Set(safeInputNames);
    const canPassPositional =
      !topLevelFunction.isDestructured &&
      topLevelFunction.paramNames.length > 0 &&
      topLevelFunction.paramNames.every((p) => inputSet.has(p));

    const callArgs = canPassPositional
      ? topLevelFunction.paramNames.map((p) => `${inputsVarName}[${JSON.stringify(p)}]`).join(", ")
      : inputsVarName;
    const callPrefix = awaitCall ? "return await " : "return ";
    return `${jsCode}\n${callPrefix}${topLevelFunction.name}(${callArgs});`;
  }

  const lines: string[] = [];
  if (safeInputNames.length > 0) {
    lines.push(`const { ${safeInputNames.join(", ")} } = ${inputsVarName} ?? {};`);
  }
  lines.push(jsCode);
  return lines.join("\n");
}
