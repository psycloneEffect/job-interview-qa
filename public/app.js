import { marked } from '/vendor/marked.esm.js';
import DOMPurify from '/vendor/purify.es.mjs';

const form = document.getElementById('form');
const submit = document.getElementById('submit');
const result = document.getElementById('result');
const statusEl = document.getElementById('status');
const output = document.getElementById('output');
const downloadBtn = document.getElementById('download');
const copyBtn = document.getElementById('copy');

const authForm = document.getElementById('auth');
const authSubmit = document.getElementById('auth-submit');
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const registerOnly = [
  document.getElementById('register-note'),
  document.getElementById('username-hint'),
  document.getElementById('confirm-label'),
  document.getElementById('turnstile-auth'),
];
const authError = document.getElementById('auth-error');
const account = document.getElementById('account');
const who = document.getElementById('who');
const logoutBtn = document.getElementById('logout');

const TOOL_LABELS = {
  web_fetch: '求人ページを読み込み中…',
  web_search: '会社の公開情報を検索中…',
};
let markdown = '';
let dateStr = '';
let registerMode = false;
const AUTH_RULES = [
  [authForm.username, { minlength: '3', pattern: '[A-Za-z0-9_\\-]+' }],
  [authForm.password, { minlength: '8' }],
];

// Turnstile は会員登録用と生成用の 2 つのウィジェットを、それぞれのフォームの中に置く
const widgets = { auth: null, generate: null };
const sitekeyPromise = fetch('/api/config')
  .then((res) => res.json())
  .then((config) => config.turnstileSiteKey);
const turnstileReady = new Promise((resolve) => {
  if (document.readyState === 'complete') resolve();
  else window.addEventListener('load', () => resolve(), { once: true });
});

async function ensureWidget(name) {
  const sitekey = await sitekeyPromise;
  await turnstileReady;
  if (widgets[name] !== null || !window.turnstile?.render) return;
  widgets[name] = window.turnstile.render(`#turnstile-${name}`, {
    sitekey,
    theme: document.documentElement.dataset.theme ?? 'auto',
  });
}

// テーマを切り替えたら、表示済みの Turnstile を新しいテーマで描き直す
document.addEventListener('themechange', () => {
  for (const name of Object.keys(widgets)) {
    if (widgets[name] === null || !window.turnstile?.remove) continue;
    window.turnstile.remove(widgets[name]);
    widgets[name] = null;
    ensureWidget(name);
  }
});

const tokenOf = (name) =>
  widgets[name] === null
    ? undefined
    : window.turnstile.getResponse(widgets[name]);

function resetWidget(name) {
  if (widgets[name] !== null) window.turnstile?.reset(widgets[name]);
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}

function render() {
  output.innerHTML = DOMPurify.sanitize(marked.parse(markdown));
}

