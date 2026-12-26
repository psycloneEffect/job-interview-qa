/** task-breakdown helper script: validates a task breakdown (JSON) and outputs it as issues. */
import { CliError, oneOf, readText, runCli } from '../../_shared/cli.mjs';

const VERSION = '1.0.0';

function toTask(raw) {
  if (raw?.id === undefined || typeof raw.title !== 'string') throw new CliError('Invalid input JSON: every task needs an id and a title');
  const list = (key) => {
    if (raw[key] !== undefined && !Array.isArray(raw[key])) throw new CliError(`Invalid input JSON: ${raw.id}.${key} must be an array`);
    return raw[key] ?? [];
  };
  const estimate = Number(raw.estimate_h ?? 0);
  if (Number.isNaN(estimate)) throw new CliError(`Invalid input JSON: ${raw.id}.estimate_h must be a number`);
  return {
    id: String(raw.id), title: raw.title, estimate,
    acceptance: list('acceptance'), dependsOn: list('depends_on').map(String), labels: list('labels'), children: list('children').map(toTask),
  };
}

const walk = (task) => [task, ...task.children.flatMap(walk)];
const leavesOf = (root) => walk(root).filter((task) => task.children.length === 0);

/** Validates the dependencies and works out the work order (topological order). */
function resolveOrder(leaves) {
  const byId = new Map(leaves.map((task) => [task.id, task]));
  const unknown = leaves.flatMap((task) =>
    task.dependsOn.filter((id) => !byId.has(id)).map((id) => `${task.id}: dependency ${id} does not exist (only leaf tasks can be used)`));
  if (unknown.length > 0) return { errors: unknown, order: [] };
  const order = [];
  const done = new Set();
  let remaining = leaves;
  while (remaining.length > 0) {
    const ready = remaining.filter((task) => task.dependsOn.every((id) => done.has(id)));
    if (ready.length === 0) return { errors: [`Circular dependency: ${remaining.map((task) => task.id).join(', ')}`], order: [] };
    for (const task of ready) done.add(task.id);
    order.push(...ready);
    remaining = remaining.filter((task) => !done.has(task.id));
  }
  return { errors: [], order };
}

function validate(root, maxHours) {
  const ids = walk(root).map((task) => task.id);
  const duplicated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  const errors = duplicated.length > 0 ? [`Duplicate IDs: ${duplicated.join(', ')}`] : [];
  const leaves = leavesOf(root);
  for (const task of leaves) {
    if (task.estimate <= 0) errors.push(`${task.id}: no estimate set`);
    if (task.estimate > maxHours) errors.push(`${task.id}: the estimate of ${task.estimate}h is over the ${maxHours}h limit. Break it down further`);
    if (task.acceptance.length === 0) errors.push(`${task.id}: no acceptance criteria (acceptance)`);
  }
  const { errors: dependencyErrors, order } = resolveOrder(leaves);
  return { errors: [...errors, ...dependencyErrors], order };
}

function issueBody(task, root) {
  return [
    `Parent task: ${root.title}`, '', '## Acceptance criteria', ...task.acceptance.map((item) => `- [ ] ${item}`),
    ...(task.dependsOn.length > 0 ? ['', '## Dependencies', ...task.dependsOn.map((id) => `- ${id}`)] : []),
    '', `Estimate: ${task.estimate}h`,
  ].join('\n');
}

const RENDERERS = {
  markdown: (root, order) => [
    `# ${root.title}`, '',
    `Total estimate: ${order.reduce((sum, task) => sum + task.estimate, 0)}h / Subtasks: ${order.length}`, '',
    '## Work order', order.map((task) => task.id).join(' → '),
    ...order.flatMap((task, i) => ['', `### ${i + 1}. [${task.id}] ${task.title}${task.labels.map((label) => ` \`${label}\``).join('')}`, '', issueBody(task, root)]),
  ].join('\n'),
  // Only prints the gh commands, never runs them
  gh: (root, order) => {
    const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
    return ['# Review before running (for bash)', 'set -euo pipefail', ...order.map((task) =>
      `gh issue create --title ${quote(`[${task.id}] ${task.title}`)} --body ${quote(issueBody(task, root))}${task.labels.map((label) => ` --label ${quote(label)}`).join('')}`)].join('\n');
  },
};

runCli(
  {
    description: 'Validates the size, acceptance criteria and dependencies of a task breakdown and outputs it as issues. Exits with code 1 on validation errors.',
    usage: 'task-breakdown.mjs <tasks.json> [--format markdown|gh] [--max-hours 8]',
    version: VERSION,
    options: { format: { type: 'string', default: 'markdown' }, 'max-hours': { type: 'string', default: '8' } },
    minPositionals: 1,
    maxPositionals: 1,
  },
  ({ values, positionals: [file] }) => {
    const render = RENDERERS[oneOf('format', values.format, Object.keys(RENDERERS))];
    const maxHours = Number(values['max-hours']);
    if (!(maxHours > 0)) throw new CliError(`--max-hours must be a positive number: ${values['max-hours']}`);
    let raw;
    try {
      raw = JSON.parse(readText(file));
    } catch (error) {
      throw new CliError(`Cannot read the input JSON: ${error.message}`);
    }
    const root = toTask(raw);
    const { errors, order } = validate(root, maxHours);
    if (errors.length > 0) {
      console.error(`## Validation errors (redo the breakdown)\n${errors.map((error) => `- ${error}`).join('\n')}`);
      return 1;
    }
    console.log(render(root, order));
    return 0;
  },
);
