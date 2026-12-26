/** rollback-guide helper script: detects the deployment method and builds a rollback runbook skeleton. Never runs the commands. */
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { CliError, FENCE, readJsonIfExists, runCli } from '../../_shared/cli.mjs';

const VERSION = '1.0.0';

const step = (title, command = null, note = null) => ({ title, command, note });
const hasAny = (...names) => ({ repo }) => names.some((name) => existsSync(path.join(repo, name)));
const hasDep = (name) => ({ deps }) => name in deps;

/** In priority order. The first one detected is used. */
const DEPLOYMENTS = [
  {
    label: 'Kubernetes',
    detect: hasAny('k8s', 'kubernetes', 'helm', 'charts', 'kustomization.yaml'),
    steps: (to) => [
      step('Check the revision history', 'kubectl rollout history deployment/<deployment> -n <namespace>'),
      step('Roll back to the previous revision', 'kubectl rollout undo deployment/<deployment> -n <namespace>', `Use --to-revision=<rev> for a specific revision. If managed with Helm, use helm rollback <release> <rev> (target: ${to})`),
      step('Wait for the rollout to finish', 'kubectl rollout status deployment/<deployment> -n <namespace> --timeout=5m'),
      step('Check the running image', "kubectl get deployment/<deployment> -n <namespace> -o jsonpath='{.spec.template.spec.containers[*].image}'", 'With GitOps (Argo CD, etc.), direct changes to the cluster are undone by the next sync. Revert in Git instead'),
    ],
  },
  {
    label: 'Cloudflare Workers',
    detect: hasAny('wrangler.toml', 'wrangler.json', 'wrangler.jsonc'),
    steps: (to) => [
      step('Check the deployment history', 'npx wrangler deployments list'),
      step('Roll back to the target version', 'npx wrangler rollback <version-id>', `Target: ${to}. Data in D1, KV and Durable Objects is not rolled back`),
    ],
  },
  {
    label: 'Vercel',
    detect: hasAny('vercel.json', '.vercel'),
    steps: (to) => [
      step('Find the target deployment', 'npx vercel list <project>'),
      step('Switch production to the target', 'npx vercel rollback <deployment-url>', `Target: ${to}. After a rollback, new pushes may no longer go to production automatically. Check the project settings`),
    ],
  },
  {
    label: 'Netlify',
    detect: hasAny('netlify.toml', '.netlify'),
    steps: (to) => [
      step('Publish the target deploy', null, `Open the target (${to}) under Deploys in the dashboard and choose Publish deploy`),
      step('Stop auto publishing', null, 'Lock auto publishing so that the next push does not overwrite the rollback before the fix is ready'),
    ],
  },
  {
    label: 'Docker Compose',
    detect: ({ repo }) => readdirSync(repo).some((name) => /^(?:docker-)?compose[^/]*\.ya?ml$/.test(name)),
    steps: (to) => [
      step('Set the target image tag', `export IMAGE_TAG=${to}`, 'Assumes the compose file reads the tag from a variable'),
      step('Pull the images', 'docker compose pull'),
      step('Recreate and start', 'docker compose up -d --no-build'),
      step('Check the status', 'docker compose ps && docker compose logs --tail=100'),
    ],
  },
  {
    label: 'npm package',
    detect: ({ pkg }) => !!pkg && !pkg.private && !!(pkg.main || pkg.exports || pkg.bin),
    steps: (to, { pkg }) => [
      step('Point the latest tag at the target', `npm dist-tag add ${pkg.name}@${to} latest`, 'Published versions cannot be changed. Avoid unpublish as a rule, because it breaks users'),
      step('Deprecate the faulty version', `npm deprecate ${pkg.name}@<faulty-version> "<reason and replacement version>"`),
      step('Publish a fixed version', null, 'Publish a new patch version for users who have already pinned the faulty one'),
    ],
  },
  {
    label: 'Git tag + server',
    detect: hasAny('.git'),
    steps: (to) => [
      step('Check the target tag', `git fetch --tags && git rev-parse ${to}`),
      step('Deploy the target', `<deploy-command> --ref ${to}`, 'Preferably rerun the CI/CD deploy job with the target tag (if done by hand, start over from npm ci with the lockfile of the target)'),
      step('Permanent fix', 'git revert <faulty-commit>', 'Revert on main so that the problem does not come back with the next deployment'),
    ],
  },
];