function fileName() {
  const m = markdown.match(/^#\s+(.+?)｜/m);
  const company = (m ? m[1] : '企業名不明').replace(/[\\/:*?"<>|\s]+/g, '_');
  return `${dateStr}_${company}_想定問答.md`;
}

function readPdf(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function parseSse(chunk, onEvent) {
  const lines = chunk.split('\n');
  let event = 'message';
  let data = '';
  for (const line of lines) {
    if (line.startsWith('event: ')) event = line.slice(7);
    else if (line.startsWith('data: ')) data += line.slice(6);
  }
  if (data) onEvent(event, JSON.parse(data));
}

async function refreshAccount() {
  const res = await fetch('/api/me');
  const me = await res.json();
  const loggedIn = Boolean(me.username);
  authForm.hidden = loggedIn;
  form.hidden = !loggedIn;
  account.hidden = !loggedIn;
  if (loggedIn) ensureWidget('generate');
  if (loggedIn)
    who.textContent =
      me.role === 'admin'
        ? `${me.username} さん（管理者・回数無制限）`
        : `${me.username} さん（本日の残り ${me.remaining} 回）`;
  else result.hidden = true;
}

function setAuthMode(register) {
  registerMode = register;
  tabLogin.setAttribute('aria-selected', String(!register));
  tabRegister.setAttribute('aria-selected', String(register));
  for (const el of registerOnly) el.hidden = !register;
  authForm.confirm.required = register;
  authSubmit.textContent = register ? '登録してログイン' : 'ログイン';
  authForm.password.autocomplete = register
    ? 'new-password'
    : 'current-password';
  // 入力規則は会員登録のときだけ課す（管理者アカウントは会員名の規則に合わないことがある）
  for (const [input, attrs] of AUTH_RULES) {
    for (const [name, value] of Object.entries(attrs)) {
      if (register) input.setAttribute(name, value);
      else input.removeAttribute(name);
    }
  }
  authError.textContent = '';
  if (register) ensureWidget('auth');
}

tabLogin.addEventListener('click', () => setAuthMode(false));
tabRegister.addEventListener('click', () => setAuthMode(true));

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.textContent = '';
  if (registerMode && authForm.password.value !== authForm.confirm.value) {
    authError.textContent = 'パスワード（確認）が一致しません。';
    return;
  }
  authSubmit.disabled = true;
  try {
    const res = await fetch(registerMode ? '/api/register' : '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: authForm.username.value,
        password: authForm.password.value,
        turnstileToken: registerMode ? tokenOf('auth') : undefined,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? `エラーが発生しました（${res.status}）`);
    }
    authForm.reset();
    setAuthMode(false);
    await refreshAccount();
  } catch (err) {
    authError.textContent = err.message;
  } finally {
    authSubmit.disabled = false;
    if (registerMode) resetWidget('auth');
  }
});

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  setAuthMode(false);
  await refreshAccount();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const pdf = fd.get('pdf');
  if (pdf && pdf.size > 5 * 1024 * 1024) {
    alert('PDF は 5MB 以内にしてください。');
    return;
  }
  const body = {
    jobUrl: fd.get('jobUrl')?.trim() || undefined,
    jobText: fd.get('jobText')?.trim() || undefined,
    careerNotes: fd.get('careerNotes')?.trim() || undefined,
    interviewRounds: Number(fd.get('interviewRounds')) || undefined,
    answerCount: Number(fd.get('answerCount')) || undefined,
    pdfBase64: pdf && pdf.size > 0 ? await readPdf(pdf) : undefined,
    turnstileToken: tokenOf('generate'),
  };

  markdown = '';
  output.innerHTML = '';
  result.hidden = false;
  submit.disabled = true;
  downloadBtn.disabled = true;
  copyBtn.disabled = true;
  setStatus('準備中…');

  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      await refreshAccount();
      throw new Error(
        'ログインの有効期限が切れました。もう一度ログインしてください。',
      );
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? `エラーが発生しました（${res.status}）`);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    let failed = false;
    let pendingRender = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        parseSse(chunk, (event, data) => {
          if (event === 'meta') {
            dateStr = data.date;
          } else if (event === 'status') {
            setStatus(TOOL_LABELS[data.tool] ?? '処理中…');
          } else if (event === 'delta') {
            markdown += data.text;
            setStatus('作成中…');
            if (!pendingRender) {
              pendingRender = true;
              requestAnimationFrame(() => {
                pendingRender = false;
                render();
              });
            }
          } else if (event === 'error') {
            failed = true;
            setStatus(data.message, true);
          }
        });
      }
    }
    render();
    if (!failed) setStatus('完了しました。');
    downloadBtn.disabled = markdown === '';
    copyBtn.disabled = markdown === '';
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    submit.disabled = false;
    resetWidget('generate');
    if (!form.hidden) refreshAccount();
  }
});

downloadBtn.addEventListener('click', () => {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName();
  a.click();
  URL.revokeObjectURL(a.href);
});

copyBtn.addEventListener('click', async () => {
  await navigator.clipboard.writeText(markdown);
  setStatus('クリップボードにコピーしました。');
});

setAuthMode(false);
refreshAccount();
