'use strict';

window.MonetraComponents = window.MonetraComponents || {};

/**
 * Reusable accessible form modal built on native <dialog>.
 * Restores focus to the triggering element on close.
 */
window.MonetraComponents.openFormModal = function openFormModal({
  title,
  submitLabel = 'Save',
  fields = [],
  onSubmit,
}) {
  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const dlg = document.createElement('dialog');
    dlg.className = 'modal';

    const h2 = document.createElement('h2');
    h2.textContent = title;
    dlg.appendChild(h2);

    const form = document.createElement('form');
    form.className = 'form-grid';

    const errBox = document.createElement('div');
    errBox.className = 'notice err hidden';

    const inputs = new Map();

    for (const f of fields) {
      const wrap = document.createElement('div');
      wrap.className = 'field';

      const lbl = document.createElement('label');
      lbl.textContent = f.label;
      const inputId = `mf_${f.name}`;
      lbl.setAttribute('for', inputId);

      let el;
      if (f.type === 'select') {
        el = document.createElement('select');
        el.className = 'sel';
        for (const opt of f.options || []) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          if (String(f.value ?? '') === String(opt.value)) o.selected = true;
          el.appendChild(o);
        }
      } else if (f.type === 'textarea') {
        el = document.createElement('textarea');
        el.className = 'inp';
        el.rows = f.rows || 2;
        el.value = f.value ?? '';
      } else if (f.type === 'checkbox') {
        el = document.createElement('input');
        el.type = 'checkbox';
        el.checked = Boolean(f.value);
      } else {
        el = document.createElement('input');
        el.className = 'inp';
        el.type = f.type || 'text';
        el.value = f.value ?? '';
        if (f.placeholder) el.placeholder = f.placeholder;
        if (f.required) el.required = true;
        if (f.maxLength) el.maxLength = f.maxLength;
      }

      el.id = inputId;
      inputs.set(f.name, { el, type: f.type });
      wrap.append(lbl, el);
      form.appendChild(wrap);
    }

    form.appendChild(errBox);

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn primary';
    saveBtn.textContent = submitLabel;

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn ghost';
    cancelBtn.textContent = 'Cancel';

    btnRow.append(saveBtn, cancelBtn);
    form.appendChild(btnRow);
    dlg.appendChild(form);
    document.body.appendChild(dlg);

    function close(result) {
      if (dlg.open) dlg.close();
      dlg.remove();
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
      resolve(result);
    }

    cancelBtn.addEventListener('click', () => close(null));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(null);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const values = {};
      for (const [name, { el, type }] of inputs.entries()) {
        values[name] = type === 'checkbox' ? el.checked : el.value;
      }
      try {
        saveBtn.disabled = true;
        const res = await onSubmit(values);
        close(res);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        saveBtn.disabled = false;
      }
    });

    dlg.showModal();
  });
};
