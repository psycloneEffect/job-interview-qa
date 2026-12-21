// ライト／ダークモードの切り替え。
// <head> で同期的に読み込み、描画前に data-theme を決めてちらつきを防ぐ。
// 選択は localStorage に保存し、未選択なら OS の設定（prefers-color-scheme）に従う。
(() => {
  const KEY = 'theme';
  const root = document.documentElement;
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  const stored = () => {
    try {
      const value = localStorage.getItem(KEY);
      return value === 'light' || value === 'dark' ? value : null;
    } catch {
      return null;
    }
  };

  const apply = (theme) => {
    root.dataset.theme = theme;
    const toggle = document.getElementById('theme-toggle');
    if (toggle) {
      const dark = theme === 'dark';
      toggle.setAttribute('aria-checked', String(dark));
      toggle.title = dark ? 'ライトモードに切り替え' : 'ダークモードに切り替え';
    }
    document.dispatchEvent(new CustomEvent('themechange', { detail: theme }));
  };

  apply(stored() ?? (media.matches ? 'dark' : 'light'));

  // 手動で選んでいないあいだは OS の切り替えに追従する
  media.addEventListener('change', (e) => {
    if (stored() === null) apply(e.matches ? 'dark' : 'light');
  });

  document.addEventListener('DOMContentLoaded', () => {
    const toggle = document.getElementById('theme-toggle');
    if (!toggle) return;
    apply(root.dataset.theme);
    toggle.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(KEY, next);
      } catch {
        // 保存できない環境（プライベートブラウズ等）でも切り替え自体は行う
      }
      apply(next);
    });
  });
})();
