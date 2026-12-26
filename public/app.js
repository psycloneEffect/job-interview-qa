import { marked } from '/vendor/marked.esm.js';
import DOMPurify from '/vendor/purify.es.mjs';
import { toDocx, toPdf } from '/export.js';
import { MAX_FILES, MAX_TOTAL_BYTES, readDocument } from '/extract.js';

const form = document.getElementById('form');
const submit = document.getElementById('submit');
const result = document.getElementById('result');
const statusEl = document.getElementById('status');
const output = document.getElementById('output');
const docxBtn = document.getElementById('download-docx');
const pdfBtn = document.getElementById('download-pdf');
const copyBtn = document.getElementById('copy');

const authForm = document.getElementById('auth');
const authSubmit = document.getElementById('auth-submit');
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const tabInvite = document.getElementById('tab-invite');
const registerOnly = [
  document.getElementById('register-note'),
  document.getElementById('username-hint'),
  document.getElementById('confirm-label'),
  document.getElementById('consent-label'),
];
const inviteOnly = [
  document.getElementById('invite-note'),
  document.getElementById('invite-label'),
];
const passwordOnly = [
  document.getElementById('username-label'),
  document.getElementById('password-label'),
];
const turnstileAuth = document.getElementById('turnstile-auth');
const authError = document.getElementById('auth-error');
const account = document.getElementById('account');
const who = document.getElementById('who');
const logoutBtn = document.getElementById('logout');

const TOOL_LABELS = {
  web_fetch: '求人ページを読み込み中…',
  web_search: '会社の公開情報を検索中…',
};
const INTERRUPTED =
  '途中で止まりました。最後まで作成できていません。通信環境を確認して、もう一度お試しください。';
let markdown = '';
let dateStr = '';
/** ログイン画面のタブ: 'login' | 'register' | 'invite' */
let authMode = 'login';
/** ログイン中の情報（/api/me の応答）。未ログインなら null */
let current = null;
/** 生成の通信を途中で止めるためのもの。生成していなければ null */
let generating = null;
const AUTH_RULES = [
  [authForm.username, { minlength: '3', pattern: '[A-Za-z0-9_\\-]+' }],
  [authForm.password, { minlength: '8' }],
];

// Turnstile は会員登録用と生成用の 2 つのウィジェットを、それぞれのフォームの中に置く
const widgets = { auth: null, generate: null };
const configPromise = fetch('/api/config').then((res) => res.json());
const sitekeyPromise = configPromise.then((config) => config.turnstileSiteKey);
configPromise.then((config) => {
  tabInvite.hidden = !config.inviteEnabled;
});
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

/** 生成中のホイールを出す・止める。見た目は style.css の #result[aria-busy='true'] で決める。 */
function setBusy(busy) {
  result.setAttribute('aria-busy', String(busy));
}

function render() {
  output.innerHTML = DOMPurify.sanitize(marked.parse(markdown));
}

/** 保存ファイル名（拡張子なし）。PDF の文書タイトルにも使う。 */
function baseName() {
  const m = markdown.match(/^#\s+(.+?)｜/m);
  const company = (m ? m[1] : '企業名不明').replace(/[\\/:*?"<>|\s]+/g, '_');
  return `${dateStr}_${company}_想定問答`;
}

function setExportEnabled(enabled) {
  for (const btn of [docxBtn, pdfBtn, copyBtn]) btn.disabled = !enabled;
}

function readPdf(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// 応募者の資料（最大 4 件、合計 10MB）。選んだ時点で読み、結果を覚えておく。
// input の選択は毎回置き換わるので、一覧は自前の配列で持ち、何回かに分けて追加できるようにする。
const docInput = document.getElementById('documents');
const docList = document.getElementById('document-list');
/** @type {{ file: File, result: Promise<object | Error>, note: string, failed: boolean }[]} */
let docs = [];

const formatSize = (bytes) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))}KB`
    : `${(bytes / 1024 / 1024).toFixed(1)}MB`;

const totalBytes = () => docs.reduce((sum, d) => sum + d.file.size, 0);

function renderDocs() {
  docList.replaceChildren(
    ...docs.map((doc, i) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.className = 'file-name';
      name.textContent = `${doc.file.name}（${formatSize(doc.file.size)}）`;
      const note = document.createElement('span');
      note.className = doc.failed ? 'file-note error' : 'file-note';
      note.textContent = doc.note;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'file-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${doc.file.name} を外す`);
      remove.addEventListener('click', () => {
        docs.splice(i, 1);
        renderDocs();
      });
      li.append(name, note, remove);
      return li;
    }),
  );
  docList.hidden = docs.length === 0;
}

