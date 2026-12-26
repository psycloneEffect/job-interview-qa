/** test-gen helper script: generates a Vitest / Jest / node:test skeleton from a JS/TS module. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { oneOf, readJsonIfExists, runCli } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
const BUILTIN_ERRORS = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'URIError', 'EvalError', 'AggregateError', 'DOMException']);

/** Defines only what differs between frameworks. */
const FRAMEWORKS = {
  vitest: {
    imports: "import { describe, expect, it } from 'vitest';",
    equal: (actual) => `expect(${actual}).toEqual(expected);`,
    throws: (call, error, isAsync) =>
      isAsync ? `await expect(${call}).rejects.toThrow(${error});` : `expect(() => ${call}).toThrow(${error});`,
  },
  jest: {
    imports: "import { describe, expect, it } from '@jest/globals';",
    equal: (actual) => `expect(${actual}).toEqual(expected);`,
    throws: (call, error, isAsync) =>
      isAsync ? `await expect(${call}).rejects.toThrow(${error});` : `expect(() => ${call}).toThrow(${error});`,
  },
  node: {
    imports: "import assert from 'node:assert/strict';\nimport { describe, it } from 'node:test';",
    equal: (actual) => `assert.deepEqual(${actual}, expected);`,
    throws: (call, error, isAsync) =>
      isAsync ? `await assert.rejects(${call}, ${error});` : `assert.throws(() => ${call}, ${error});`,
  },
};

/** Walks up from the target file to find package.json and detects the test framework in use. */
function detectFramework(file) {
  for (let dir = path.dirname(path.resolve(file)); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    if (existsSync(manifest)) {
      const pkg = readJsonIfExists(manifest) ?? {};
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const script = pkg.scripts?.test ?? '';
      if (deps.vitest || script.includes('vitest')) return 'vitest';
      if (deps.jest || script.includes('jest')) return 'jest';
      if (/node\b.*--test/.test(script)) return 'node';
    }
    if (dir === path.dirname(dir)) return 'vitest';
  }
}

function argumentNames(fn) {
  return fn.params.map((param, i) => {
    const name = param.pattern ? (i === 0 ? 'options' : `options${i + 1}`) : param.name;
    return { name, call: param.rest ? `...${name}` : name };
  });
}

function renderCases(fn, errors, target, setup, framework) {
  const args = argumentNames(fn);
  const isAsync = fn.async || /^Promise\b/.test(fn.returnType ?? '');
  const call = `${target}(${args.map((arg) => arg.call).join(', ')})`;
  const fields = [...args.map((arg) => arg.name), 'expected'];
  const lines = [
    `  const cases = [`,
    `    { title: 'happy path', ${fields.map((name) => `${name}: TODO('${name}')`).join(', ')} },`,
    `  ];`,
    `  for (const { title, ${fields.join(', ')} } of cases) {`,
    `    it(title, ${isAsync ? 'async ' : ''}() => {`,
    ...setup.map((line) => `      ${line}`),
    `      ${framework.equal(isAsync ? `await ${call}` : call)}${fn.returnType ? ` // returns: ${fn.returnType}` : ''}`,
    `    });`,
    `  }`,
  ];
  for (const error of errors) {
    const invalidCall = `${target}(${args.length > 0 ? "TODO('input that throws')" : ''})`;
    lines.push(
      '',
      `  it('TODO: when does it throw ${error}', ${isAsync ? 'async ' : ''}() => {`,
      ...setup.map((line) => `    ${line}`),
      `    ${framework.throws(invalidCall, error, isAsync)}`,
      `  });`,
    );
  }
  return lines;
}

function renderImports(src, specifier, targets) {
  const named = targets
    .filter((t) => t.exported !== 'default')
    .map((t) => (t.exportedAs && t.exportedAs !== t.name ? `${t.exportedAs} as ${t.name}` : t.name));
  const byDefault = targets.find((t) => t.exported === 'default')?.name;
  const clause = [byDefault, named.length > 0 ? `{ ${[...new Set(named)].sort().join(', ')} }` : null].filter(Boolean).join(', ');
  return `import ${clause} from '${specifier}';`;
}

