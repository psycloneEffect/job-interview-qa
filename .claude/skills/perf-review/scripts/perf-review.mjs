/** perf-review helper script: detects N+1 queries, sequential awaits, repeated linear searches and similar patterns. */
import { collectFiles, displayPath, runCli, table } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
/** ORM-specific methods that are database access whatever the receiver */
const ORM_CALL =
  /\.(findUnique|findUniqueOrThrow|findFirst|findFirstOrThrow|findMany|findOne|findOneBy|findAll|findById|findByPk|findAndCountAll|countDocuments|\$queryRaw|\$executeRaw)\b/g;
/** Common method names, counted only when the receiver looks like a database */
const GENERIC_CALL =
  /([\w$]+)(?:\([^()]*\))?\.(get|query|execute|create|update|delete|insert|upsert|save|all|run|select|first|count|find)\s*(?:<[^<>()]*>)?\(/g;
const DB_RECEIVER = /^(prisma|db|database|knex|pool|client|conn|connection|sequelize|em|entityManager|\w*(?:repo|repository|model|dao|collection))$/i;
const HTTP_CALL = /(?<![.\w$])(?:fetch|got|axios(?:\.\w+)?|ky(?:\.\w+)?)\s*\(/g;
const SYNC_IO =
  /\b(?:readFileSync|writeFileSync|appendFileSync|readdirSync|statSync|existsSync|execSync|execFileSync|spawnSync|pbkdf2Sync|scryptSync|gzipSync|gunzipSync)\s*\(/g;

const within = (outer, at) => at >= outer.bodyStart && at < outer.bodyEnd;

/** Matches inside a loop body. Positions are offsets from the start of the file. */
function matchesInLoops(src, regex) {
  return src.loops.flatMap((loop) =>
    [...src.code.slice(loop.bodyStart, loop.bodyEnd).matchAll(regex)]
      .map((m) => ({ m, loop, at: loop.bodyStart + m.index })));
}

function queryInLoop(src) {
  const calls = [
    ...matchesInLoops(src, ORM_CALL).map(({ m, at }) => ({ at: at + 1, name: `.${m[1]}()` })),
    ...matchesInLoops(src, GENERIC_CALL)
      .filter(({ m }) => DB_RECEIVER.test(m[1]))
      .map(({ m, at }) => ({ at, name: `${m[1]}.${m[2]}()` })),
    ...matchesInLoops(src, HTTP_CALL).map(({ m, at }) => ({ at, name: `${m[0].replace(/\s*\($/, '')}()` })),
  ];
  return calls.map(({ at, name }) => ({
    at,
    message: `\`${name}\` called inside a loop (possible N+1)`,
    hint: 'O(n) round trips → O(1) with batch fetching (IN clause / include / DataLoader)',
  }));
}

function linearSearchInLoop(src) {
  return matchesInLoops(src, /(?<![.\w$])([\w$]+)\.(find|findIndex|includes|indexOf)\s*\(/g)
    .filter(({ m, loop }) => {
      // Searches in values created inside the loop (the element itself, inline strings) are exempt
      const callback = src.functions.find((fn) => fn.bodyStart === loop.bodyStart);
      const header = `${src.code.slice(loop.start, loop.bodyEnd)}\n${callback?.params.map((p) => `const ${p.name}`).join('\n') ?? ''}`;
      const name = m[1].replaceAll('$', '\\$');
      return !new RegExp(`\\b(?:const|let|var)\\s+(?:${name}\\b|[[{][^=;]*\\b${name}\\b)`).test(header);
    })
    .map(({ m, at }) => ({
      at,
      message: `Repeated linear search with \`${m[1]}.${m[2]}()\` inside a loop (if it's an array)`,
      hint: 'O(n*m) → O(n+m) by indexing with a Map / Set',
    }));
}

function nestedLoops(src) {
  return src.loops.flatMap((outer) => {
    const inner = src.loops.find((loop) => within(outer, loop.start));
    return inner
      ? [{ at: inner.start, message: 'Nested loop. If the inner loop is a search, index with a Map / Set', hint: 'O(n*m) → O(n+m)' }]
      : [];
  });
}

function sequentialAwait(src) {
  return src.loops.filter((loop) => loop.kind === 'for').flatMap((loop) => {
    const owner = src.enclosingFunction(loop.start);
    const hit = [...src.code.slice(loop.bodyStart, loop.bodyEnd).matchAll(/(?<![.\w$])await\b/g)]
      .map((m) => loop.bodyStart + m.index)
      .find((at) => src.enclosingFunction(at) === owner);
    return hit === undefined ? [] : [{
      at: hit,
      message: 'await inside a for loop waits for each item in turn. If items do not depend on earlier results, they can run in parallel',
      hint: 'Sum of the waits → the longest single wait with Promise.all (limit concurrency for many items)',
    }];
  });
}

function spreadInReduce(src) {
  return src.loops.filter((loop) => src.code.startsWith('reduce', loop.start)).flatMap((loop) => {
    const callback = src.functions.find((fn) => fn.bodyStart === loop.bodyStart);
    const accumulator = callback?.params[0]?.name.replaceAll('$', '\\$');
    if (!accumulator || callback.params[0].pattern) return [];
    const m = new RegExp(`\\.\\.\\.${accumulator}\\b|\\b${accumulator}\\.concat\\s*\\(`).exec(src.code.slice(loop.bodyStart, loop.bodyEnd));
    return m ? [{
      at: loop.bodyStart + m.index,
      message: 'The accumulator is copied on every step of reduce. Use push / assignment, or for...of',
      hint: 'O(n^2) → O(n)',
    }] : [];
  });
}

function blockingIo(src) {
  return [...src.code.matchAll(SYNC_IO)].flatMap((m) => {
    const fn = src.enclosingFunction(m.index);
    const handlesRequest = fn?.async || fn?.params.some((p) => /^(req|res|request|reply|ctx|c)$/.test(p.name));
    return handlesRequest ? [{
      at: m.index,
      message: `Synchronous I/O \`${m[0].replace(/\s*\($/, '')}\` inside async code or request handling. It blocks the whole event loop`,
      hint: 'Every request waits → fixed by the async version',
    }] : [];
  });
}

function selectStar(src) {
  return src.literals.flatMap(({ start, end }) =>
    [...src.text.slice(start, end).matchAll(/SELECT\s+\*/gi)].map((m) => ({
      at: start + m.index, message: 'SELECT * transfers unneeded columns and prevents covering indexes', hint: 'Less data transferred',
    })));
}

// When several rules hit the same line, report only the one listed first (the more specific one)
const RULES = [
  { id: 'PR001', check: queryInLoop },
  { id: 'PR002', check: linearSearchInLoop },
  { id: 'PR003', check: spreadInReduce },
  { id: 'PR004', check: sequentialAwait },
  { id: 'PR005', check: nestedLoops },
  { id: 'PR006', check: blockingIo },
  { id: 'PR007', check: selectStar },
];

runCli(
  { description: 'Detects performance-degradation patterns in JS/TS.', usage: 'perf-review.mjs [path ...]', version: VERSION, maxPositionals: Infinity },
  ({ positionals }) => {
    const files = (positionals.length > 0 ? positionals : ['.']).flatMap((target) => collectFiles(target));
    const rows = files.flatMap((file) => {
      const src = JsSource.load(file);
      const byLine = new Map();
      for (const rule of RULES) {
        for (const issue of rule.check(src)) {
          const line = src.lineAt(issue.at);
          if (!byLine.has(line)) byLine.set(line, [`${displayPath(file)}:${line}`, rule.id, issue.message, issue.hint]);
        }
      }
      return [...byLine].sort(([a], [b]) => a - b).map(([, row]) => row);
    });
    console.log(rows.length === 0
      ? 'No findings from pattern detection.'
      : table(['Location', 'Rule', 'Finding', 'Complexity / latency'], rows));
  },
);
