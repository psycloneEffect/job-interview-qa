/** type-strengthen helper script: audits weak TypeScript types, missing JSDoc types in JavaScript, and tsconfig settings. */
import { existsSync } from 'node:fs';
import { collectFiles, displayPath, isTestFile, readText, runCli, table } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
const RECOMMENDED = ['strict', 'noUncheckedIndexedAccess', 'noImplicitOverride', 'exactOptionalPropertyTypes', 'noFallthroughCasesInSwitch'];
const isTypeScript = (file) => /\.[cm]?tsx?$/.test(file);

const onCode = (regex) => (src) => [...src.code.matchAll(regex)].map((m) => m.index);
const onComments = (regex) => (src) =>
  src.comments.flatMap((comment) => [...comment.text.matchAll(regex)].map((m) => comment.start + m.index));

const TS_RULES = [
  { id: 'TS001', advice: 'Use unknown + a type guard, or generics', find: onCode(/:\s*any\b|<any>|\bany\[\]|\b(?:Array|Promise|Set)<any>|\bRecord<[^,<>]+,\s*any>/g) },
  { id: 'TS002', advice: 'A type assertion bypasses checking. Use a type-guard function (x is T) or satisfies', find: onCode(/\bas\s+any\b|\bas\s+unknown\s+as\b/g) },
  { id: 'TS003', advice: 'Change to @ts-expect-error with a comment giving the reason, and fix the underlying type', find: onComments(/@ts-(?:ignore|nocheck)/g) },
  { id: 'TS004', advice: 'Non-null assertion. Narrow with an early return or optional chaining', find: onCode(/(?<=[\w$)\]])!(?=[.[(;,)\s])(?!\s*=)/g) },
  {
    id: 'TS005', advice: 'Declare the return type of exported functions (prevents unintended changes to the public interface)',
    find: (src) => src.functions.filter((fn) => fn.exported && !fn.returnType).map((fn) => fn.declStart),
  },
];

const JS_RULES = [
  { id: 'JS001', advice: 'Use a concrete type or @template ({*} {any} {Function} {Object} are not checked)', find: onComments(/\{\s*(?:\*|any|Function|Object)\s*\}/g) },
  {
    id: 'JS002', advice: 'Add JSDoc @param / @returns types to exported functions',
    find: (src) => src.functions
      .filter((fn) => fn.exported && (fn.params.some((p) => !p.type) || (src.returnsValue(fn) && !fn.returnType)))
      .map((fn) => fn.declStart),
  },
  { id: 'JS003', advice: 'Change to @ts-expect-error with a comment giving the reason', find: onComments(/@ts-(?:ignore|nocheck)/g) },
];

/** Parses JSONC after removing comments and trailing commas. String contents are left alone. */
function parseJsonc(file) {
  const text = readText(file);
  const src = new JsSource(file, text);
  const chars = text.split('');
  for (const { start, end } of src.comments) for (let i = start; i < end; i++) chars[i] = ' ';
  for (const m of src.code.matchAll(/,(?=\s*[}\]])/g)) chars[m.index] = ' ';
  return JSON.parse(chars.join(''));
}

function auditConfig(file, hasJavaScript) {
  if (!existsSync(file)) {
    return [`${file} not found. Even a JavaScript-only project can be type-checked with a jsconfig.json / tsconfig.json that enables checkJs`];
  }
  let config;
  try {
    config = parseJsonc(file);
  } catch (error) {
    return [`Could not parse ${file}: ${error.message}`];
  }
  const options = config.compilerOptions ?? {};
  const messages = RECOMMENDED.filter((key) => options[key] !== true).map((key) =>
    options[key] === false
      ? `\`${key}\` is false (recommended: true)`
      : `\`${key}\` is not set (the default differs between TypeScript versions, so setting true explicitly is recommended)`);
  if (hasJavaScript && options.checkJs !== true) messages.push('`checkJs` is not enabled (JSDoc types in .js files are not checked; use `// @ts-check` per file)');
  if (config.extends) messages.push(`The contents of \`extends\` (${[config.extends].flat().join(', ')}) were not checked. Ignore this if the base config already sets them`);
  return messages;
}

runCli(
  {
    description: 'Audits weak TypeScript types, missing JSDoc types in JavaScript, and tsconfig / jsconfig settings.',
    usage: 'type-strengthen.mjs [path] [--tsconfig tsconfig.json]',
    version: VERSION,
    options: { tsconfig: { type: 'string' } },
    maxPositionals: 1,
  },
  ({ values, positionals: [target = '.'] }) => {
    const files = collectFiles(target).filter((file) => !isTestFile(file));
    const config = values.tsconfig ?? (!existsSync('tsconfig.json') && existsSync('jsconfig.json') ? 'jsconfig.json' : 'tsconfig.json');
    const audit = auditConfig(config, files.some((file) => !isTypeScript(file)));
    const rows = files.flatMap((file) => {
      const src = JsSource.load(file);
      const lines = src.text.split('\n');
      return (isTypeScript(file) ? TS_RULES : JS_RULES)
        .flatMap((rule) => rule.find(src).map((at) => ({ rule, line: src.lineAt(at) })))
        .sort((a, b) => a.line - b.line)
        .map(({ rule, line }) => [`${displayPath(file)}:${line}`, rule.id, `\`${lines[line - 1].trim().slice(0, 80)}\``, rule.advice]);
    });
    console.log(`## ${config} audit\n${audit.map((message) => `- ${message}`).join('\n') || '- No problems'}`);
    console.log(`\n## Weak types\n${rows.length > 0 ? table(['Location', 'Rule', 'Code', 'Approach'], rows) : 'None'}`);
    console.error(`${rows.length} in total`);
  },
);