const MIGRATIONS = [
  {
    label: 'Prisma',
    detect: hasAny('prisma/migrations'),
    steps: [step('Consider rolling forward', null, 'Prisma Migrate has no automatic down migrations. Prepare and apply the reverse SQL. Bring the history of a failed migration back in line with `npx prisma migrate resolve --rolled-back <migration>`')],
  },
  {
    label: 'Drizzle',
    detect: hasAny('drizzle.config.ts', 'drizzle.config.js', 'drizzle.config.mjs'),
    steps: [step('Consider rolling forward', null, 'drizzle-kit does not generate down migrations. Revert the schema and create a new migration, or prepare the reverse SQL')],
  },
  {
    label: 'Knex',
    detect: hasAny('knexfile.js', 'knexfile.ts', 'knexfile.mjs', 'knexfile.cjs'),
    steps: [step('Check the migration status', 'npx knex migrate:status'), step('Roll back the last batch', 'npx knex migrate:rollback', 'Rolls back a whole batch. Use migrate:down for a single migration. Check beforehand that down() is implemented')],
  },
  {
    label: 'TypeORM',
    detect: hasDep('typeorm'),
    steps: [step('Check the migration status', 'npx typeorm migration:show -d <data-source>'), step('Go back one migration', 'npx typeorm migration:revert -d <data-source>', 'Check beforehand that down() is implemented')],
  },
  {
    label: 'Sequelize',
    detect: hasDep('sequelize'),
    steps: [step('Check the migration status', 'npx sequelize-cli db:migrate:status'), step('Go back one migration', 'npx sequelize-cli db:migrate:undo', 'Check beforehand that down() is implemented')],
  },
];

function render(to, context, deployment, migration) {
  const sections = [
    migration && ['Roll back the database (decide from the diff whether this comes before or after the application)', migration.steps],
    deployment && ['Roll back the application', deployment.steps(to, context)],
    ['Verification', [step('Smoke test the main user flows'), step('Confirm that the error rate is back to normal'), step('Tell everyone involved that the rollback is done, and open a postmortem')]],
  ].filter(Boolean);
  const renderStep = ({ title, command, note }) => [
    `- [ ] ${title}`,
    ...(command ? [`  ${FENCE}sh`, `  ${command}`, `  ${FENCE}`] : []),
    ...(note ? [`  > ${note}`] : []),
  ];
  return [
    `# Rollback runbook (target: ${to})`,
    '',
    `- Deployment method: ${deployment?.label ?? 'unknown (needs checking)'}`,
    `- Migrations: ${migration?.label ?? 'none / unknown'}`,
    '',
    '## 0. Decision criteria',
    '- [ ] The error rate / latency is over the threshold (threshold: <fill in>)',
    '- [ ] Rolling back is faster and safer than rolling forward (deploying a fix)',
    '- [ ] Decided by: <fill in> / Run by: <fill in> / Contact: <fill in>',
    ...sections.flatMap(([title, steps], i) => ['', `## ${i + 1}. ${title}`, ...steps.flatMap(renderStep)]),
  ].join('\n');
}

runCli(
  {
    description: 'Detects the deployment method and migration tool and prints a rollback runbook skeleton.',
    usage: 'rollback-guide.mjs [--to <target-version>] [--repo .]',
    version: VERSION,
    options: { to: { type: 'string', default: '<target-version>' }, repo: { type: 'string', default: '.' } },
  },
  ({ values: { to, repo } }) => {
    if (!existsSync(repo)) throw new CliError(`Path not found: ${repo}`);
    const pkg = readJsonIfExists(path.join(repo, 'package.json'));
    const context = { repo, pkg, deps: { ...pkg?.dependencies, ...pkg?.devDependencies } };
    const firstDetected = (candidates) => candidates.find((candidate) => candidate.detect(context));
    console.log(render(to, context, firstDetected(DEPLOYMENTS), firstDetected(MIGRATIONS)));
  },
);
