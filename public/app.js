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
const authTitle = document.getElementById('auth-title');
const authSubmit = document.getElementById('auth-submit');
const authToggle = document.getElementById('auth-toggle');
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
let widgetId = null;
let registerMode = false;
const AUTH_RULES = [
  [authForm.username, { minlength: '3', pattern: '[A-Za-z0-9_\\-]+' }],
  [authForm.password, { minlength: '8' }],
];

async function initTurnstile() {
  const res = await fetch('/api/config');
  const { turnstileSiteKey } = await res.json();
  const render = () => {
    widgetId = window.turnstile.render('#turnstile', {
      sitekey: turnstileSiteKey,
    });
  };
  if (window.turnstile) render();
  else window.addEventListener('load', render, { once: true });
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
  if (loggedIn)
    who.textContent = me.admin
      ? `${me.username} さん（管理者・回数無制限）`
      : `${me.username} さん（本日の残り ${me.remaining} 回）`;
  else result.hidden = true;
}

function setAuthMode(register) {
  registerMode = register;
  authTitle.textContent = register ? '会員登録' : 'ログイン';
  authSubmit.textContent = register ? '登録してログイン' : 'ログイン';
  authToggle.textContent = register ? 'ログインはこちら' : '会員登録はこちら';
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
}

authToggle.addEventListener('click', () => setAuthMode(!registerMode));

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.textContent = '';
  authSubmit.disabled = true;
  try {
    const res = await fetch(registerMode ? '/api/register' : '/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: authForm.username.value,
        password: authForm.password.value,
        turnstileToken: registerMode
          ? window.turnstile?.getResponse(widgetId)
          : undefined,
      }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? `エラーが発生しました（${res.status}）`);
    }
    authForm.reset();
    await refreshAccount();
  } catch (err) {
    authError.textContent = err.message;
  } finally {
    authSubmit.disabled = false;
    if (registerMode) window.turnstile?.reset(widgetId);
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
    turnstileToken: window.turnstile?.getResponse(widgetId),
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
    window.turnstile?.reset(widgetId);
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
initTurnstile();
refreshAccount();
