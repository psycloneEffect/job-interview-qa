/** edge-case-finder helper script: lists boundary and invalid values for each parameter from type annotations, JSDoc and default values. */
import { oneOf, runCli, table } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';

/** Type-name test → [category, case, JavaScript expression]. Add custom types (Money and the like) here. */
const PROVIDERS = [
  {
    test: /^(number|Number|int|integer|float)$/,
    cases: [
      ['boundary', 'zero', '0'],
      ['boundary', '1', '1'],
      ['boundary', 'negative', '-1'],
      ['boundary', 'safe integer limit', 'Number.MAX_SAFE_INTEGER'],
      ['boundary', 'past the safe integer limit (loses precision)', 'Number.MAX_SAFE_INTEGER + 1'],
      ['special', 'NaN (not === to itself)', 'NaN'],
      ['special', 'infinity', 'Infinity'],
      ['special', 'negative zero', '-0'],
      ['special', 'rounding error', '0.1 + 0.2'],
      ['invalid', 'numeric string (from a form or URL)', "'1'"],
    ],
  },
  {
    test: /^(bigint|BigInt)$/,
    cases: [['boundary', 'zero', '0n'], ['boundary', 'negative', '-1n'], ['boundary', 'beyond 64 bits', '2n ** 64n'], ['invalid', 'a number mixed in (TypeError in arithmetic)', '1']],
  },
  {
    test: /^(string|String)$/,
    cases: [
      ['boundary', 'empty string (falsy)', "''"],
      ['invalid', 'whitespace only', "'   '"],
      ['special', 'multibyte', "'日本語'"],
      ['special', 'emoji (length 8, looks like 1 character)', "'👨‍👩‍👧'"],
      ['special', 'combining characters (normalization changes equality)', "'é'.normalize('NFD')"],
      ['boundary', 'very long string', "'a'.repeat(10_000)"],
      ['invalid', 'control character', "'a\\u0000b'"],
      ['invalid', 'dangerous as an object key', "'__proto__'"],
      ['invalid', 'injection string', '"\' OR 1=1 --"'],
    ],
  },
  { test: /^(boolean|Boolean)$/, cases: [['boundary', 'true', 'true'], ['boundary', 'false', 'false'], ['invalid', 'the string false (truthy)', "'false'"]] },
  {
    test: /^(Array|ReadonlyArray|array|Iterable)\b|\[\]$|^(?:readonly\s*)?\[/,
    cases: [
      ['boundary', 'empty (reduce throws without an initial value)', '[]'],
      ['boundary', 'one element', '[x]'],
      ['special', 'duplicate elements', '[x, x]'],
      ['special', 'undefined element', '[undefined]'],
      ['boundary', 'many elements (spread arguments overflow the stack)', 'Array.from({ length: 200_000 }, () => x)'],
      ['special', 'frozen (detects mutation)', 'Object.freeze([x])'],
    ],
  },
  { test: /^(Map|Set|WeakMap|WeakSet|ReadonlyMap|ReadonlySet)\b/, cases: [['boundary', 'empty', 'new $1()']] },
  {
    test: /^Date$/,
    cases: [
      ['invalid', 'invalid date', 'new Date(NaN)'],
      ['boundary', 'epoch', 'new Date(0)'],
      ['boundary', 'leap day', "new Date('2028-02-29T00:00:00Z')"],
      ['special', 'a time whose date differs between UTC and local time', "new Date('2026-12-31T15:00:00Z')"],
    ],
  },
  {
    test: /^(object|Object|Record|Partial|\{)/,
    cases: [
      ['boundary', 'empty object', '{}'],
      ['invalid', 'missing required property', '{ /* leave out one required key */ }'],
      ['special', 'property explicitly undefined', '{ key: undefined }'],
      ['special', 'no prototype', 'Object.create(null)'],
      ['special', 'frozen (detects mutation)', 'Object.freeze({ /* valid value */ })'],
    ],
  },
  {
    test: /=>|^(Function|function)\b/,
    cases: [['invalid', 'throws', "() => { throw new Error('x'); }"], ['special', 'returns a Promise', 'async () => {}'], ['special', 'returns nothing', '() => {}']],
  },
];

/** Splits a type at top-level |. */
function splitUnion(type) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of type) {
    if ('([{<'.includes(ch)) depth++;
    if (')]}'.includes(ch) || (ch === '>' && !current.endsWith('='))) depth--;
    if (ch === '|' && depth === 0) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  return [...parts, current.trim()].filter(Boolean);
}

function casesFor(param) {
  const type = (param.rest ? 'Array' : (param.type ?? '')).replace(/^\?/, 'null | ');
  const union = splitUnion(type);
  const cases = [];
  if (param.optional || union.includes('undefined')) cases.push(['special', 'omitted / undefined', 'undefined']);
  if (union.includes('null')) cases.push(['special', 'null', 'null']);
  const literals = union.filter((t) => /^(["'`].*["'`]|-?\d[\d.]*)$/.test(t));
  cases.push(...literals.map((literal) => ['boundary', `choice ${literal}`, literal]));
  if (literals.length > 0) cases.push(['invalid', 'value outside the choices', "'__unknown__'"]);
  for (const t of union.filter((u) => !literals.includes(u) && !/^(undefined|null|void)$/.test(u))) {
    const provider = PROVIDERS.find((p) => p.test.test(t));
    cases.push(...(provider
      ? provider.cases.map(([category, label, value]) => [category, label, value.replace('$1', /^\w+/.exec(t)?.[0] ?? '')])
      : [['invalid', `type ${t}: consider manually`, "TODO('value')"]]));
  }
  if (type === '') cases.push(['invalid', 'type unknown: infer the type from the implementation', "TODO('value')"]);
  if (param.pattern && !param.optional) cases.push(['invalid', 'argument omitted entirely (TypeError when destructuring)', 'undefined']);
  return cases;
}

function renderEach(param, cases) {
  const rows = cases.map(([, label, value]) => `  [${JSON.stringify(label)}, ${value}],`).join('\n');
  const name = param.pattern ? 'options' : param.name;
  return `it.each([\n${rows}\n])('${name}: %s', (_label, ${name}) => {\n  // TODO: expected behavior\n});`;
}

runCli(
  {
    description: 'Lists boundary and invalid values for each function parameter. --format each outputs it.each form.',
    usage: 'edge-case-finder.mjs <file> [function name] [--format table|each]',
    version: VERSION,
    options: { format: { type: 'string', default: 'table' } },
    minPositionals: 1,
    maxPositionals: 2,
  },
  ({ values, positionals: [file, only] }) => {
    const format = oneOf('format', values.format, ['table', 'each']);
    const named = JsSource.load(file).functions.filter((fn) => fn.name);
    const targets = only ? named.filter((fn) => fn.name === only) : named.filter((fn) => !fn.parent);
    if (targets.length === 0) {
      console.error(only ? `Function ${only} not found.` : 'No functions found.');
      return 1;
    }
    for (const fn of targets) {
      console.log(`\n## ${fn.owner ? `${fn.owner}.` : ''}${fn.name} (L${fn.line})`);
      if (fn.params.length === 0) console.log('\nNo parameters. Consider cases that come from state and external dependencies.');
      for (const param of fn.params) {
        const cases = casesFor(param);
        console.log(`\n### Parameter \`${param.name}\`${param.type ? `: \`${param.type}\`` : ''}\n`);
        console.log(format === 'each'
          ? renderEach(param, cases)
          : table(['Category', 'Case', 'Value'], cases.map(([category, label, value]) => [category, label, `\`${value}\``])));
      }
    }
    return 0;
  },
);
