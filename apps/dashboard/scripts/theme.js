(() => {
  try {
    if (localStorage.getItem('damdam.theme')==='dark') document.documentElement.dataset.theme='dark';
  } catch { /* Use the default palette without storage. */ }
})();
