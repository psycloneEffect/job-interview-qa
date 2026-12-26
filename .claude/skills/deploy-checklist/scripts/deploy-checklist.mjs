/** deploy-checklist helper script: builds a pre-deployment checklist from what the repository contains and past incidents. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listFiles, readJsonIfExists, readText, runCli } from '../../_shared/cli.mjs';

const VERSION = '1.0.0';
const PHASES = { before: 'Before deployment', during: 'During deployment', after: 'After deployment' };
const DEFAULT_INCIDENTS = fileURLToPath(new URL('../incidents.md', import.meta.url));

/** Detects what the repository contains. The keys are also used as tags in incidents.md. */
const FACTS = {
  migration: ({ files }) => files.some((f) => /(^|\/)(migrations|drizzle)\/.+/.test(f)),
  container: ({ files }) => files.some((f) => /(^|\/)(Dockerfile|(docker-)?compose[^/]*\.ya?ml)$|^(k8s|helm)\//.test(f)),
  env: ({ files }) => files.some((f) => /(^|\/)\.env\.(example|sample)$/.test(f)),
  flag: ({ files }) => files.some((f) => /(^|\/)(feature[-_]?flags?|flags)[./]/i.test(f)),
  frontend: ({ deps }) => ['react', 'vue', 'svelte', 'solid-js', 'next', 'nuxt', 'astro', 'vite'].some((name) => name in deps),
  npm: ({ pkg }) => !!pkg && !pkg.private && !!(pkg.main || pkg.exports || pkg.bin),
  dependency: ({ pkg }) => !!pkg,
};

/** [required feature (null means always), source, phase, item] */
const ITEMS = [
  [null, 'Common', 'before', 'CI (tests, lint, type check, build) passes on the target commit'],
  [null, 'Common', 'before', 'The release diff matches the tickets (no unintended changes have slipped in)'],
  [null, 'Common', 'before', 'The rollback procedure and decision criteria (who decides, based on what) are settled'],
  [null, 'Common', 'before', 'The deployment window is set and everyone involved has been told'],
  [null, 'Common', 'during', 'The error rate and latency dashboards are being watched'],
  [null, 'Common', 'after', 'Smoke tests of the main user flows are done'],
  [null, 'Common', 'after', 'No new exceptions appear in the error logs (guideline: 15 to 30 minutes after deployment)'],
  ['dependency', 'Node.js', 'before', 'The lockfile is committed and the build is reproducible with `npm ci` (or --frozen-lockfile)'],
  ['dependency', 'Node.js', 'before', 'The Node.js version in production matches `engines` / `.nvmrc` and the version used in CI'],
  ['dependency', 'Node.js', 'before', '`npm audit --omit=dev` shows no unaddressed high / critical issues'],
  ['dependency', 'Node.js', 'before', 'No package needed at runtime is listed in devDependencies'],
  ['frontend', 'Frontend', 'before', 'Public environment variables embedded at build time have production values (and contain no secrets)'],
  ['frontend', 'Frontend', 'before', 'Source map exposure and the increase in bundle size have been checked'],
  ['frontend', 'Frontend', 'during', 'Users who still have the old version open do not hit failures loading old chunks (ChunkLoadError)'],
  ['frontend', 'Frontend', 'after', 'CDN / browser caches are refreshed and the new assets are being served'],
  ['migration', 'Database migration', 'before', 'The migration is compatible with the old version of the app (expand → contract order)'],
  ['migration', 'Database migration', 'before', 'For changes to large tables, the lock mode and duration have been checked with production-like data'],
  ['migration', 'Database migration', 'before', 'A down migration or a roll-forward plan is settled'],
  ['migration', 'Database migration', 'before', 'A backup / snapshot of the production database has been confirmed'],
  ['container', 'Container', 'before', 'The tag / digest of the image to deploy matches the CI artifact'],
  ['container', 'Container', 'before', 'Resource limits (including `--max-old-space-size`) and health check settings have been checked'],
  ['container', 'Container', 'during', 'On SIGTERM, containers finish in-flight requests before stopping, and old and new containers can run side by side'],
  ['env', 'Environment variables', 'before', 'New keys in `.env.example` are registered in the production settings (secrets, etc.) (check with env-check)'],
  ['flag', 'Feature flags', 'before', 'The initial production value of new flags and the steps to disable them have been checked'],
  ['npm', 'npm package', 'before', '`npm pack --dry-run` shows no unnecessary files or secrets in the published package'],
  ['npm', 'npm package', 'before', '`version` is the right SemVer for the changes and does not duplicate a published version'],
];

function incidentItems(file, tags) {
  if (!existsSync(file)) return [];
  return readText(file).split('\n').flatMap((line) => {
    const m = /^\s*[-*]\s*\[([\w-]+)\]\s*(.+)$/.exec(line);
    return m && tags.has(m[1]) ? [{ source: `Past incident [${m[1]}]`, phase: 'before', text: `⚠ ${m[2].trim()}` }] : [];
  });
}

runCli(
  {
    description: 'Builds a pre-deployment checklist from what the repository contains and incidents.md.',
    usage: 'deploy-checklist.mjs [--repo .] [--incidents <incidents.md>]',
    version: VERSION,
    options: { repo: { type: 'string', default: '.' }, incidents: { type: 'string', default: DEFAULT_INCIDENTS } },
  },
  ({ values: { repo, incidents } }) => {
    const pkg = readJsonIfExists(path.join(repo, 'package.json'));
    const facts = {
      pkg,
      deps: { ...pkg?.dependencies, ...pkg?.devDependencies },
      files: listFiles(repo).map((file) => path.relative(repo, file).replaceAll('\\', '/')),
    };
    const tags = new Set(['general', 'always', ...Object.keys(FACTS).filter((name) => FACTS[name](facts))]);
    const items = [
      ...ITEMS.filter(([requires]) => !requires || tags.has(requires)).map(([, source, phase, text]) => ({ source, phase, text })),
      ...incidentItems(incidents, tags),
    ];
    const sections = Object.entries(PHASES).map(([phase, title]) =>
      `## ${title}\n${items.filter((item) => item.phase === phase).map((item) => `- [ ] ${item.text} _(${item.source})_`).join('\n')}`);
    console.log(['# Pre-deployment checklist', ...sections].join('\n\n'));
  },
);
