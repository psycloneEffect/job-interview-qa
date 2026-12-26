/** commit-msg helper script: builds a Conventional Commits template from the staged changes and validates messages. */
import { FENCE, git, matchesGlob, parseNameStatus, runCli } from '../../_shared/cli.mjs';

const VERSION = '1.0.0';
const ALLOWED_TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'];
const GENERIC_DIRS = new Set(['src', 'lib', 'app', 'apps', 'packages', 'internal', '.']);

const DOCS = ['*.md', '*.mdx', 'docs/*', 'LICENSE*'];
const TESTS = ['test/*', 'tests/*', '*/test/*', '*/tests/*', 'e2e/*', '*/e2e/*', '*.test.*', '*.spec.*', '*__tests__/*', '*.snap'];
const CI = ['.github/workflows/*', '.gitlab-ci.yml', '.circleci/*', 'Jenkinsfile'];
const BUILD = [
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb',
  '.npmrc', '.nvmrc', '.node-version', 'tsconfig*.json', 'vite.config.*', 'webpack.config.*', 'rollup.config.*', 'next.config.*', 'turbo.json', 'Dockerfile',
];

/** If every change matches one of the globs, that type is inferred. Evaluated from top to bottom. */
const TYPE_RULES = [['docs', DOCS], ['test', TESTS], ['ci', CI], ['build', BUILD]];

function inferType(changes) {
  const only = TYPE_RULES.find(([, globs]) => changes.every((change) => matchesGlob(change.path, globs)));
  if (only) return only[0];
  const addsSource = changes.some((change) => change.status === 'A' && !matchesGlob(change.path, [...DOCS, ...TESTS, ...CI, ...BUILD]));
  return addsSource ? 'feat' : '<feat|fix|refactor|perf: decide from the diff>';
}

/** Returns a scope only when every file is in the same area (packages/<name> in a monorepo). */
function inferScope(changes) {
  const scopes = new Set(changes.map((change) => change.path.split('/').slice(0, -1).find((part) => !GENERIC_DIRS.has(part)) ?? null));
  return scopes.size === 1 ? [...scopes][0] : null;
}

function validate(message) {
  const header = message.trim().split('\n')[0];
  const m = /^(?<type>\w+)(?:\([\w@./-]+\))?!?: (?<subject>.+)$/.exec(header);
  if (!m) return ['The header is not in the `type(scope): subject` format'];
  const { type, subject } = m.groups;
  const errors = [];
  if (!ALLOWED_TYPES.includes(type)) errors.push(`type \`${type}\` is not in the allowed list: ${ALLOWED_TYPES.join(', ')}`);
  if ([...header].length > 72) errors.push(`The header is ${[...header].length} characters long (72 or fewer recommended)`);
  if (/[.。]$/.test(subject)) errors.push('The subject should not end with a period');
  if (/^[A-Z][a-z]/.test(subject)) errors.push('English subjects start with a lowercase letter by convention (project rules take precedence)');
  const [, second] = message.trim().split('\n');
  if (second) errors.push('A blank line is required between the header and the body');
  return errors;
}

runCli(
  {
    description: 'Builds a commit message template from the staged changes. --validate checks a message.',
    usage: 'commit-msg.mjs [--repo .] [--validate "<message>"]',
    version: VERSION,
    options: { repo: { type: 'string', default: '.' }, validate: { type: 'string' } },
  },
  ({ values }) => {
    if (values.validate !== undefined) {
      const errors = validate(values.validate);
      console.log(errors.length === 0 ? 'OK' : errors.map((error) => `- ${error}`).join('\n'));
      return errors.length === 0 ? 0 : 1;
    }
    const changes = parseNameStatus(git(values.repo, 'diff', '--cached', '--name-status'));
    if (changes.length === 0) {
      console.error('There are no staged changes.');
      return 1;
    }
    const scope = inferScope(changes);
    console.log(`## Staged changes\n${changes.map((change) => `- ${change.status} ${change.path}`).join('\n')}`);
    console.log(`\n## Template\n${FENCE}\n${inferType(changes)}${scope ? `(${scope})` : ''}: <what was done, in the imperative>\n\n<why it was changed (if needed)>\n${FENCE}`);
    return 0;
  },
);