function addDocument(file) {
  const doc = { file, note: '読み込み中…', failed: false, result: null };
  doc.result = readDocument(file).then(
    (value) => {
      doc.note = value.text
        ? `読み込みました（${value.text.length.toLocaleString()} 文字）`
        : 'PDF をそのまま送ります';
      renderDocs();
      return value;
    },
    (err) => {
      doc.note = err.message;
      doc.failed = true;
      renderDocs();
      return err;
    },
  );
  docs.push(doc);
}

docInput.addEventListener('change', () => {
  const files = [...docInput.files];
  docInput.value = '';
  const messages = [];
  for (const file of files) {
    if (docs.length >= MAX_FILES) {
      messages.push(`添付できるのは ${MAX_FILES} 件までです。`);
      break;
    }
    if (totalBytes() + file.size > MAX_TOTAL_BYTES) {
      messages.push(
        `${file.name} を足すと合計 10MB を超えるため、追加しませんでした。`,
      );
      continue;
    }
    addDocument(file);
  }
  renderDocs();
  if (messages.length > 0) alert(messages.join('\n'));
});

/** 資料を API の documents にする。読めなかったものがあれば Error を投げる。 */
async function documentFields() {
  const documents = [];
  for (const doc of docs) {
    const value = await doc.result;
    if (value instanceof Error) {
      throw new Error(
        `${doc.file.name}: ${value.message}（× で外してください）`,
      );
    }
    documents.push({ name: doc.file.name, ...value });
  }
  return documents.length > 0 ? { documents } : {};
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

/** 入力・添付・生成結果を消す。共用 PC で前の人の内容を次の人に見せないため。 */
function clearWorkspace() {
  generating?.abort();
  form.reset();
  docs = [];
  renderDocs();
  markdown = '';
  output.innerHTML = '';
  result.hidden = true;
  setExportEnabled(false);
  setStatus('');
}

function showInviteExpired() {
  setAuthMode('invite');
  authError.textContent =
    'ログアウトしました。続けるには、もう一度招待コードを入力してください。';
}

/**
 * 進行中の /api/me とログアウト中の印。/api/me は招待コードの Cookie を延ばすので、ログアウトと重なると
 * ログイン状態に戻ってしまう。ログアウトは進行中の /api/me を待ち、その間は新しく呼ばない。
 */
let loggingOut = false;
let refreshing = Promise.resolve();

function refreshAccount() {
  refreshing = refreshing.catch(() => null).then(loadAccount);
  return refreshing;
}

async function loadAccount() {
  if (loggingOut) return;
  const res = await fetch('/api/me');
  const me = await res.json();
  const loggedIn = Boolean(me.username);
  // 招待コードのセッションが切れたか、別の人に替わったら、前の人の内容を残さない
  if (current && current.username !== me.username) {
    if (loggedIn || current.role === 'code') clearWorkspace();
    if (!loggedIn && current.role === 'code') showInviteExpired();
  }
  current = loggedIn ? me : null;
  lastRenewal = Date.now();
  authForm.hidden = loggedIn;
  form.hidden = !loggedIn;
  account.hidden = !loggedIn;
  if (loggedIn) ensureWidget('generate');
  if (loggedIn) who.textContent = accountLabel(me);
  else result.hidden = true;
}

/** ログイン中の表示。招待アカウントは共有アカウント名を出さず「施設利用者」と表示する。 */
function accountLabel(me) {
  if (me.role === 'admin') return `${me.username} さん（管理者・回数無制限）`;
  if (me.role === 'code')
    return `施設利用者 ${me.label}（本日の残り ${me.remaining} 回）`;
  if (me.role === 'invite')
    return `施設利用者（本日の残り ${me.remaining} 回）`;
  return `${me.username} さん（本日の残り ${me.remaining} 回）`;
}

function setAuthMode(mode) {
  authMode = mode;
  const register = mode === 'register';
  const invite = mode === 'invite';
  tabLogin.setAttribute('aria-selected', String(mode === 'login'));
  tabRegister.setAttribute('aria-selected', String(register));
  tabInvite.setAttribute('aria-selected', String(invite));
  for (const el of registerOnly) el.hidden = !register;
  for (const el of inviteOnly) el.hidden = !invite;
  for (const el of passwordOnly) el.hidden = invite;
  turnstileAuth.hidden = mode === 'login';
  authForm.username.required = !invite;
  authForm.password.required = !invite;
  authForm.inviteCode.required = invite;
  authForm.confirm.required = register;
  authForm.consent.required = register;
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
  if (mode !== 'login') ensureWidget('auth');
}

tabLogin.addEventListener('click', () => setAuthMode('login'));
tabRegister.addEventListener('click', () => setAuthMode('register'));
tabInvite.addEventListener('click', () => setAuthMode('invite'));

/** タブに応じたログイン・登録の送信内容。 */
function authBody() {
  if (authMode === 'invite')
    return {
      inviteCode: authForm.inviteCode.value,
      turnstileToken: tokenOf('auth'),
    };
  const body = {
    username: authForm.username.value,
    password: authForm.password.value,
  };
  if (authMode === 'login') return body;
  return {
    ...body,
    turnstileToken: tokenOf('auth'),
    consent: authForm.consent.checked,
  };
}

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.textContent = '';
  if (
    authMode === 'register' &&
    authForm.password.value !== authForm.confirm.value
  ) {
    authError.textContent = 'パスワード（確認）が一致しません。';
    return;
  }
  authSubmit.disabled = true;
  try {
    const res = await fetch(
      authMode === 'register' ? '/api/register' : '/api/login',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(authBody()),
      },
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? `エラーが発生しました（${res.status}）`);
    }
    // ブラウザが復元した前の人の入力が残っていることがあるので、招待コードでは必ず消してから始める
    if (authMode === 'invite') clearWorkspace();
    resetWidget('auth');
    authForm.reset();
    setAuthMode('login');
    await refreshAccount();
  } catch (err) {
    authError.textContent = err.message;
  } finally {
    authSubmit.disabled = false;
    if (authMode !== 'login') resetWidget('auth');
  }
});

