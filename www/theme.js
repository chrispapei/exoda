'use strict';
// Φορτώνει στο <head> για να μην αναβοσβήνει λάθος θέμα στην εκκίνηση.
// Χωρίς δική σου επιλογή, ακολουθεί το θέμα του κινητού.
(() => {
  const KEY = 'exoda-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* χωρίς αποθήκευση */ }

  function apply() {
    const dark = saved ? saved === 'dark' : system.matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#101116' : '#f5f5fa';
    // 'DARK' = ανοιχτόχρωμα εικονίδια στις μπάρες του Android, για σκούρο φόντο.
    window.Capacitor?.Plugins?.SystemBars?.setStyle({ style: dark ? 'DARK' : 'LIGHT' });
    const toggle = document.getElementById('theme-toggle');
    if (toggle) toggle.checked = dark;
  }

  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.getElementById('theme-toggle').addEventListener('change', event => {
      saved = event.target.checked ? 'dark' : 'light';
      try { localStorage.setItem(KEY, saved); } catch { /* ισχύει ως το κλείσιμο */ }
      apply();
    });
  });
})();
