/** code-review helper script: statically scans JS/TS and prints the mechanically detectable findings as Markdown. */
import { collectFiles, displayPath, isTestFile, runCli, table } from '../../_shared/cli.mjs';
import { JsSource, SECRET_PATTERN } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
const MAX_FUNCTION_LINES = 50;
const MAX_NESTING = 4;
const SEVERITIES = ['High', 'Medium', 'Low'];

/** A rule that reports each regex match in the code as a finding. */
const onCode = (regex, message) => (src) => [...src.code.matchAll(regex)].map((m) => ({ at: m.index, message }));

function longFunctions(src) {
  if (isTestFile(src.path)) return []; // describe callbacks are naturally long
  return src.functions
    .map((fn) => ({ fn, lines: fn.endLine - fn.line + 1 }))
    .filter(({ lines }) => lines > MAX_FUNCTION_LINES)
    .map(({ fn, lines }) => ({
      at: fn.start,
      message: `Function \`${fn.name ?? '(anonymous)'}\` is ${lines} lines (limit ${MAX_FUNCTION_LINES}). Consider splitting it`,
    }));
}

function deepNesting(src) {
  const scopes = new Set([...src.functions, ...src.classes].map((node) => node.bodyStart));
  const found = [];
  const stack = [];
  for (const { index } of src.code.matchAll(/\{/g)) {
    while (stack.length > 0 && stack.at(-1).end < index) stack.pop();
    const outer = stack.at(-1)?.depth ?? 0;
    const head = src.code.slice(Math.max(0, index - 40), index);
    const isControl = /(?:\)|\b(?:else|try|finally|do|catch))\s*$/.test(head);
    const depth = scopes.has(index) ? 0 : outer + (isControl ? 1 : 0);
    if (isControl && depth === MAX_NESTING + 1) {
      found.push({ at: index, message: `Nesting is ${depth} levels deep (limit ${MAX_NESTING}). Consider early returns` });
    }
    stack.push({ end: src.closeOf(index), depth });
  }
  return found;
}

function emptyCatches(src) {
  const found = [];
  for (const m of src.code.matchAll(/\bcatch\s*(?:\([^()]*\)\s*)?\{/g)) {
    const open = m.index + m[0].length - 1;
    // An empty catch with a comment giving the reason is treated as intentional
    if (src.text.slice(open + 1, src.closeOf(open)).trim() === '') {
      found.push({ at: m.index, message: 'Empty catch swallows the exception. Handle it, or leave a comment explaining why' });
    }
  }
  for (const m of src.code.matchAll(/\.catch\s*\(\s*\([^()]*\)\s*=>\s*\{\s*\}\s*\)/g)) {
    if (!src.text.slice(m.index, m.index + m[0].length).includes('/*')) {
      found.push({ at: m.index + 1, message: 'An empty .catch() swallows the Promise rejection' });
    }
  }
  return found;
}

function looseEquality(src) {
  return [...src.code.matchAll(/(?<![=!<>])[=!]=(?!=)/g)]
    .filter((m) => {
      const right = src.code.slice(m.index + 2, m.index + 14);
      const left = src.code.slice(Math.max(0, m.index - 12), m.index);
      return !/^\s*null\b/.test(right) && !/\bnull\s*$/.test(left); // == null is an idiom
    })
    .map((m) => ({ at: m.index, message: `\`${m[0]}\` involves implicit type coercion. Use \`${m[0]}=\`` }));
}

function nestedLoops(src) {
  return src.loops.flatMap((outer) => {
    const inner = src.loops.find((loop) => loop.start >= outer.bodyStart && loop.start < outer.bodyEnd);
    return inner ? [{ at: inner.start, message: 'Nested loop. Consider making it O(n) with a Map / Set' }] : [];
  });
}

const RULES = [
  { id: 'CR001', category: 'Readability', severity: 'Medium', check: longFunctions },
  { id: 'CR002', category: 'Readability', severity: 'Low', check: deepNesting },
  {
    id: 'CR003', category: 'Security', severity: 'High',
    check: (src) => [...src.matches(SECRET_PATTERN)].map((m) => ({
      at: m.index, message: 'Possible hard-coded secret. Move it to an environment variable or a secret manager',
    })),
  },
  { id: 'CR004', category: 'Performance', severity: 'Low', check: nestedLoops },
  { id: 'CR005', category: 'Correctness', severity: 'Medium', check: emptyCatches },
  { id: 'CR006', category: 'Correctness', severity: 'Low', check: looseEquality },
  {
    id: 'CR007', category: 'Readability', severity: 'Low',
    check: onCode(/(?<![.\w$])var\s+[\w$[{]/g, '`var` is function-scoped and hoisted. Use const / let'),
  },
  {
    id: 'CR008', category: 'Correctness', severity: 'Medium',
    check: onCode(/(?<=\.)forEach\s*\(\s*async\b/g, "forEach doesn't wait for async callbacks. Use for...of or Promise.all"),
  },
  {
    id: 'CR009', category: 'Readability', severity: 'Medium',
    check: onCode(/(?<![.\w$])debugger\b(?=\s*(?:;|\n|$))/g, 'A debugger statement was left in'),
  },
];

runCli(
  {
    description: 'Prints readability, correctness, security and performance findings for JS/TS. Exits with code 1 if any finding is High.',
    usage: 'review.mjs [path ...]',
    version: VERSION,
    maxPositionals: Infinity,
  },
  ({ positionals }) => {
    const files = (positionals.length > 0 ? positionals : ['.']).flatMap((target) => collectFiles(target));
    const findings = files.flatMap((file) => {
      const src = JsSource.load(file);
      return RULES.flatMap((rule) => rule.check(src).map((f) => ({ ...rule, ...f, file, line: src.lineAt(f.at) })));
    });
    if (findings.length === 0) {
      console.log('No mechanically detectable findings.');
      return 0;
    }
    findings.sort((a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.file.localeCompare(b.file) || a.line - b.line);
    console.log(table(
      ['Severity', 'Aspect', 'Location', 'Rule', 'Finding'],
      findings.map((f) => [f.severity, f.category, `${displayPath(f.file)}:${f.line}`, f.id, f.message]),
    ));
    return findings.some((f) => f.severity === 'High') ? 1 : 0;
  },
);
