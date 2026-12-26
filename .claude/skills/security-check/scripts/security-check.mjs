/** security-check helper script: detects dangerous JS/TS code from the OWASP Top 10 perspective. */
import { JS_EXTENSIONS, collectFiles, displayPath, runCli, table } from '../../_shared/cli.mjs';
import { JsSource, SECRET_PATTERN } from '../../_shared/js-source.mjs';

const VERSION = '1.0.0';
const EXTENSIONS = [...JS_EXTENSIONS, '.vue', '.svelte', '.astro'];
const SEVERITIES = ['High', 'Medium', 'Low'];
/** Values that come from the request (Express / Koa / Fastify / Hono / Next.js) */
const REQUEST = String.raw`(?:req|request|ctx|c)\.(?:params|query|body|headers|cookies|url|req|request|nextUrl)`;

// To add a rule, add one entry to this array. pattern counts only matches that start outside comments and strings.
// With requires, the rule applies only if something in the file matches it (avoids unrelated methods with the same name).
const RULES = [
  {
    id: 'SC001', owasp: 'A03 Injection', severity: 'High',
    pattern: /\b(?:execute|query|raw|\$queryRawUnsafe|\$executeRawUnsafe)\s*\(\s*(?:`[^`]*\$\{|["'][^"'\n]*["']\s*\+)/gi,
    message: 'SQL built by string concatenation or a template. Use placeholders (tagged sql`...` is exempt)',
  },
  {
    id: 'SC002', owasp: 'A03 Injection', severity: 'High',
    pattern: /(?<![.\w$])eval\s*\(|\bnew\s+Function\s*\(|\bset(?:Timeout|Interval)\s*\(\s*["'`]|\bvm\.runIn\w+\s*\(/g,
    message: 'A string is executed as code. If external input reaches it, that is arbitrary code execution',
  },
  {
    id: 'SC003', owasp: 'A03 Injection', severity: 'High',
    pattern: /\b(?:child_process|cp)\.exec(?:Sync)?\s*\(|(?<![.\w$])exec(?:Sync)?\s*\(|\bshell\s*:\s*true\b/g,
    requires: /\bchild_process\b|\bshell\s*:\s*true\b/,
    message: 'Command run through a shell. Pass an argument array to execFile / spawn instead',
  },
  {
    id: 'SC004', owasp: 'A03 Injection (NoSQL)', severity: 'High',
    pattern: new RegExp(String.raw`\.(?:find|findOne|findOneAndUpdate|updateOne|updateMany|deleteOne|deleteMany|where)\s*\(\s*${REQUEST}\b`, 'g'),
    message: 'A request object is used directly as a query filter. Operators such as { $ne: null } can be injected',
  },
  {
    id: 'SC005', owasp: 'A03 Injection (XSS)', severity: 'Medium',
    pattern: /\.(?:innerHTML|outerHTML)\s*\+?=(?!=)|\bdangerouslySetInnerHTML\b|\bv-html\s*=|\{@html\b|\bset:html\s*=|\.insertAdjacentHTML\s*\(|\bdocument\.write(?:ln)?\s*\(/g,
    message: 'HTML inserted without escaping. Use textContent, or sanitize with DOMPurify or similar',
  },
  {
    id: 'SC006', owasp: 'A02 Cryptographic Failures', severity: 'Medium',
    pattern: /\bcreateHash\s*\(\s*["'`](?:md5|sha1)["'`]/gi,
    message: 'Weak hash. Use argon2 / bcrypt / scrypt for passwords, and SHA-256 or stronger for integrity checks',
  },
  {
    id: 'SC007', owasp: 'A02 Cryptographic Failures', severity: 'Medium',
    pattern: /\b\w*(?:token|secret|password|session|nonce|otp|salt)\w*\s*[:=][^;\n]*\bMath\.random\s*\(/gi,
    message: 'Math.random is predictable. Use crypto.randomUUID / randomBytes / getRandomValues',
  },
  {
    id: 'SC008', owasp: 'A07 Identification and Authentication Failures', severity: 'High',
    pattern: SECRET_PATTERN,
    message: 'Hard-coded credentials',
  },
  {
    id: 'SC009', owasp: 'A07 Identification and Authentication Failures', severity: 'Medium',
    pattern: /\brejectUnauthorized\s*:\s*false\b|\bNODE_TLS_REJECT_UNAUTHORIZED\b["'\]]*\s*=/g,
    message: 'TLS certificate verification disabled',
  },
  {
    id: 'SC010', owasp: 'A07 Identification and Authentication Failures', severity: 'High',
    pattern: /\bjwt\.decode\s*\(|\balgorithms?\s*:\s*\[?\s*["'`]none["'`]/gi,
    message: 'The JWT signature may not be verified. Use verify instead of decode, and pin algorithms',
  },
  {
    id: 'SC011', owasp: 'A07 Identification and Authentication Failures', severity: 'Medium',
    pattern: /\b(?:localStorage|sessionStorage)\.setItem\s*\(\s*["'`][^"'`\n]*(?:token|jwt|secret|session)|\bhttpOnly\s*:\s*false\b/gi,
    message: 'An auth token is stored where JavaScript can read it, so XSS can steal it. Use an HttpOnly + Secure cookie',
  },
  {
    id: 'SC012', owasp: 'A01 Broken Access Control', severity: 'High',
    pattern: new RegExp(String.raw`\b(?:readFile|readFileSync|createReadStream|sendFile|unlink|writeFile|join|resolve)\s*\([^;\n]*\b${REQUEST}\b`, 'g'),
    message: 'A file is accessed with a path from the request. After resolving it, check that it stays inside the base directory (path traversal)',
  },
  {
    id: 'SC013', owasp: 'A01 Broken Access Control', severity: 'Medium',
    pattern: new RegExp(String.raw`\bredirect\s*\(\s*(?:\d+\s*,\s*)?${REQUEST}\b`, 'g'),
    message: 'Redirect to a URL from the request (open redirect). Validate it against an allowlist',
  },
  {
    id: 'SC014', owasp: 'A08 Software and Data Integrity Failures', severity: 'High',
    pattern: new RegExp(String.raw`(?:\.merge|\.defaultsDeep|\bmerge|\bdeepmerge|\bextend)\s*\([^;\n]*\b${REQUEST}\b|\bunserialize\s*\(`, 'g'),
    message: 'Deep merge or deserialization of external input. Risk of prototype pollution through __proto__, or arbitrary code execution',
  },
  {
    id: 'SC015', owasp: 'A05 Security Misconfiguration', severity: 'Medium',
    pattern: /["'`]?Access-Control-Allow-Origin["'`]?\s*[,:]\s*["'`]\*|\borigin\s*:\s*(?:["'`]\*["'`]|true\b)|(?<![.\w$])cors\s*\(\s*\)/gi,
    message: 'CORS configuration that allows any origin',
  },
  {
    id: 'SC016', owasp: 'A10 SSRF', severity: 'Medium',
    pattern: new RegExp(String.raw`(?<![.\w$])(?:fetch|got|axios(?:\.\w+)?)\s*\(\s*${REQUEST}\b`, 'g'),
    message: 'The server may be fetching a URL from the request. Restrict destinations with an allowlist',
  },
];

/** Whether this is itself the definition of a method with the same name, such as `exec(args) { ... }`. */
const isDefinition = (src, at) => src.functions.some((fn) => fn.kind === 'method' && at >= fn.start && at < fn.bodyStart);

runCli(
  {
    description: 'Detects dangerous code from the OWASP Top 10 (2021) perspective. Exits with code 1 if any finding is High.',
    usage: 'security-check.mjs [path ...]',
    version: VERSION,
    maxPositionals: Infinity,
  },
  ({ positionals }) => {
    const files = (positionals.length > 0 ? positionals : ['.']).flatMap((target) => collectFiles(target, EXTENSIONS));
    const findings = files.flatMap((file) => {
      const src = JsSource.load(file);
      return RULES.filter((rule) => !rule.requires || rule.requires.test(src.text)).flatMap((rule) =>
        [...src.matches(rule.pattern)].filter((m) => !isDefinition(src, m.index)).map((m) => ({ ...rule, file, line: src.lineAt(m.index) })));
    });
    if (findings.length === 0) {
      console.log('No findings from pattern detection (design-level risks still need a separate check).');
      return 0;
    }
    findings.sort((a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.file.localeCompare(b.file) || a.line - b.line);
    console.log(table(
      ['Severity', 'OWASP', 'Location', 'Rule', 'Finding'],
      findings.map((f) => [f.severity, f.owasp, `${displayPath(f.file)}:${f.line}`, f.id, f.message]),
    ));
    return findings.some((f) => f.severity === 'High') ? 1 : 0;
  },
);
