/** changelog-writer helper script: drafts a CHANGELOG and suggests the next version from Conventional Commits. */
import path from 'node:path';
import { CliError, git, gitRef, readJsonIfExists, runCli } from '../../_shared/cli.mjs';

const VERSION = '1.0.0';
const LEVELS = ['NONE', 'PATCH', 'MINOR', 'MAJOR'];
const SECTIONS = { feat: 'Added', fix: 'Fixed', perf: 'Changed', refactor: 'Changed', deps: 'Changed', revert: 'Removed', security: 'Security', docs: 'Documentation' };
const SECTION_ORDER = ['Breaking Changes', 'Added', 'Changed', 'Fixed', 'Removed', 'Security', 'Documentation', 'Unclassified'];
/** Changes users cannot see, so they are left out */
const INTERNAL_TYPES = new Set(['chore', 'ci', 'test', 'style', 'build']);

/** Accepts v1.2.3 / 1.2.3 / @scope/pkg@1.2.3. */
function parseVersion(text) {
  const m = /(?:^|@|^v)(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec((text ?? '').trim());
  return m ? { prefix: text.trim().slice(0, text.trim().search(/\d+\.\d+\.\d+/)), numbers: m.slice(1).map(Number) } : null;
}

function bump([major, minor, patch], level) {
  if (level === 'MAJOR' && major > 0) return [major + 1, 0, 0];
  if (level === 'MAJOR' || level === 'MINOR') return [major, minor + 1, 0]; // By convention, breaking changes bump MINOR in 0.x
  return level === 'PATCH' ? [major, minor, patch + 1] : [major, minor, patch];
}

function parseCommit(entry) {
  const [sha, message] = entry.split('\x1f');
  const [header, ...body] = message.trim().split('\n');
  const m = /^(?<type>\w+)(?:\((?<scope>[^)]+)\))?(?<bang>!)?:\s*(?<subject>.+)$/.exec(header);
  const breaking = body.some((line) => /^BREAKING[ -]CHANGE:/.test(line));
  if (!m) return { sha, type: 'unclassified', scope: null, subject: header, breaking };
  return { sha, type: m.groups.type.toLowerCase(), scope: m.groups.scope ?? null, subject: m.groups.subject, breaking: breaking || !!m.groups.bang };
}

function levelOf({ type, breaking }) {
  if (breaking) return 'MAJOR';
  if (type === 'feat') return 'MINOR';
  return ['fix', 'perf', 'revert', 'security'].includes(type) ? 'PATCH' : 'NONE';
}

function render(version, commits) {
  const groups = Map.groupBy(
    commits.filter((commit) => commit.breaking || !INTERNAL_TYPES.has(commit.type)),
    (commit) => (commit.breaking ? 'Breaking Changes' : (SECTIONS[commit.type] ?? 'Unclassified')),
  );
  const today = new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD (local time)
  const sections = SECTION_ORDER.filter((name) => groups.has(name)).map((name) =>
    `\n### ${name}\n${groups.get(name).map((c) => `- ${c.scope ? `**${c.scope}**: ` : ''}${c.subject} (${c.sha})`).join('\n')}`);
  return [`## [${version}] - ${today}`, ...sections].join('\n');
}

runCli(
  {
    description: 'Summarizes the commits since the previous tag in CHANGELOG format and suggests the next version.',
    usage: 'changelog-writer.mjs [--from v1.2.0] [--to HEAD] [--repo .]',
    version: VERSION,
    options: { from: { type: 'string' }, to: { type: 'string', default: 'HEAD' }, repo: { type: 'string', default: '.' } },
  },
  ({ values: { from, to, repo } }) => {
    let start = from && gitRef(from);
    if (!start) {
      try {
        start = git(repo, 'describe', '--tags', '--abbrev=0', gitRef(to)).trim();
      } catch (error) {
        if (!(error instanceof CliError)) throw error; // There are no tags at all
      }
    }
    const manifestVersion = readJsonIfExists(path.join(repo, 'package.json'))?.version;
    const current = parseVersion(start) ?? parseVersion(manifestVersion) ?? { prefix: '', numbers: [0, 0, 0] };
    if (!parseVersion(start)) {
      console.error(`No SemVer tags found; using ${parseVersion(manifestVersion) ? 'the version in package.json' : '0.0.0'} as the baseline`);
    }
    const log = git(repo, 'log', start ? `${start}..${gitRef(to)}` : gitRef(to), '--no-merges', '--format=%h%x1f%B%x1e');
    const commits = log.split('\x1e').map((entry) => entry.trim()).filter(Boolean).map(parseCommit);
    const level = LEVELS[Math.max(0, ...commits.map((commit) => LEVELS.indexOf(levelOf(commit))))];
    const next = bump(current.numbers, level).join('.');
    console.log(`<!-- current: ${current.prefix}${current.numbers.join('.')} / bump: ${level} / suggested next version: ${current.prefix}${next} / ${commits.length} commits -->`);
    console.log(render(next, commits));
  },
);