async function logout() {
  loggingOut = true;
  const invited = current?.role === 'code';
  // 通信に失敗しても画面の内容は残さない
  clearWorkspace();
  await refreshing.catch(() => null);
  current = null;
  await fetch('/api/logout', { method: 'POST' }).catch(() => null);
  loggingOut = false;
  tabs.postMessage('logout');
  setAuthMode(invited ? 'invite' : 'login');
  await refreshAccount();
}

logoutBtn.addEventListener('click', logout);

// 招待コード（共用 PC）では、操作がないまま一定時間たったらログアウトする。
// 操作しているあいだは /api/me を呼んでセッションを延ばす。同じブラウザの別タブでの操作も数える。
const RENEW_MS = 5 * 60 * 1000;
const CHECK_MS = 30 * 1000;
const tabs = new BroadcastChannel('job-interview-qa');
let lastActivity = Date.now();
let lastRenewal = Date.now();
let lastShared = 0;

function noteActivity() {
  // 止まっていた PC に戻った直後の操作で、期限切れを帳消しにしない
  if (checkIdle()) return;
  lastActivity = Date.now();
  if (current?.role === 'code' && lastActivity - lastShared > CHECK_MS) {
    lastShared = lastActivity;
    tabs.postMessage('activity');
  }
}

/** 無操作の期限を過ぎていればログアウトする。過ぎていたら true。 */
function checkIdle() {
  if (loggingOut || current?.role !== 'code') return false;
  if (generating) lastActivity = Date.now();
  if (Date.now() - lastActivity < current.idleMs) return false;
  logout().then(showInviteExpired);
  return true;
}

tabs.addEventListener('message', ({ data }) => {
  if (data === 'activity') lastActivity = Date.now();
  else if (data === 'logout') {
    clearWorkspace();
    refreshAccount();
  }
});

for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'input'])
  document.addEventListener(type, noteActivity, { passive: true });