function generate(src, frameworkName, specifier) {
  const framework = FRAMEWORKS[frameworkName];
  const isPublic = (fn) => !/^[_#]/.test(fn.name) && !fn.modifiers.some((m) => m === 'private' || m === 'protected');
  const topLevel = (node) => !src.enclosingFunction(node.start) && !src.classes.some((c) => c !== node && node.start > c.bodyStart && node.start < c.bodyEnd);
  let functions = src.functions.filter((fn) => fn.name && (fn.kind === 'function' || fn.kind === 'arrow') && topLevel(fn));
  let classes = src.classes.filter((cls) => cls.name && topLevel(cls));
  if ([...functions, ...classes].some((node) => node.exported)) {
    functions = functions.filter((fn) => fn.exported);
    classes = classes.filter((cls) => cls.exported);
  }
  if (functions.length + classes.length === 0) return null;

  const imported = new Set([...functions, ...classes].map((node) => node.name));
  const blocks = functions.map((fn) =>
    [`describe('${fn.name}', () => {`, ...renderCases(fn, src.thrownErrors(fn), fn.name, [], framework), '});'].join('\n'));
  const unknownErrors = new Set(functions.flatMap((fn) => src.thrownErrors(fn)));
  for (const cls of classes) {
    for (const method of src.functions.filter((fn) => fn.owner === cls.name && fn.name !== 'constructor' && isPublic(fn) && /^[\w$]+$/.test(fn.name))) {
      if (method.modifiers.some((m) => m === 'get' || m === 'set')) continue;
      const isStatic = method.modifiers.includes('static');
      const setup = isStatic ? [] : [`const sut = new ${cls.name}(); // TODO: inject fakes for dependencies`];
      const errors = src.thrownErrors(method);
      errors.forEach((error) => unknownErrors.add(error));
      blocks.push([
        `describe('${cls.name}${isStatic ? '.' : '#'}${method.name}', () => {`,
        ...renderCases(method, errors, `${isStatic ? cls.name : 'sut'}.${method.name}`, setup, framework),
        '});',
      ].join('\n'));
    }
  }
  const needsImport = [...unknownErrors].filter((name) => !BUILTIN_ERRORS.has(name) && !imported.has(name));
  return [
    `// Test skeleton for ${path.basename(src.path)} (test-gen ${VERSION}). It fails until every TODO(...) is filled in.`,
    framework.imports,
    renderImports(src, specifier, [...functions, ...classes]),
    ...needsImport.map((name) => `// TODO: import ${name}`),
    '',
    'const TODO = (what) => {',
    '  throw new Error(`Not filled in: ${what}`);',
    '};',
    '',
    blocks.join('\n\n'),
  ].join('\n');
}

runCli(
  {
    description: 'Writes a test skeleton to standard output. Without --framework, the framework is detected from package.json.',
    usage: "test-gen.mjs <file> [--framework vitest|jest|node] [--import-path '../src/foo.js']",
    version: VERSION,
    options: { framework: { type: 'string' }, 'import-path': { type: 'string' } },
    minPositionals: 1,
    maxPositionals: 1,
  },
  ({ values, positionals: [file] }) => {
    const framework = values.framework ? oneOf('framework', values.framework, Object.keys(FRAMEWORKS)) : detectFramework(file);
    // In TypeScript ESM, imports use .js even when the source is .ts
    const compiled = path.basename(file).replace(/\.([cm]?)tsx?$/, '.$1js');
    const output = generate(JsSource.load(file), framework, values['import-path'] ?? `./${compiled}`);
    if (!output) {
      console.error('No functions or classes to test were found.');
      return 1;
    }
    console.log(output);
    return 0;
  },
);
