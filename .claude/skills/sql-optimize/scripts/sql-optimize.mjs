/** sql-optimize helper script: reports anti-patterns and candidate indexes from SQL files and SQL inside JS/TS. */
import path from 'node:path';
import { JS_EXTENSIONS, collectFiles, displayPath, oneOf, readText, runCli, table } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
const CLAUSE_END = String.raw`(?=\bGROUP\s+BY\b|\bORDER\s+BY\b|\bLIMIT\b|\bHAVING\b|\bUNION\b|\bOFFSET\b|\bRETURNING\b|$)`;
const COLUMN = String.raw`(?:\w+\.)?(\w+)`;
const KEYWORDS = new Set(['NOT', 'AND', 'OR', 'WHERE', 'IS', 'NULL', 'EXISTS', 'SELECT', 'BETWEEN', 'LIKE']);

const unique = (names) => [...new Set(names)].filter((name) => !KEYWORDS.has(name.toUpperCase()));
const columnsBefore = (operators, where) =>
  unique([...where.matchAll(new RegExp(`${COLUMN}\\s*(?:${operators})`, 'gi'))].map((m) => m[1]));

/** Extracts the clauses needed for the checks from one SQL statement. */
function parseStatement(text, where) {
  const sql = text.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim();
  const whereClause = new RegExp(`\\bWHERE\\b(.*?)${CLAUSE_END}`, 'i').exec(sql)?.[1] ?? '';
  const equality = columnsBefore(String.raw`=|\bIN\b`, whereClause);
  const range = columnsBefore(String.raw`<=|>=|<|>|\bBETWEEN\b|\bLIKE\s+'[^%]`, whereClause).filter((c) => !equality.includes(c));
  const orderBy = /\bORDER\s+BY\s+(.*?)(?=\bLIMIT\b|\bOFFSET\b|$)/i.exec(sql)?.[1] ?? '';
  return {
    sql,
    location: where,
    whereClause,
    table: /\b(?:FROM|UPDATE)\s+([\w.]+)/i.exec(sql)?.[1] ?? null,
    equality,
    range,
    order: orderBy.split(',').map((c) => /^\s*(?:\w+\.)?(\w+)/.exec(c)?.[1]).filter(Boolean),
  };
}

/** Splits into statements, ignoring ; inside quotes and comments. */
function splitSql(text, file) {
  const statements = [];
  let buffer = '';
  let quote = null;
  let start = 0; // The statement's first character (not counting leading comments and whitespace)
  const flush = () => {
    if (/\b(?:SELECT|UPDATE|DELETE)\b/i.test(buffer.replace(/--[^\n]*/g, ''))) {
      statements.push(parseStatement(buffer, `${file}:${text.slice(0, start).split('\n').length}`));
    }
    buffer = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!quote && text.startsWith('--', i)) {
      const end = text.indexOf('\n', i);
      i = (end < 0 ? text.length : end) - 1;
    } else if (!quote && text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      buffer += ' ';
      i = end < 0 ? text.length : end + 1;
    } else if (ch === ';' && !quote) {
      flush();
    } else {
      if ((ch === "'" || ch === '"') && (!quote || quote === ch)) quote = quote ? null : ch;
      if (buffer.trim() === '') start = i;
      buffer += ch;
    }
  }
  flush();
  return statements;
}

/** String and template literals that look like SQL statements. ${...} is replaced with a placeholder. */
function sqlInSource(file) {
  const src = JsSource.load(file);
  return src.literals.flatMap(({ start, end }) => {
    let sql = '';
    for (let i = start + 1; i < end - 1; i++) {
      if (src.code[i] === '$' && src.code[i + 1] === '{') {
        sql += ':param';
        i = src.closeOf(i + 1);
      } else {
        sql += src.text[i];
      }
    }
    const isSql = /^\s*(?:WITH\b[\s\S]*)?(?:SELECT\b[\s\S]+\bFROM|UPDATE\b[\s\S]+\bSET|DELETE\s+FROM)\b/i.test(sql);
    return isSql ? [parseStatement(sql, `${displayPath(file)}:${src.lineAt(start)}`)] : [];
  });
}

