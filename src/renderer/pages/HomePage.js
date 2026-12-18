'use strict';

window.MonetraPages = window.MonetraPages || {};

const SMART_DECIMAL_RE = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/;
const SMART_MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function parseStrictRupeesToPaise(rawStr) {
  const s = String(rawStr).trim();
  if (!s) return { paise: 0, empty: true };
  const m = SMART_DECIMAL_RE.exec(s);
  if (!m) throw new Error('Enter a valid numeric amount');
  if (m[1] === '-') throw new Error('Amount cannot be negative');
  const intPart = m[2] || '0';
  const fracPart = m[3] !== undefined ? m[3] : (m[4] || '');
  if (fracPart.length > 2) {
    throw new Error('Amount cannot have more than 2 decimal places');
  }
  const mag = BigInt(intPart) * 100n + BigInt(fracPart.padEnd(2, '0'));
  if (mag > SMART_MAX_SAFE) {
    throw new Error('Amount exceeds safe integer range');
  }
  return { paise: Number(mag), empty: false };
}

function formatDenomSummary(denominations) {
  if (!denominations || typeof denominations !== 'object') return '—';
  const parts = [];
  for (const d of [500, 200, 100, 50, 20, 10, 5, 2, 1]) {
    const q = Number(denominations[String(d)] || 0);
    if (q > 0) parts.push(`₹${d}×${q}`);
  }
  const unc = Number(denominations.unclassifiedPaise || 0);
  if (unc > 0) parts.push(`+ ${unc}p change`);
  return parts.length ? parts.join(', ') : '—';
}

async function openStorageLocationManager(onChanged) {
  const { openFormModal, confirmDialog, showToast } = window.MonetraComponents;
  const previouslyFocused = document.activeElement;

  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.style.width = 'min(560px, 94vw)';

  async function renderBody() {
    const locations = await window.monetra.storageLocations.list({ includeArchived: true });
    dlg.textContent = '';

    const head = document.createElement('div');
    head.className = 'section-head';
    const h2 = document.createElement('h2');
    h2.textContent = 'Manage Storage Locations';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn ghost sm';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', () => {
      dlg.close();
      dlg.remove();
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') previouslyFocused.focus();
    });
    head.append(h2, closeBtn);
    dlg.appendChild(head);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn primary sm';
    addBtn.style.marginBottom = '14px';
    addBtn.textContent = '+ New Storage Location';
    addBtn.addEventListener('click', async () => {
      const res = await openFormModal({
        title: 'Add Storage Location',
        fields: [{ name: 'name', label: 'Location Name', required: true, maxLength: 60, placeholder: 'e.g. Desk Drawer' }],
        onSubmit: (v) => window.monetra.storageLocations.create({ name: v.name }),
      });
      if (res) {
        showToast(`Location "${res.name}" added`);
        if (onChanged) await onChanged();
        await renderBody();
      }
    });
    dlg.appendChild(addBtn);

    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const tbl = document.createElement('table');
    const tbody = document.createElement('tbody');

    for (const loc of locations) {
      const tr = document.createElement('tr');
      const tdN = document.createElement('td');
      tdN.textContent = loc.name;
      const tdS = document.createElement('td');
      tdS.textContent = loc.is_archived ? 'Archived' : 'Active';
      const tdA = document.createElement('td');

      const bRen = document.createElement('button');
      bRen.type = 'button';
      bRen.className = 'btn ghost sm';
      bRen.textContent = 'Rename';
      bRen.addEventListener('click', async () => {
        const res = await openFormModal({
          title: 'Rename Storage Location',
          fields: [{ name: 'name', label: 'Location Name', required: true, maxLength: 60, value: loc.name }],
          onSubmit: (v) => window.monetra.storageLocations.update({ id: loc.id, name: v.name }),
        });
        if (res) {
          showToast('Location renamed');
          if (onChanged) await onChanged();
          await renderBody();
        }
      });

      const bArch = document.createElement('button');
      bArch.type = 'button';
      bArch.className = 'btn ghost sm';
      bArch.style.marginLeft = '6px';
      bArch.textContent = loc.is_archived ? 'Restore' : 'Archive';
      bArch.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: loc.is_archived ? 'Restore Location' : 'Archive Location',
          message: `${loc.is_archived ? 'Restore' : 'Archive'} "${loc.name}"? Existing cash records remain preserved.`,
          confirmLabel: loc.is_archived ? 'Restore' : 'Archive',
        });
        if (!ok) return;
        await window.monetra.storageLocations.setArchived(loc.id, !loc.is_archived);
        showToast(loc.is_archived ? 'Location restored' : 'Location archived');
        if (onChanged) await onChanged();
        await renderBody();
      });

      tdA.append(bRen, bArch);
      tr.append(tdN, tdS, tdA);
      tbody.appendChild(tr);
    }

    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    dlg.appendChild(wrap);
  }

  document.body.appendChild(dlg);
  await renderBody();
  dlg.showModal();
}

