/**
 * CLI foundation shared by every skill's helper scripts (argument parsing, file collection, running git, Markdown tables).
 * Depends only on Node.js built-in modules.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

export const JS_EXTENSIONS = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'];
export const FENCE = '```';

const EXCLUDE_DIRS = new Set([
  '.git', '.claude', 'node_modules', 'vendor', 'dist', 'build', 'out', 'coverage',
  '.next', '.nuxt', '.output', '.svelte-kit', '.turbo', '.cache', '.vercel', '.wrangler',
]);

/** A failure meant for the user. Exits with code 2 and no stack trace. */
export class CliError extends Error {}

/**
 * Parses the arguments, calls run and uses its return value as the exit code. Handles --help / --version for every script.
 *
 * @param {{ description: string, usage: string, version: string, options?: object,
 *   minPositionals?: number, maxPositionals?: number }} spec
 * @param {(args: { values: Record<string, any>, positionals: string[] }) => number | void} run
 */
export function runCli(spec, run) {
  const { description, usage, version, options = {}, minPositionals = 0, maxPositionals = 0 } = spec;
  try {
    const { values, positionals } = parseArgs({
      options: { ...options, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean' } },
      allowPositionals: true,
    });
    if (values.help) {
      console.log(`${description}\n\nUsage: node ${usage}`);
      return;
    }
    if (values.version) {
      console.log(version);
      return;
    }
    if (positionals.length < minPositionals || positionals.length > maxPositionals) {
      throw new CliError(`Wrong number of positional arguments.\nUsage: node ${usage}`);
    }
    // Use exitCode, because process.exit() can cut off output that is being piped
    process.exitCode = run({ values, positionals }) ?? 0;
  } catch (error) {
    if (!(error instanceof CliError) && !String(error.code).startsWith('ERR_PARSE_ARGS')) throw error;
    console.error(error.message);
    process.exitCode = 2;
  }
}

/** Checks that the value is one of the choices. */
export function oneOf(name, value, choices) {
  if (!choices.includes(value)) throw new CliError(`--${name} must be one of ${choices.join(' | ')}: ${value}`);
  return value;
}

/** Reads UTF-8 text and normalizes line endings to LF. Throws CliError if the file doesn't exist. */
export function readText(file) {
  if (!existsSync(file)) throw new CliError(`File not found: ${file}`);
  return readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
}

/** Reads JSON. Returns null if the file is missing or invalid. */
export function readJsonIfExists(file) {
  try {
    return JSON.parse(readText(file));
  } catch {
    return null;
  }
}

/** Returns every file under the directory, excluding build output and dependencies. */
export function listFiles(root) {
  if (!existsSync(root)) throw new CliError(`Path not found: ${root}`);
  const found = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!EXCLUDE_DIRS.has(entry.name)) visit(full);
      } else if (entry.isFile()) {
        found.push(full);
      }
    }
  };
  visit(root);
  return found.sort();
}

/** Returns target itself if it's a file; if it's a directory, collects files with the given extensions recursively (excluding type declarations and minified files). */
export function collectFiles(target, extensions = JS_EXTENSIONS) {
  if (existsSync(target) && statSync(target).isFile()) return [target];
  return listFiles(target).filter(
    (file) => extensions.includes(path.extname(file)) && !/\.d\.[cm]?ts$|\.min\.[cm]?js$/.test(file),
  );
}

/** A path for display in reports (relative to the current directory, separated by /). */
export function displayPath(file) {
  return (path.relative(process.cwd(), file) || file).replaceAll('\\', '/');
}

export function isTestFile(file) {
  return /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(displayPath(file));
}

/** Builds a Markdown table. Escapes | and line breaks inside cells. */
export function table(headers, rows) {
  const cell = (value) => String(value).replaceAll('|', '\\|').replace(/\s*\n\s*/g, ' ');
  return [headers, headers.map(() => '---'), ...rows.map((row) => row.map(cell))]
    .map((row) => `| ${row.join(' | ')} |`)
    .join('\n');
}

/** Runs git and returns its standard output. Throws CliError on failure. */
export function git(repo, ...args) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    throw new CliError(`git failed: ${(error.stderr || error.message).trim()}`);
  }
}

/** A ref to pass to git. Rejects values that git would read as an option. */
export function gitRef(ref) {
  if (!ref || ref.startsWith('-')) throw new CliError(`Invalid git ref: ${ref}`);
  return ref;
}

/** Turns `git diff --name-status` output into an array of { status, path } (renames use the new path). */
export function parseNameStatus(output) {
  return output
    .split('\n')
    .map((line) => line.split('\t'))
    .filter((parts) => parts.length >= 2)
    .map((parts) => ({ status: parts[0][0], path: parts.at(-1).trim() }));
}

/** Whether any of the globs matches the whole path or the file name. * matches any string, including /. */
export function matchesGlob(file, globs) {
  const name = file.split('/').at(-1);
  return globs.some((glob) => {
    const source = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.');
    const regex = new RegExp(`^${source}$`);
    return regex.test(file) || regex.test(name);
  });
}
