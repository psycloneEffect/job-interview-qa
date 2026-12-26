/** doc-gen helper script: finds public functions and classes without JSDoc and generates JSDoc / TSDoc skeletons. */
import { FENCE, collectFiles, displayPath, isTestFile, oneOf, runCli } from '../../_shared/cli.mjs';
import { JsSource } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';

function undocumented(src, includeAll) {
  const isPublicName = (name) => name && !/^[_#]/.test(name);
  const exportedClasses = new Set(src.classes.filter((cls) => cls.exported).map((cls) => cls.name));
  const functions = src.functions.filter((fn) => {
    if (fn.hasDoc || !isPublicName(fn.name) || fn.name === 'constructor' || fn.kind === 'property') return false;
    if (fn.modifiers.includes('private') || fn.modifiers.includes('protected')) return false;
    if (includeAll) return !fn.parent;
    return fn.owner ? exportedClasses.has(fn.owner) : fn.exported !== null;
  });
  const classes = src.classes.filter((cls) =>
    isPublicName(cls.name) && (cls.exported || includeAll) && !src.jsdocBefore(cls.declStart));
  return [...functions, ...classes].sort((a, b) => a.start - b.start);
}

/** JSDoc includes types. TSDoc leaves types to the signature and writes only descriptions. */
function render(src, node, style) {
  const typed = style === 'jsdoc';
  const lines = [`TODO: the purpose of ${node.name} in one line.`];
  const tags = [];
  if (node.params) {
    node.params.forEach((param, i) => {
      const name = param.pattern ? (i === 0 ? 'options' : `options${i + 1}`) : param.name;
      const type = `${param.rest ? '...' : ''}${param.type ?? '*'}`;
      tags.push(typed ? `@param {${type}} ${param.optional ? `[${name}]` : name} TODO` : `@param ${name} - TODO`);
    });
    if (src.returnsValue(node) && node.returnType !== 'void') {
      tags.push(typed ? `@returns {${node.returnType ?? (node.async ? 'Promise<*>' : '*')}} TODO` : '@returns TODO');
    }
    for (const error of src.thrownErrors(node)) tags.push(typed ? `@throws {${error}} TODO: when it is thrown` : `@throws ${error} TODO: when it is thrown`);
  }
  if (tags.length > 0) lines.push('', ...tags);
  const lineStart = src.text.lastIndexOf('\n', node.declStart - 1) + 1;
  const indent = /^\s*/.exec(src.text.slice(lineStart, node.declStart))[0];
  return [`${indent}/**`, ...lines.map((line) => `${indent} *${line ? ` ${line}` : ''}`), `${indent} */`].join('\n');
}

runCli(
  {
    description: 'Lists public APIs without JSDoc and prints skeletons. --all also includes items that are not exported.',
    usage: 'doc-gen.mjs [path] [--style auto|jsdoc|tsdoc] [--all]',
    version: VERSION,
    options: { style: { type: 'string', default: 'auto' }, all: { type: 'boolean', default: false } },
    maxPositionals: 1,
  },
  ({ values, positionals: [target = '.'] }) => {
    oneOf('style', values.style, ['auto', 'jsdoc', 'tsdoc']);
    let count = 0;
    for (const file of collectFiles(target).filter((f) => !isTestFile(f))) {
      const src = JsSource.load(file);
      const style = values.style === 'auto' ? (/\.[cm]?tsx?$/.test(file) ? 'tsdoc' : 'jsdoc') : values.style;
      for (const node of undocumented(src, values.all)) {
        count++;
        const owner = node.owner ? `${node.owner}.` : '';
        console.log(`### ${displayPath(file)}:${src.lineAt(node.declStart)} \`${owner}${node.name}\`\n${FENCE}js\n${render(src, node, style)}\n${FENCE}`);
      }
    }
    console.error(`${count} undocumented`);
  },
);
