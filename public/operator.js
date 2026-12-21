// 運営者の表示（利用規約・プライバシーポリシー・フッターで使う）。
// 運営者が変わったとき（移管など）はこのファイルだけを書き換える。
// data-operator="name" などの要素に、対応する値を文字列として入れる。
const OPERATOR = Object.freeze({
  name: '［運営者名］',
  contact: '［問い合わせ先］',
  contactUrl: '',
  established: '2026 年 12 月 21 日',
});

for (const el of document.querySelectorAll('[data-operator]')) {
  const key = el.dataset.operator;
  if (key === 'contact' && OPERATOR.contactUrl) {
    const a = document.createElement('a');
    a.href = OPERATOR.contactUrl;
    a.textContent = OPERATOR.contact;
    a.rel = 'noopener';
    el.replaceChildren(a);
  } else if (Object.hasOwn(OPERATOR, key)) {
    el.textContent = OPERATOR[key];
  }
}
