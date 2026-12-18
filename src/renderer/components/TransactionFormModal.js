'use strict';

window.MonetraComponents = window.MonetraComponents || {};

function toDatetimeLocal(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

window.MonetraComponents.openTransactionModal = function openTransactionModal({
  mode = 'create',
  defaultType = 'expense',
  existing = null,
  accounts = [],
  categories = [],
  sources = [],
  tags = [],
  onSaved,
}) {
  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const activeAccounts = accounts.filter((a) => !a.is_archived || (existing && (a.id === existing.account_id || a.id === existing.to_account_id)));
    const activeSources = sources.filter((s) => !s.is_archived || (existing && s.id === existing.source_id));

    const dlg = document.createElement('dialog');
    dlg.className = 'modal';

    const h2 = document.createElement('h2');
    h2.textContent = mode === 'edit' ? `Edit ${existing.type}` : `New ${defaultType}`;
    dlg.appendChild(h2);

    const form = document.createElement('form');
    form.className = 'form-grid';

    const txType = existing ? existing.type : defaultType;

    const mkField = (label, el) => {
      const w = document.createElement('div');
      w.className = 'field';
      const l = document.createElement('label');
      l.textContent = label;
      w.append(l, el);
      return w;
    };

    const amtInput = document.createElement('input');
    amtInput.className = 'inp';
    amtInput.type = 'text';
    amtInput.required = true;
    amtInput.placeholder = '0.00';
    amtInput.value = existing ? (existing.amount_paise / 100).toFixed(2) : '';
    form.appendChild(mkField('Amount (₹)', amtInput));

    const accSel = document.createElement('select');
    accSel.className = 'sel';
    for (const a of activeAccounts) {
      const o = document.createElement('option');
      o.value = a.id;
      o.textContent = `${a.name} (${window.MonetraUtils.fmtPaise(a.balance_paise)})`;
      if (existing && existing.account_id === a.id) o.selected = true;
      accSel.appendChild(o);
    }
    form.appendChild(mkField(txType === 'transfer' ? 'From Account' : 'Account', accSel));

    let toAccSel = null;
    let catSel = null;
    let srcSel = null;

    if (txType === 'transfer') {
      toAccSel = document.createElement('select');
      toAccSel.className = 'sel';
      for (const a of activeAccounts) {
        const o = document.createElement('option');
        o.value = a.id;
        o.textContent = `${a.name} (${window.MonetraUtils.fmtPaise(a.balance_paise)})`;
        if (existing && existing.to_account_id === a.id) o.selected = true;
        toAccSel.appendChild(o);
      }
      if (!existing && activeAccounts.length > 1) {
        toAccSel.selectedIndex = 1;
      }
      form.appendChild(mkField('To Account', toAccSel));
    } else {
      catSel = document.createElement('select');
      catSel.className = 'sel';
      const emptyCat = document.createElement('option');
      emptyCat.value = '';
      emptyCat.textContent = '— Uncategorized —';
      catSel.appendChild(emptyCat);
      for (const c of categories.filter((x) => x.type === txType && (!x.is_archived || (existing && x.id === existing.category_id)))) {
        const o = document.createElement('option');
        o.value = c.id;
        o.textContent = c.name;
        if (existing && existing.category_id === c.id) o.selected = true;
        catSel.appendChild(o);
      }
      form.appendChild(mkField('Category', catSel));

      srcSel = document.createElement('select');
      srcSel.className = 'sel';
      const emptySrc = document.createElement('option');
      emptySrc.value = '';
      emptySrc.textContent = '— None —';
      srcSel.appendChild(emptySrc);
      for (const s of activeSources) {
        const o = document.createElement('option');
        o.value = s.id;
        o.textContent = s.name;
        if (existing && existing.source_id === s.id) o.selected = true;
        srcSel.appendChild(o);
      }
      form.appendChild(mkField('Source', srcSel));
    }

    const dtInput = document.createElement('input');
    dtInput.className = 'inp';
    dtInput.type = 'datetime-local';
    dtInput.value = existing ? toDatetimeLocal(existing.occurred_at) : toDatetimeLocal(Date.now());
    form.appendChild(mkField('Date & Time (clear for Unknown)', dtInput));

    const noteInput = document.createElement('input');
    noteInput.className = 'inp';
    noteInput.maxLength = 300;
    noteInput.placeholder = 'Optional note';
    noteInput.value = existing?.note || '';
    form.appendChild(mkField('Note', noteInput));

    const selectedTags = new Set((existing?.tags || []).map((t) => t.id));
    if (tags.length) {
      const tagWrap = document.createElement('div');
      tagWrap.className = 'tabs';
      for (const t of tags) {
        const lbl = document.createElement('label');
        lbl.className = 'pill';
        lbl.style.cursor = 'pointer';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.value = t.id;
        chk.checked = selectedTags.has(t.id);
        chk.style.marginRight = '5px';
        chk.addEventListener('change', () => {
          if (chk.checked) selectedTags.add(t.id);
          else selectedTags.delete(t.id);
        });
        lbl.append(chk, document.createTextNode(t.name));
        tagWrap.appendChild(lbl);
      }
      form.appendChild(mkField('Tags', tagWrap));
    }

    const errBox = document.createElement('div');
    errBox.className = 'notice err hidden';
    form.appendChild(errBox);

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';
    const saveBtn = document.createElement('button');
    saveBtn.type = 'submit';
    saveBtn.className = 'btn primary';
    saveBtn.textContent = mode === 'edit' ? 'Save Changes' : 'Save Transaction';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn ghost';
    cancelBtn.textContent = 'Cancel';
    btnRow.append(saveBtn, cancelBtn);
    form.appendChild(btnRow);

    dlg.appendChild(form);
    document.body.appendChild(dlg);

    function close(res) {
      if (dlg.open) dlg.close();
      dlg.remove();
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
      resolve(res);
    }

    cancelBtn.addEventListener('click', () => close(null));
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(null);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      try {
        saveBtn.disabled = true;
        const occurredAt = dtInput.value ? new Date(dtInput.value).getTime() : null;
        const payload = {
          type: txType,
          amount: amtInput.value.trim(),
          accountId: accSel.value,
          toAccountId: toAccSel ? toAccSel.value : null,
          categoryId: catSel ? (catSel.value || null) : null,
          sourceId: srcSel ? (srcSel.value || null) : null,
          note: noteInput.value.trim() || null,
          occurredAt,
          tagIds: [...selectedTags],
        };

        let saved;
        if (mode === 'edit') {
          saved = await window.monetra.transactions.update({
            id: existing.id,
            expectedVersion: existing.version,
            ...payload,
          });
        } else {
          saved = await window.monetra.transactions.create(payload);
        }
        if (onSaved) await onSaved(saved);
        close(saved);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
        saveBtn.disabled = false;
      }
    });

    dlg.showModal();
  });
};
