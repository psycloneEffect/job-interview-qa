/** readme-update helper script: works out which README sections need updating from the changed files. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { git, gitRef, matchesGlob, parseNameStatus, readText, runCli, table } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';

/** Glob for changed files → keywords of the README headings they affect (English and Japanese) */
const IMPACTS = [
  {
    reason: 'Dependencies, Node.js / package manager versions',
    globs: ['package.json', '.nvmrc', '.node-version', '.tool-versions', 'pnpm-workspace.yaml'],
    keywords: ['install', 'requirement', 'prerequisite', 'setup', 'getting started', 'quick start', 'インストール', '必要', 'セットアップ', '前提'],
  },
  {
    reason: 'Configuration and environment variables',
    globs: ['.env.example', '.env.sample', 'config/*', 'next.config.*', 'vite.config.*', 'nuxt.config.*'],
    keywords: ['config', 'setting', 'environment', 'env', '設定', '環境変数'],
  },
  {
    reason: 'CLI and public entry points',
    globs: ['bin/*', '*/bin/*', '*cli.*', '*/cli/*', '*/commands/*', 'index.*', 'src/index.*', 'packages/*/src/index.*'],
    keywords: ['usage', 'api', 'cli', 'command', 'example', '使い方', 'コマンド', '例'],
  },
  {
    reason: 'Development scripts and tool configuration',
    globs: ['scripts/*', 'Makefile', 'eslint.config.*', 'vitest.config.*', 'jest.config.*', 'playwright.config.*', 'turbo.json'],
    keywords: ['development', 'contributing', 'script', 'test', 'build', '開発', 'スクリプト', 'テスト', 'ビルド'],
  },
  {
    reason: 'Containers and deployment',
    globs: ['Dockerfile', 'docker-compose*.yml', 'compose*.yaml', 'compose*.yml', 'vercel.json', 'netlify.toml', 'wrangler.*'],
    keywords: ['docker', 'container', 'deploy', 'running', 'コンテナ', 'デプロイ', '起動'],
  },
];

/** The list of headings. # inside code blocks is a comment, so it is skipped. */
function headings(text) {
  let fence = null;
  return text.split('\n').flatMap((line, i) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1][0];
    if (mark && (!fence || fence === mark)) {
      fence = fence ? null : mark;
      return [];
    }
    const title = !fence && /^#{1,6}\s+(.+)$/.exec(line)?.[1].trim();
    return title ? [{ title, line: i + 1 }] : [];
  });
}

/** npm scripts mentioned in the README that do not exist in package.json. */
function missingScripts(readme, packageFile) {
  if (!existsSync(packageFile)) return [];
  const scripts = JSON.parse(readText(packageFile)).scripts ?? {};
  return [...new Set([...readme.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+run\s+([\w:.-]+)/g)].map((m) => m[1]))].filter((name) => !(name in scripts));
}

runCli(
  {
    description: 'Lists the README sections affected by changes since the base branch.',
    usage: 'readme-update.mjs [--base main] [--repo .] [--readme README.md]',
    version: VERSION,
    options: { base: { type: 'string', default: 'main' }, repo: { type: 'string', default: '.' }, readme: { type: 'string', default: 'README.md' } },
  },
  ({ values: { base, repo, readme } }) => {
    const changed = parseNameStatus(git(repo, 'diff', '--name-status', `${gitRef(base)}...HEAD`)).map((change) => change.path);
    const readmePath = path.join(repo, readme);
    const text = existsSync(readmePath) ? readText(readmePath) : '';
    const sections = headings(text);
    const rows = IMPACTS.flatMap(({ reason, globs, keywords }) => {
      const files = changed.filter((file) => matchesGlob(file, globs));
      if (files.length === 0) return [];
      const section = sections.find(({ title }) => keywords.some((keyword) => title.toLowerCase().includes(keyword)));
      return [[reason, files.join(', '), section ? `${section.title} (L${section.line})` : '**None; consider adding one**']];
    });
    console.log(rows.length > 0
      ? table(['Impact', 'Changed files', 'README section'], rows)
      : 'No changes likely to affect the README were found (Claude judges new features in the code separately).');
    const missing = missingScripts(text, path.join(repo, 'package.json'));
    if (missing.length > 0) console.log(`\nnpm scripts in the README but not in package.json: ${missing.map((name) => `\`${name}\``).join(', ')}`);
  },
);