const pattern = (regex, target = 'sql') => (stmt) => regex.test(stmt[target]);
const offsetOf = (stmt) => {
  const m = /\bOFFSET\s+(\d+)|\bLIMIT\s+(\d+)\s*,/i.exec(stmt.sql);
  return Number(m?.[1] ?? m?.[2] ?? 0);
};

const RULES = [
  { id: 'SQ001', test: pattern(/\bSELECT\s+(?:DISTINCT\s+)?\*/i), problem: 'SELECT * fetches unneeded columns', fix: 'List the columns you need (this also opens the door to covering indexes)' },
  { id: 'SQ002', test: pattern(/\bLIKE\s+'%/i), problem: 'A leading-wildcard LIKE cannot use a B-tree index', fix: 'Consider full-text search / pg_trgm (GIN) / a search engine' },
  {
    id: 'SQ003', test: pattern(/\b(?:LOWER|UPPER|DATE|YEAR|MONTH|SUBSTR(?:ING)?|CAST|COALESCE|TRIM)\s*\(\s*\w+/i, 'whereClause'),
    problem: 'A function is applied to a column in WHERE (the index is not used)', fix: 'Rewrite it as a range condition on the bare column, or create an expression index',
  },
  { id: 'SQ004', test: pattern(/\bNOT\s+IN\s*\(\s*SELECT\b/i), problem: 'NOT IN (subquery) returns nothing if a NULL appears, and performs poorly', fix: 'Use NOT EXISTS or LEFT JOIN ... IS NULL' },
  { id: 'SQ005', test: (stmt) => offsetOf(stmt) >= 1000, problem: 'A large OFFSET still scans the skipped rows', fix: 'Use keyset pagination (WHERE id > :last_id ORDER BY id LIMIT n)' },
  {
    id: 'SQ006',
    test: (stmt) => /\bOR\b/i.test(stmt.whereClause) && new Set([...stmt.equality, ...stmt.range, ...columnsBefore(String.raw`\bLIKE\b`, stmt.whereClause)]).size > 1,
    problem: 'OR across conditions on several columns makes indexes hard to use', fix: 'Split into UNION ALL, or index each column and check for Bitmap / Index Merge in the plan',
  },
];

/** Builds a composite index as equality columns → range column (only one is useful) → ORDER BY columns. */
function suggestIndex(stmt, dialect) {
  const columns = [...new Set([...stmt.equality, ...stmt.range.slice(0, 1), ...stmt.order])].slice(0, 4);
  if (!stmt.table || columns.length === 0) return null;
  const name = `idx_${stmt.table.split('.').at(-1)}_${columns.join('_')}`.slice(0, 63);
  return `CREATE INDEX${dialect === 'postgres' ? ' CONCURRENTLY' : ''} ${name} ON ${stmt.table} (${columns.join(', ')});`;
}

runCli(
  {
    description: 'Prints SQL anti-patterns and candidate indexes. For JS/TS files, checks the SQL inside strings.',
    usage: 'sql-optimize.mjs <.sql / .log / .js / .ts / directory> [--dialect postgres|mysql]',
    version: VERSION,
    options: { dialect: { type: 'string', default: 'postgres' } },
    minPositionals: 1,
    maxPositionals: 1,
  },
  ({ values, positionals: [target] }) => {
    const dialect = oneOf('dialect', values.dialect, ['postgres', 'mysql']);
    const statements = collectFiles(target, [...JS_EXTENSIONS, '.sql']).flatMap((file) =>
      JS_EXTENSIONS.includes(path.extname(file)) ? sqlInSource(file) : splitSql(readText(file), displayPath(file)));
    const advices = statements.flatMap((stmt) =>
      RULES.filter((rule) => rule.test(stmt)).map((rule) => [stmt.location, rule.id, rule.problem, rule.fix]));
    const indexes = statements.flatMap((stmt) => {
      const ddl = suggestIndex(stmt, dialect);
      return ddl ? [`- ${stmt.location}: \`${ddl}\``] : [];
    });
    console.log(`Statements checked: ${statements.length}\n\n## Anti-patterns\n`);
    console.log(advices.length > 0 ? table(['Location', 'Rule', 'Problem', 'Fix'], advices) : 'None');
    console.log(`\n## Candidate indexes (verify against existing indexes and the execution plan)\n\n${indexes.join('\n') || 'None'}`);
  },
);