window.MonetraPages.home = async function renderHome(container, { onNavigate } = {}) {
  const { DENOMINATIONS, fmtPaise, fmtDate } = window.MonetraUtils;
  const { showToast, openFormModal } = window.MonetraComponents;

  // Always default to 'savings' whenever Home opens
  let entryMode = 'savings';
  const quantities = Object.fromEntries(DENOMINATIONS.map((d) => [d.value, 0]));
  let unclassifiedPaise = 0;
  let amountText = '';
  let expenseNote = '';
  let isSaving = false;

  async function draw() {
    const [overview, goals, locations, expCategories] = await Promise.all([
      window.monetra.cashSavings.getOverview({ includeReversed: false }),
      window.monetra.goals.list({ includeArchived: false }),
      window.monetra.storageLocations.list({ includeArchived: false }),
      window.monetra.categories.list({ type: 'expense', includeArchived: false }),
    ]);
    const activeAccounts = overview.accounts.filter((a) => !a.is_archived);

    container.textContent = '';

    // Section A — My Total Savings
    const hero = document.createElement('section');
    hero.className = 'hero-savings';

    const topBlock = document.createElement('div');
    const lbl = document.createElement('div');
    lbl.className = 'hero-total-label';
    lbl.textContent = 'My Total Savings';
    const big = document.createElement('div');
    big.className = 'hero-total-amount';
    big.textContent = fmtPaise(overview.totalSavingsPaise);
    topBlock.append(lbl, big);

    const metrics = document.createElement('div');
    metrics.className = 'hero-metrics';

    const metricItems = [
      { label: 'Total Cash Saved', value: fmtPaise(overview.totalCashAccountsPaise) },
      { label: 'Total Bank Savings', value: fmtPaise(overview.totalBankAccountsPaise) },
      { label: 'Total Expenses', value: fmtPaise(overview.totalExpensesPaise) },
    ];

    for (const m of metricItems) {
      const box = document.createElement('div');
      box.className = 'hero-metric';
      const sm = document.createElement('small');
      sm.textContent = m.label;
      const st = document.createElement('strong');
      st.textContent = m.value;
      box.append(sm, st);
      metrics.appendChild(box);
    }

    const goalBox = document.createElement('div');
    goalBox.className = 'hero-metric';
    const gSm = document.createElement('small');
    gSm.textContent = 'Savings Goal Progress';
    const gSt = document.createElement('strong');
    if (goals.length > 0) {
      const totalAlloc = goals.reduce((s, g) => s + g.allocated_paise, 0);
      const totalTarget = goals.reduce((s, g) => s + g.target_paise, 0);
      const pct = totalTarget > 0 ? Math.min(100, Number(((totalAlloc / totalTarget) * 100).toFixed(1))) : 0;
      gSt.textContent = `${pct}% (${fmtPaise(totalAlloc)} / ${fmtPaise(totalTarget)})`;
    } else {
      gSt.textContent = 'No active goals yet';
    }
    goalBox.append(gSm, gSt);
    metrics.appendChild(goalBox);

    hero.append(topBlock, metrics);
    container.appendChild(hero);

    // Section B — Add My Savings / Quick Expense
    const entryPanel = document.createElement('section');
    entryPanel.className = 'panel';

    const head = document.createElement('div');
    head.className = 'section-head';
    const h2 = document.createElement('h2');
    h2.textContent = entryMode === 'savings' ? 'Add My Savings' : 'Quick Expense';

    const headRight = document.createElement('div');
    headRight.style.display = 'flex';
    headRight.style.alignItems = 'center';
    headRight.style.gap = '10px';

    // Segmented Toggle: Savings | Expense
    const seg = document.createElement('div');
    seg.className = 'seg-toggle';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Quick entry transaction type');

    const btnModeSav = document.createElement('button');
    btnModeSav.type = 'button';
    btnModeSav.id = 'btnModeSavings';
    btnModeSav.className = `seg-btn${entryMode === 'savings' ? ' active' : ''}`;
    btnModeSav.textContent = 'Savings';
    btnModeSav.setAttribute('aria-pressed', entryMode === 'savings' ? 'true' : 'false');
    btnModeSav.addEventListener('click', () => {
      if (entryMode === 'savings') return;
      entryMode = 'savings';
      draw();
    });

    const btnModeExp = document.createElement('button');
    btnModeExp.type = 'button';
    btnModeExp.id = 'btnModeExpense';
    btnModeExp.className = `seg-btn${entryMode === 'expense' ? ' active expense' : ''}`;
    btnModeExp.textContent = 'Expense';
    btnModeExp.setAttribute('aria-pressed', entryMode === 'expense' ? 'true' : 'false');
    btnModeExp.addEventListener('click', () => {
      if (entryMode === 'expense') return;
      entryMode = 'expense';
      draw();
    });

    seg.append(btnModeSav, btnModeExp);

    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'btn ghost sm';
    btnClear.textContent = 'Clear All';
    headRight.append(seg, btnClear);
    head.append(h2, headRight);
    entryPanel.appendChild(head);

    // Prominent amount input
    const amtField = document.createElement('div');
    amtField.className = 'field';
    const amtLbl = document.createElement('label');
    amtLbl.setAttribute('for', 'smartAmountInput');
    amtLbl.textContent = entryMode === 'savings' ? 'How much did you save?' : 'How much did you spend?';

    const amtWrap = document.createElement('div');
    amtWrap.className = 'smart-amount-wrap';
    const rupeeSign = document.createElement('span');
    rupeeSign.className = 'smart-rupee';
    rupeeSign.textContent = '₹';

    const amtInput = document.createElement('input');
    amtInput.id = 'smartAmountInput';
    amtInput.type = 'text';
    amtInput.inputMode = 'decimal';
    amtInput.className = 'smart-amount-inp';
    amtInput.placeholder = '0';
    amtInput.value = amountText;
    amtWrap.append(rupeeSign, amtInput);
    amtField.append(amtLbl, amtWrap);
    entryPanel.appendChild(amtField);

    const errEl = document.createElement('div');
    errEl.className = 'notice err hidden';

    if (entryMode === 'savings') {
      const subHeader = document.createElement('div');
      subHeader.className = 'desc';
      subHeader.style.marginTop = '16px';
      subHeader.textContent = 'Automatically calculated denomination breakdown (editable):';
      entryPanel.appendChild(subHeader);

      const grid = document.createElement('div');
      grid.className = 'denom-grid';

      const subRefs = new Map();
      const inpRefs = new Map();
      const totalValEl = document.createElement('strong');
      const changeNoteEl = document.createElement('div');
      changeNoteEl.className = 'desc hidden';

      function renderUnclassifiedNote() {
        if (unclassifiedPaise > 0) {
          changeNoteEl.textContent = `Unclassified change: ${fmtPaise(unclassifiedPaise)} (${unclassifiedPaise} paise)`;
          changeNoteEl.classList.remove('hidden');
        } else {
          changeNoteEl.classList.add('hidden');
        }
      }

      function syncFromAmountInput() {
        errEl.classList.add('hidden');
        amountText = amtInput.value;
        try {
          const { paise, empty } = parseStrictRupeesToPaise(amountText);
          if (empty || paise === 0) {
            unclassifiedPaise = 0;
            for (const d of DENOMINATIONS) {
              quantities[d.value] = 0;
              inpRefs.get(d.value).value = '';
              subRefs.get(d.value).textContent = '= ₹0.00';
            }
            totalValEl.textContent = '₹0.00';
            renderUnclassifiedNote();
            return { sumPaise: 0, hasError: false };
          }

          let rem = Math.floor(paise / 100);
          unclassifiedPaise = paise % 100;

          for (const d of DENOMINATIONS) {
            const qty = Math.floor(rem / d.value);
            rem %= d.value;
            quantities[d.value] = qty;
            inpRefs.get(d.value).value = qty > 0 ? String(qty) : '';
            subRefs.get(d.value).textContent = `= ${fmtPaise(d.value * 100 * qty)}`;
          }

          totalValEl.textContent = fmtPaise(paise);
          renderUnclassifiedNote();
          return { sumPaise: paise, hasError: false };
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
          totalValEl.textContent = 'Invalid amount';
          return { sumPaise: 0, hasError: true };
        }
      }

      function syncFromDenominationInputs() {
        let sumPaise = unclassifiedPaise;
        let hasError = false;
        errEl.classList.add('hidden');

        for (const d of DENOMINATIONS) {
          const raw = inpRefs.get(d.value).value.trim();
          const qty = raw === '' ? 0 : Number(raw);
          if (!Number.isInteger(qty) || qty < 0) {
            hasError = true;
            subRefs.get(d.value).textContent = 'Invalid quantity';
            continue;
          }
          const linePaise = d.value * 100 * qty;
          if (!Number.isSafeInteger(linePaise) || !Number.isSafeInteger(sumPaise + linePaise)) {
            hasError = true;
            errEl.textContent = 'Total exceeds safe integer range';
            errEl.classList.remove('hidden');
            continue;
          }
          quantities[d.value] = qty;
          sumPaise += linePaise;
          subRefs.get(d.value).textContent = `= ${fmtPaise(linePaise)}`;
        }

        if (hasError) {
          totalValEl.textContent = 'Invalid input';
        } else {
          totalValEl.textContent = fmtPaise(sumPaise);
          amountText = sumPaise > 0 ? (sumPaise % 100 === 0 ? String(sumPaise / 100) : (sumPaise / 100).toFixed(2)) : '';
          amtInput.value = amountText;
        }
        renderUnclassifiedNote();
        return { sumPaise, hasError };
      }

      amtInput.addEventListener('input', syncFromAmountInput);

      for (const d of DENOMINATIONS) {
        const card = document.createElement('div');
        card.className = 'denom-card';

        const ch = document.createElement('div');
        ch.className = 'denom-head';
        const face = document.createElement('span');
        face.className = 'denom-face';
        face.textContent = `₹${d.value}`;
        const kind = document.createElement('span');
        kind.className = 'denom-kind';
        kind.textContent = `Number of ${d.kind}`;
        ch.append(face, kind);

        const inp = document.createElement('input');
        inp.type = 'number';
        inp.min = '0';
        inp.step = '1';
        inp.inputMode = 'numeric';
        inp.className = 'denom-inp';
        inp.placeholder = '0';
        inp.value = quantities[d.value] > 0 ? String(quantities[d.value]) : '';
        inp.setAttribute('aria-label', `₹${d.value} ${d.kind} quantity`);
        inp.addEventListener('input', syncFromDenominationInputs);

        const sub = document.createElement('div');
        sub.className = 'denom-sub';
        sub.textContent = '= ₹0.00';

        inpRefs.set(d.value, inp);
        subRefs.set(d.value, sub);
        card.append(ch, inp, sub);
        grid.appendChild(card);
      }

      btnClear.addEventListener('click', () => {
        amountText = '';
        amtInput.value = '';
        unclassifiedPaise = 0;
        for (const d of DENOMINATIONS) {
          quantities[d.value] = 0;
          inpRefs.get(d.value).value = '';
        }
        syncFromDenominationInputs();
      });

      entryPanel.appendChild(grid);
      entryPanel.appendChild(changeNoteEl);

      const saveBar = document.createElement('div');
      saveBar.className = 'save-bar';

      const locField = document.createElement('div');
      locField.className = 'field';
      locField.style.flex = '1 1 220px';
      locField.style.minWidth = '0';
      const locLbl = document.createElement('label');
      locLbl.textContent = 'Where did you save this money?';
      locLbl.setAttribute('for', 'homeStorageLoc');

      const locRow = document.createElement('div');
      locRow.style.display = 'flex';
      locRow.style.gap = '8px';

      const locSel = document.createElement('select');
      locSel.id = 'homeStorageLoc';
      locSel.className = 'sel';
      locSel.style.flex = '1';
      for (const loc of locations) {
        const o = document.createElement('option');
        o.value = loc.id;
        o.textContent = loc.name;
        locSel.appendChild(o);
      }

      const btnManageLoc = document.createElement('button');
      btnManageLoc.type = 'button';
      btnManageLoc.className = 'btn ghost sm';
      btnManageLoc.textContent = 'Manage';
      btnManageLoc.addEventListener('click', () => openStorageLocationManager(draw));

      locRow.append(locSel, btnManageLoc);
      locField.append(locLbl, locRow);

      const rightBox = document.createElement('div');
      rightBox.style.display = 'flex';
      rightBox.style.alignItems = 'center';
      rightBox.style.gap = '20px';
      rightBox.style.flexWrap = 'wrap';

      const totalBox = document.createElement('div');
      totalBox.className = 'save-total-box';
      const tSm = document.createElement('small');
      tSm.textContent = 'Calculated Total';
      totalBox.append(tSm, totalValEl);

      const btnSave = document.createElement('button');
      btnSave.type = 'button';
      btnSave.id = 'btnSaveMoney';
      btnSave.className = 'btn primary lg';
      btnSave.textContent = 'SAVE MONEY';

      btnSave.addEventListener('click', async () => {
        if (isSaving) return;
        const { sumPaise, hasError } = syncFromDenominationInputs();
        if (hasError) {
          errEl.textContent = 'Please fix invalid amount or denomination quantities.';
          errEl.classList.remove('hidden');
          return;
        }
        if (sumPaise <= 0) {
          errEl.textContent = 'Enter an amount or at least one note/coin quantity greater than zero.';
          errEl.classList.remove('hidden');
          return;
        }
        if (!locSel.value) {
          errEl.textContent = 'Select a storage location.';
          errEl.classList.remove('hidden');
          return;
        }

        try {
          isSaving = true;
          btnSave.disabled = true;
          btnSave.textContent = 'SAVING...';
          const saved = await window.monetra.cashSavings.save({
            denominations: { ...quantities },
            unclassifiedPaise,
            storageLocationId: locSel.value,
          });
          amountText = '';
          unclassifiedPaise = 0;
          for (const d of DENOMINATIONS) {
            quantities[d.value] = 0;
          }
          showToast(`Saved ${fmtPaise(saved.amount_paise)} to ${saved.storage_location_name}`);
          await draw();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
        } finally {
          isSaving = false;
          btnSave.disabled = false;
          btnSave.textContent = 'SAVE MONEY';
        }
      });

      rightBox.append(totalBox, btnSave);
      saveBar.append(locField, rightBox);
      entryPanel.append(saveBar, errEl);
      if (amountText) syncFromAmountInput();
      else syncFromDenominationInputs();
    } else {
      // EXPENSE MODE
      amtInput.addEventListener('input', () => {
        amountText = amtInput.value;
        errEl.classList.add('hidden');
      });

      const expGrid = document.createElement('div');
      expGrid.className = 'two-col';
      expGrid.style.marginTop = '16px';

      // Expense Category
      const catField = document.createElement('div');
      catField.className = 'field';
      const catLbl = document.createElement('label');
      catLbl.setAttribute('for', 'quickExpCat');
      catLbl.textContent = 'Expense Category (required)';
      const catRow = document.createElement('div');
      catRow.style.display = 'flex';
      catRow.style.gap = '8px';
      const catSel = document.createElement('select');
      catSel.id = 'quickExpCat';
      catSel.className = 'sel';
      catSel.style.flex = '1';
      if (!expCategories.length) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '— Create a category —';
        catSel.appendChild(opt);
      } else {
        for (const c of expCategories) {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = c.name;
          catSel.appendChild(opt);
        }
      }
      const btnAddCat = document.createElement('button');
      btnAddCat.type = 'button';
      btnAddCat.className = 'btn ghost sm';
      btnAddCat.textContent = '+ Category';
      btnAddCat.addEventListener('click', async () => {
        const created = await openFormModal({
          title: 'New Expense Category',
          fields: [{ name: 'name', label: 'Category Name', required: true, maxLength: 60, placeholder: 'e.g. Groceries' }],
          onSubmit: (v) => window.monetra.categories.create({ name: v.name, type: 'expense' }),
        });
        if (created) {
          showToast(`Category "${created.name}" created`);
          await draw();
        }
      });
      catRow.append(catSel, btnAddCat);
      catField.append(catLbl, catRow);

      // Account Selector (default to Cash Savings if present)
      const accField = document.createElement('div');
      accField.className = 'field';
      const accLbl = document.createElement('label');
      accLbl.setAttribute('for', 'quickExpAcc');
      accLbl.textContent = 'Account';
      const accSel = document.createElement('select');
      accSel.id = 'quickExpAcc';
      accSel.className = 'sel';
      const defaultCashAcc = activeAccounts.find((a) => a.type === 'cash') || activeAccounts[0];
      for (const a of activeAccounts) {
        const opt = document.createElement('option');
        opt.value = a.id;
        opt.dataset.accType = a.type;
        opt.textContent = `${a.name} (${fmtPaise(a.balance_paise)})`;
        if (defaultCashAcc && a.id === defaultCashAcc.id) opt.selected = true;
        accSel.appendChild(opt);
      }
      accField.append(accLbl, accSel);

      // Cash Storage Location (for cash/wallet accounts)
      const expLocField = document.createElement('div');
      expLocField.className = 'field';
      const expLocLbl = document.createElement('label');
      expLocLbl.setAttribute('for', 'quickExpLoc');
      expLocLbl.textContent = 'Cash Storage Location (optional)';
      const expLocSel = document.createElement('select');
      expLocSel.id = 'quickExpLoc';
      expLocSel.className = 'sel';
      const noneOpt = document.createElement('option');
      noneOpt.value = '';
      noneOpt.textContent = '— Not specified —';
      expLocSel.appendChild(noneOpt);
      for (const loc of locations) {
        const opt = document.createElement('option');
        opt.value = loc.id;
        opt.textContent = loc.name;
        expLocSel.appendChild(opt);
      }
      expLocField.append(expLocLbl, expLocSel);

      const toggleCashLocVisibility = () => {
        const selOpt = accSel.selectedOptions[0];
        const t = selOpt?.dataset?.accType || '';
        expLocField.classList.toggle('hidden', t !== 'cash' && t !== 'wallet');
      };
      accSel.addEventListener('change', toggleCashLocVisibility);
      toggleCashLocVisibility();

      // Optional Note
      const noteField = document.createElement('div');
      noteField.className = 'field';
      const noteLbl = document.createElement('label');
      noteLbl.setAttribute('for', 'quickExpNote');
      noteLbl.textContent = 'Description / Note (optional)';
      const noteInp = document.createElement('input');
      noteInp.id = 'quickExpNote';
      noteInp.className = 'inp';
      noteInp.maxLength = 300;
      noteInp.placeholder = 'e.g. Tea and snacks';
      noteInp.value = expenseNote;
      noteInp.addEventListener('input', () => { expenseNote = noteInp.value; });
      noteField.append(noteLbl, noteInp);

      expGrid.append(catField, accField, expLocField, noteField);
      entryPanel.appendChild(expGrid);

      btnClear.addEventListener('click', () => {
        amountText = '';
        amtInput.value = '';
        expenseNote = '';
        noteInp.value = '';
        errEl.classList.add('hidden');
      });

      const saveBar = document.createElement('div');
      saveBar.className = 'save-bar';
      const hint = document.createElement('div');
      hint.className = 'desc';
      hint.textContent = 'Records an expense transaction and deducts from the selected account balance.';

      const btnRecord = document.createElement('button');
      btnRecord.type = 'button';
      btnRecord.id = 'btnRecordExpense';
      btnRecord.className = 'btn danger lg';
      btnRecord.textContent = 'RECORD EXPENSE';

      btnRecord.addEventListener('click', async () => {
        if (isSaving) return;
        errEl.classList.add('hidden');
        try {
          const { paise, empty } = parseStrictRupeesToPaise(amtInput.value);
          if (empty || paise <= 0) {
            throw new Error('Enter an expense amount greater than zero.');
          }
          if (!catSel.value) {
            throw new Error('Select or create an expense category.');
          }
          if (!accSel.value) {
            throw new Error('Create an active account first.');
          }

          isSaving = true;
          btnRecord.disabled = true;
          btnRecord.textContent = 'RECORDING...';

          const isCashLike = !expLocField.classList.contains('hidden');
          await window.monetra.transactions.create({
            type: 'expense',
            amount: amtInput.value.trim(),
            accountId: accSel.value,
            categoryId: catSel.value,
            storageLocationId: isCashLike && expLocSel.value ? expLocSel.value : null,
            note: noteInp.value.trim() || null,
            occurredAt: Date.now(),
          });

          amountText = '';
          expenseNote = '';
          unclassifiedPaise = 0;
          for (const d of DENOMINATIONS) quantities[d.value] = 0;
          showToast(`Expense of ${fmtPaise(paise)} recorded`);
          await draw();
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
        } finally {
          isSaving = false;
          btnRecord.disabled = false;
          btnRecord.textContent = 'RECORD EXPENSE';
        }
      });

      saveBar.append(hint, btnRecord);
      entryPanel.append(saveBar, errEl);
    }

    container.appendChild(entryPanel);

    // Sections C & D — Recent Savings + Savings Goals
    const lowerGrid = document.createElement('section');
    lowerGrid.className = 'two-col';

    // Section C — Recent Savings
    const recentPanel = document.createElement('div');
    recentPanel.className = 'panel';
    const rHead = document.createElement('div');
    rHead.className = 'section-head';
    const rH = document.createElement('h2');
    rH.textContent = 'Recent Savings';
    const rLink = document.createElement('button');
    rLink.type = 'button';
    rLink.className = 'btn ghost sm';
    rLink.textContent = 'View Complete History →';
    rLink.addEventListener('click', () => onNavigate && onNavigate('transactions'));
    rHead.append(rH, rLink);
    recentPanel.appendChild(rHead);

    if (!overview.entries.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No savings entries yet. Enter an amount above to record your first saving.';
      recentPanel.appendChild(empty);
    } else {
      for (const e of overview.entries.slice(0, 5)) {
        const card = document.createElement('div');
        card.className = 'sub-card';
        card.style.marginBottom = '10px';
        const top = document.createElement('div');
        top.className = 'sub-card-head';
        const amt = document.createElement('strong');
        amt.textContent = fmtPaise(e.amount_paise);
        const loc = document.createElement('span');
        loc.className = 'pill ok';
        loc.textContent = e.storage_location_name || 'Cash';
        top.append(amt, loc);
        const det = document.createElement('div');
        det.className = 'desc';
        det.textContent = `${fmtDate(e.occurred_at)} • ${formatDenomSummary(e.denominations)}`;
        card.append(top, det);
        recentPanel.appendChild(card);
      }
    }

    // Section D — Savings Goals
    const goalsPanel = document.createElement('div');
    goalsPanel.className = 'panel';
    const gHead = document.createElement('div');
    gHead.className = 'section-head';
    const gH = document.createElement('h2');
    gH.textContent = 'Savings Goals';
    const gLink = document.createElement('button');
    gLink.type = 'button';
    gLink.className = 'btn ghost sm';
    gLink.textContent = 'Manage Goals →';
    gLink.addEventListener('click', () => onNavigate && onNavigate('goals'));
    gHead.append(gH, gLink);
    goalsPanel.appendChild(gHead);

    if (!goals.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No active savings goals yet.';
      goalsPanel.appendChild(empty);
    } else {
      for (const g of goals.slice(0, 4)) {
        const row = document.createElement('div');
        row.style.marginBottom = '14px';
        const top = document.createElement('div');
        top.className = 'sub-card-head';
        const nm = document.createElement('strong');
        nm.textContent = g.name;
        const val = document.createElement('span');
        val.className = 'desc';
        val.textContent = `${fmtPaise(g.allocated_paise)} / ${fmtPaise(g.target_paise)} (${g.progress_pct}%)`;
        top.append(nm, val);
        const track = document.createElement('div');
        track.className = 'progress-track';
        track.style.marginTop = '6px';
        const fill = document.createElement('div');
        fill.className = 'progress-fill';
        fill.style.width = `${g.progress_pct}%`;
        track.appendChild(fill);
        row.append(top, track);
        goalsPanel.appendChild(row);
      }
    }

    lowerGrid.append(recentPanel, goalsPanel);
    container.appendChild(lowerGrid);
  }

  await draw();
};
