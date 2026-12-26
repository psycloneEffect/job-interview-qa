/** dev-skills helper script: lists the skills and checks their consistency. */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { oneOf, readText, runCli, table } from '../../_shared/cli.mjs';

const VERSION = '1.0.0';
const HUB = 'dev-skills';
const MAX_DESCRIPTION = 1024;

function loadSkill(dir) {
  const text = readText(path.join(dir, 'SKILL.md'));
  const frontmatter = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  const field = (key) => new RegExp(`^\\s*${key}:\\s*(.+)$`, 'm').exec(frontmatter)?.[1].trim().replace(/^["']|["']$/g, '') ?? '';
  const scriptsDir = path.join(dir, 'scripts');
  const scripts = existsSync(scriptsDir) ? readdirSync(scriptsDir).filter((name) => name.endsWith('.mjs')).sort() : [];
  return {
    directory: path.basename(dir),
    text,
    name: field('name'),
    description: field('description'),
    version: field('version'),
    scripts: scripts.map((name) => ({
      name, version: /^const VERSION = '([^']+)'/m.exec(readText(path.join(scriptsDir, name)))?.[1] ?? '(none)',
    })),
  };
}

/** Each rule takes a skill and returns descriptions of its problems. Add new checks here. */
const RULES = [
  (skill) => (skill.name === skill.directory ? [] : [`name \`${skill.name}\` does not match the directory name \`${skill.directory}\``]),
  (skill) => (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(skill.name) && skill.name.length <= 64 ? [] : ['name must use lowercase letters, digits and hyphens, and be 64 characters or fewer']),
  (skill) => (skill.description ? [] : ['description is missing (the skill will not be selected automatically)']),
  (skill) => (skill.description.length <= MAX_DESCRIPTION ? [] : [`description is ${skill.description.length} characters long (limit ${MAX_DESCRIPTION})`]),
  (skill) => (/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(skill.version) ? [] : [`metadata.version is not SemVer: ${skill.version || '(none)'}`]),
  (skill) => skill.scripts.filter((s) => s.version !== skill.version).map((s) => `VERSION ${s.version} in scripts/${s.name} does not match ${skill.version} in SKILL.md`),
  (skill) => (skill.text.includes(`| ${skill.version} |`) ? [] : [`The version history has no row for ${skill.version}`]),
  (skill) => {
    const mentioned = new Set([...skill.text.matchAll(new RegExp(`skills/${skill.directory}/scripts/([\\w-]+\\.mjs)`, 'g'))].map((m) => m[1]));
    const actual = new Set(skill.scripts.map((s) => s.name));
    return [
      ...[...mentioned].filter((name) => !actual.has(name)).map((name) => `scripts/${name}, referenced in SKILL.md, does not exist`),
      ...[...actual].filter((name) => !mentioned.has(name)).map((name) => `SKILL.md does not say how to run scripts/${name}`),
    ];
  },
];

runCli(
  {
    description: 'Lists the skills (list) or checks their consistency (audit). audit exits with code 1 if there are problems.',
    usage: 'skill-registry.mjs [list|audit] [--root <skills directory>]',
    version: VERSION,
    options: { root: { type: 'string', default: fileURLToPath(new URL('../../', import.meta.url)) } },
    maxPositionals: 1,
  },
  ({ values: { root }, positionals: [command = 'list'] }) => {
    oneOf('command', command, ['list', 'audit']);
    const skills = readdirSync(root).sort().map((name) => path.join(root, name)).filter((dir) => existsSync(path.join(dir, 'SKILL.md'))).map(loadSkill);
    if (command === 'list') {
      console.log(table(['Skill', 'Version', 'Scripts'], skills.map((s) => [`\`${s.name}\``, s.version, s.scripts.map((x) => x.name).join(', ') || '-'])));
      console.error(`\nTotal: ${skills.length} skills (${skills.filter((s) => s.name !== HUB).length} child skills)`);
      return 0;
    }
    const problems = skills.map((skill) => [skill.directory, RULES.flatMap((rule) => rule(skill))]).filter(([, errors]) => errors.length > 0);
    if (problems.length === 0) {
      console.log(`OK: all ${skills.length} skills are consistent.`);
      return 0;
    }
    console.log(problems.map(([name, errors]) => `## ${name}\n${errors.map((error) => `- ${error}`).join('\n')}`).join('\n\n'));
    return 1;
  },
);
