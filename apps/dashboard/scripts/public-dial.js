// The public page never requests microphone access or starts a phone call.
(() => {
  mountDialPad(document.querySelector('.dd-dial'), codes, document.documentElement.lang === 'fr');
  const preview = document.querySelector('#preview-box');
  preview.onclose = () => { document.querySelector('#preview-number').textContent = ''; };
  document.querySelector('#preview-access').onclick = () => preview.close();
})();