document.addEventListener('visibilitychange', checkIdle);
setInterval(() => {
  if (checkIdle() || loggingOut || current?.role !== 'code') return;
  if (lastActivity > lastRenewal && Date.now() - lastRenewal > RENEW_MS)
    refreshAccount();
}, CHECK_MS);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(form);
  const pdf = fd.get('pdf');
  if (pdf && pdf.size > 5 * 1024 * 1024) {
    alert('PDF は 5MB 以内にしてください。');
    return;
  }
  let documents;
  try {
    documents = await documentFields();
  } catch (err) {
    alert(err.message);
    return;
  }
  const body = {
    ...documents,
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
  const controller = new AbortController();
  generating = controller;
  setExportEnabled(false);
  setStatus('準備中…');
  setBusy(true);

  try {
    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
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
    // done か error を受け取ったか。どちらも無いまま通信が終わったら、途中で切れている
    let ended = false;
    let pendingRender = false;
    for (;;) {
      const { value, done } = await reader.read().catch((err) => {
        if (controller.signal.aborted) throw err;
        return { done: true };
      });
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
            ended = true;
            setBusy(false);
            setStatus(data.message, true);
          } else if (event === 'done') {
            ended = true;
          }
        });
      }
    }
    render();
    if (!ended) setStatus(INTERRUPTED, true);
    else if (!failed) setStatus('完了しました。');
    setExportEnabled(markdown !== '');
  } catch (err) {
    // ログアウトで止めたときは、消した画面に何も出さない
    if (!controller.signal.aborted) setStatus(err.message, true);
  } finally {
    // 完了・エラー・接続切れ・ログアウトのどれで終わっても、ここで必ず止める
    setBusy(false);
    generating = null;
    submit.disabled = false;
    resetWidget('generate');
    if (!form.hidden) refreshAccount();
  }
});

docxBtn.addEventListener('click', async () => {
  docxBtn.disabled = true;
  setStatus('Word ファイルを作成中…');
  try {
    const blob = await toDocx(markdown, (md) => marked.lexer(md));
    saveBlob(blob, `${baseName()}.docx`);
    setStatus('Word ファイルを保存しました。');
  } catch (err) {
    setStatus(`Word ファイルを作成できませんでした（${err.message}）`, true);
  } finally {
    docxBtn.disabled = false;
  }
});

/** Blob をファイルとして保存させる。 */
function saveBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// PDF はブラウザの中で直接作って保存する（印刷ダイアログやプリンターの選択を経ない）
pdfBtn.addEventListener('click', async () => {
  pdfBtn.disabled = true;
  setStatus(
    'PDF ファイルを作成中…（初回はフォントの読み込みに少し時間がかかります）',
  );
  try {
    const name = baseName();
    const blob = await toPdf(markdown, (md) => marked.lexer(md), name);
    saveBlob(blob, `${name}.pdf`);
    setStatus('PDF ファイルを保存しました。');
  } catch (err) {
    setStatus(`PDF ファイルを作成できませんでした（${err.message}）`, true);
  } finally {
    pdfBtn.disabled = false;
  }
});

// 書式付き（見出し・太字・表）でコピーし、Word やメールにそのまま貼り付けられるようにする
copyBtn.addEventListener('click', async () => {
  const html = output.innerHTML;
  const text = output.innerText;
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([text], { type: 'text/plain' }),
      }),
    ]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
  setStatus('クリップボードにコピーしました。');
});

/**
 * 提供終了の予定があればお知らせを出し、終了後は案内だけの画面にする。終了後なら true。
 * 受付を止めるのはサーバー側（/api/* が 410 を返す）で、ここは表示だけを切り替える。
 */
async function showServiceEnd() {
  const { serviceEnd } = await configPromise;
  if (!serviceEnd) return false;
  for (const el of document.querySelectorAll('[data-service-end]'))
    el.textContent = serviceEnd.label;
  document.getElementById('end-notice').hidden = serviceEnd.closed;
  document.getElementById('closed').hidden = !serviceEnd.closed;
  if (serviceEnd.closed) {
    for (const el of document.querySelectorAll('.hero, .steps, main'))
      el.hidden = true;
  }
  return serviceEnd.closed;
}

setAuthMode('login');
// 設定を読めなかったときは、これまでどおりの画面を出す
if (!(await showServiceEnd().catch(() => false))) refreshAccount();
