(function () {
'use strict';
const archive = new URLSearchParams(location.search).get('archive');
if (!archive || !/^[a-f0-9-]{36}$/.test(archive)) return;
const label = document.createElement('label');
label.textContent = 'DeepSeek API key';
const input = document.createElement('input');
input.type = 'password';
input.placeholder = 'API key';
input.autocomplete = 'off';
input.spellcheck = false;
input.setAttribute('aria-label', 'DeepSeek API key');
label.append(input);
document.querySelector('#edp').prepend(label);
window.MotionStudioKey = {
  headers: () => input.value.trim() ? { 'X-Motion-Deepseek-Key': input.value.trim() } : {}
};
})();
