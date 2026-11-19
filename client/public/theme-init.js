(function () {
  try {
    var storedTheme = localStorage.getItem('app_theme') || localStorage.getItem('theme');
    var theme = storedTheme;
    if (theme !== 'dark' && theme !== 'light') {
      theme = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {}
})();
