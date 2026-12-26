/** refactor helper script: detects code smells and suggests matching refactoring techniques. */
import { collectFiles, displayPath, isTestFile, runCli, table } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
const LIMITS = { functionLines: 40, params: 4, classMethods: 20, classFields: 15, duplicateTokens: 40 };
const KEYWORDS = new Set(
  ('async await break case catch class const continue default delete do else export extends false finally for function if '
    + 'import in instanceof let new null of return super switch this throw true try typeof undefined var void while yield').split(' '),
);

/** Smell → remedies. Add your team's own techniques here. */
const CATALOG = {
  'Duplicated code': ['Extract Function', 'Pull Up Method', 'Form Template Method'],
  'Long function': ['Extract Function', 'Replace Temp with Query', 'Decompose Conditional', 'Extract a custom hook / child component (React)'],
  'Long parameter list': ['Introduce Parameter Object (an object argument + destructuring)', 'Preserve Whole Object', 'Remove Flag Argument'],
  'Large class': ['Extract Class', 'Extract Module (into stateless functions)', 'Replace Subclass with Delegate'],
};

const label = (src, node) => `${displayPath(src.path)}:${node.line} ${node.owner ? `${node.owner}.` : ''}${node.name ?? '(anonymous)'}`;

/** A string representing the body's structure, ignoring differences in variable names and literals. Property names are kept. */
function fingerprint(src, fn) {
  const tokens = src.code.slice(fn.bodyStart, fn.bodyEnd).match(/[A-Za-z_$][\w$]*|\d[\w.]*|\.\.\.|["'`]|[^\s\w]/g) ?? [];
  if (tokens.length < LIMITS.duplicateTokens) return null;
  return tokens
    .map((token, i) => {
      if (/^\d/.test(token)) return 'N';
      if (/^[A-Za-z_$]/.test(token) && !KEYWORDS.has(token) && tokens[i - 1] !== '.') return '_';
      return token;
    })
    .join(' ');
}

function duplicates(sources) {
  const buckets = new Map();
  for (const src of sources) {
    for (const fn of src.functions) {
      const key = fingerprint(src, fn);
      if (key) buckets.set(key, [...(buckets.get(key) ?? []), { src, fn }]);
    }
  }
  const groups = [...buckets.values()].filter((group) => group.length > 1);
  const reported = new Set(groups.flat().map(({ fn }) => fn));
  return groups
    .filter(([{ fn }]) => !reported.has(fn.parent)) // If the outer function is a duplicate, the inner one obviously is too
    .map(([first, ...rest]) => ({
      kind: 'Duplicated code',
      location: label(first.src, first.fn),
      detail: `Same structure as: ${rest.map(({ src, fn }) => label(src, fn)).join(', ')}`,
    }));
}

function smellsIn(src) {
  const smells = [];
  for (const fn of src.functions) {
    const lines = fn.endLine - fn.line + 1;
    if (lines > LIMITS.functionLines && !isTestFile(src.path)) smells.push({ kind: 'Long function', location: label(src, fn), detail: `${lines} lines` });
    if (fn.params.length > LIMITS.params) {
      smells.push({ kind: 'Long parameter list', location: label(src, fn), detail: `${fn.params.length} parameters: ${fn.params.map((p) => p.name).join(', ')}` });
    }
  }
  for (const cls of src.classes) {
    const methods = src.functions.filter((fn) => fn.owner === cls.name && fn.start > cls.bodyStart && fn.start < cls.bodyEnd);
    const assigned = [...src.code.slice(cls.bodyStart, cls.bodyEnd).matchAll(/\bthis\.(#?[\w$]+)\s*=(?!=)/g)].map((m) => m[1]);
    const fields = new Set([...cls.fields, ...assigned]);
    if (methods.length > LIMITS.classMethods || fields.size > LIMITS.classFields) {
      smells.push({ kind: 'Large class', location: label(src, cls), detail: `${methods.length} methods / ${fields.size} fields` });
    }
  }
  return smells;
}

runCli(
  { description: 'Prints code smells and candidate techniques.', usage: 'refactor-scan.mjs [path ...]', version: VERSION, maxPositionals: Infinity },
  ({ positionals }) => {
    const sources = (positionals.length > 0 ? positionals : ['.']).flatMap((target) => collectFiles(target)).map(JsSource.load);
    const smells = [...duplicates(sources), ...sources.flatMap(smellsIn)];
    console.log(smells.length === 0
      ? 'No smells found.'
      : table(['Smell', 'Location', 'Details', 'Candidate techniques'], smells.map((s) => [s.kind, s.location, s.detail, CATALOG[s.kind].join(' / ')])));
  },
);
