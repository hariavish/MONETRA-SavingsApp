'use strict';

window.MonetraComponents = window.MonetraComponents || {};

window.MonetraComponents.showLockScreen = function showLockScreen(onUnlocked) {
  let overlay = document.getElementById('lockOverlay');
  if (overlay) return;

  overlay = document.createElement('div');
  overlay.id = 'lockOverlay';
  overlay.className = 'lock-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'lockTitle');

  const card = document.createElement('div');
  card.className = 'panel';
  card.style.width = 'min(400px, 92vw)';

  const h2 = document.createElement('h2');
  h2.id = 'lockTitle';
  h2.textContent = 'Monetra is Locked';

  const desc = document.createElement('p');
  desc.className = 'desc';
  desc.textContent = 'Enter your 4–12 digit PIN to unlock. Note: PIN lock is an application access-control mechanism and does not encrypt the database file on disk.';

  const form = document.createElement('form');
  form.className = 'form-grid';

  const pinInp = document.createElement('input');
  pinInp.type = 'password';
  pinInp.inputMode = 'numeric';
  pinInp.className = 'inp';
  pinInp.placeholder = 'Enter PIN';
  pinInp.required = true;
  pinInp.minLength = 4;
  pinInp.maxLength = 12;

  const errBox = document.createElement('div');
  errBox.className = 'notice err hidden';

  const btn = document.createElement('button');
  btn.type = 'submit';
  btn.className = 'btn primary';
  btn.textContent = 'Unlock';

  form.append(pinInp, errBox, btn);
  card.append(h2, desc, form);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    try {
      btn.disabled = true;
      await window.monetra.auth.verifyPin(pinInp.value);
      overlay.remove();
      if (onUnlocked) await onUnlocked();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
      pinInp.value = '';
      pinInp.focus();
    } finally {
      btn.disabled = false;
    }
  });

  pinInp.focus();
};
