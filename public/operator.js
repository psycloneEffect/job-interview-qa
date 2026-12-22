// 運営者の表示（利用規約・プライバシーポリシー・フッターで使う）。
// 運営者が変わったときはこのファイルだけを書き換える。
// data-operator="name" などの要素に、対応する値を文字列として入れる。
const OPERATOR = Object.freeze({
  name: 'psycloneEffect',
  contact: 'GitHub Issues',
  contactUrl: 'https://github.com/psycloneEffect/job-interview-qa/issues',
  // 問い合わせ先が公開の場のときの注意。不要になったら空文字にする
  contactNote:
    '（公開の場です。パスワード・氏名・連絡先・入力した求人票や経歴などは書かないでください）',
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
