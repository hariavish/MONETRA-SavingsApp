'use strict';

window.MonetraComponents = window.MonetraComponents || {};

window.MonetraComponents.showToast = function showToast(message) {
  const el = document.getElementById('appToast');
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 2800);
};
