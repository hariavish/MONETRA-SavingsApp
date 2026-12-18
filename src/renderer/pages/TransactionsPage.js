'use strict';

window.MonetraPages = window.MonetraPages || {};

async function openMetadataManager(onChanged, initialTab = 'categories') {
  const { openFormModal, showToast } = window.MonetraComponents;
  const previouslyFocused = document.activeElement;

  const dlg = document.createElement('dialog');
  dlg.className = 'modal';
  dlg.style.width = 'min(680px, 94vw)';

  let activeTab = initialTab;

  async function renderBody() {
    const [categories, sources, tags] = await Promise.all([
      window.monetra.categories.list({ includeArchived: true }),
      window.monetra.sources.list({ includeArchived: true }),
      window.monetra.tags.list(),
    ]);

    dlg.textContent = '';
    const head = document.createElement('div');
    head.className = 'section-head';
    const h2 = document.createElement('h2');
    h2.textContent = 'Manage Categories, Sources & Tags';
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

    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    tabs.style.marginBottom = '12px';
    for (const [id, lbl] of [['categories', 'Categories'], ['sources', 'Sources'], ['tags', 'Tags']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn sm ${activeTab === id ? 'primary' : 'ghost'}`;
      b.textContent = lbl;
      b.addEventListener('click', () => {
        activeTab = id;
        renderBody();
      });
      tabs.appendChild(b);
    }

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn primary sm';
    addBtn.style.marginLeft = 'auto';
    addBtn.textContent = `+ Add ${activeTab.slice(0, -1)}`;
    addBtn.addEventListener('click', async () => {
      if (activeTab === 'categories') {
        await openFormModal({
          title: 'New Category',
          fields: [
            { name: 'name', label: 'Name', required: true, maxLength: 60 },
            {
              name: 'type',
              label: 'Type',
              type: 'select',
              value: 'expense',
              options: [{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }],
            },
          ],
          onSubmit: (v) => window.monetra.categories.create(v),
        });
      } else if (activeTab === 'sources') {
        await openFormModal({
          title: 'New Source',
          fields: [{ name: 'name', label: 'Source Name', required: true, maxLength: 60 }],
          onSubmit: (v) => window.monetra.sources.create(v),
        });
      } else {
        await openFormModal({
          title: 'New Tag',
          fields: [{ name: 'name', label: 'Tag Name', required: true, maxLength: 40 }],
          onSubmit: (v) => window.monetra.tags.create(v),
        });
      }
      if (onChanged) await onChanged();
      await renderBody();
    });
    tabs.appendChild(addBtn);
    dlg.appendChild(tabs);

    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    const tbl = document.createElement('table');
    const tbody = document.createElement('tbody');

    const rows = activeTab === 'categories' ? categories : activeTab === 'sources' ? sources : tags;
    for (const r of rows) {
      const tr = document.createElement('tr');
      const tdN = document.createElement('td');
      tdN.textContent = r.name + (r.type ? ` (${r.type})` : '');
      const tdS = document.createElement('td');
      tdS.textContent = r.is_archived ? 'Archived' : 'Active';
      const tdA = document.createElement('td');
      if (activeTab !== 'tags') {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ghost sm';
        b.textContent = r.is_archived ? 'Restore' : 'Archive';
        b.addEventListener('click', async () => {
          const api = activeTab === 'categories' ? window.monetra.categories : window.monetra.sources;
          await api.setArchived(r.id, !r.is_archived);
          showToast(r.is_archived ? 'Restored' : 'Archived');
          if (onChanged) await onChanged();
          await renderBody();
        });
        tdA.appendChild(b);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ghost sm';
        b.textContent = 'Delete';
        b.addEventListener('click', async () => {
          try {
            await window.monetra.tags.deleteIfUnused(r.id);
            showToast('Tag deleted');
            if (onChanged) await onChanged();
            await renderBody();
          } catch (err) {
            showToast(`Cannot delete referenced tag: ${err.message}`);
          }
        });
        tdA.appendChild(b);
      }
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

function createTransactionsView(fixedType = null) {
  return async function renderTransactions(container) {
    const { fmtPaise, fmtDate } = window.MonetraUtils;
    const { openTransactionModal, openFormModal, showToast } = window.MonetraComponents;

    const state = {
      type: fixedType,
      accountId: '',
      categoryId: '',
      sourceId: '',
      tagId: '',
      search: '',
      sortBy: 'date_desc',
      fromDate: '',
      toDate: '',
      includeReversed: false,
    };

    async function draw() {
      const [accounts, categories, sources, tags] = await Promise.all([
        window.monetra.accounts.list({ includeArchived: true }),
        window.monetra.categories.list({ includeArchived: true }),
        window.monetra.sources.list({ includeArchived: true }),
        window.monetra.tags.list(),
      ]);

      const fromTs = state.fromDate ? new Date(`${state.fromDate}T00:00:00`).getTime() : null;
      const toTs = state.toDate ? new Date(`${state.toDate}T23:59:59.999`).getTime() : null;

      const txs = await window.monetra.transactions.list({
        type: state.type || null,
        accountId: state.accountId || null,
        categoryId: state.categoryId || null,
        sourceId: state.sourceId || null,
        tagId: state.tagId || null,
        search: state.search || null,
        sortBy: state.sortBy,
        fromTs,
        toTs,
        includeReversed: state.includeReversed,
        limit: 500,
      });

      const accMap = new Map(accounts.map((a) => [a.id, a]));
      const catMap = new Map(categories.map((c) => [c.id, c]));
      const srcMap = new Map(sources.map((s) => [s.id, s]));

      container.textContent = '';

      // Header Actions
      const panel = document.createElement('section');
      panel.className = 'panel';

      const head = document.createElement('div');
      head.className = 'section-head';
      const title = document.createElement('h2');
      title.textContent = fixedType
        ? `${fixedType.charAt(0).toUpperCase() + fixedType.slice(1)} Ledger`
        : 'All Transactions';

      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      btnRow.style.marginTop = '0';

      const addTypes = fixedType ? [fixedType] : ['income', 'expense', 'transfer'];
      for (const t of addTypes) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn primary sm';
        b.textContent = t === 'transfer' ? '+ New Transfer' : `+ Add ${t.charAt(0).toUpperCase() + t.slice(1)}`;
        b.addEventListener('click', async () => {
          if (!accounts.some((a) => !a.is_archived)) {
            showToast('Create an active account on the Dashboard first');
            return;
          }
          await openTransactionModal({
            mode: 'create',
            defaultType: t,
            accounts,
            categories,
            sources,
            tags,
            onSaved: () => {
              showToast('Transaction saved');
              return draw();
            },
          });
        });
        btnRow.appendChild(b);
      }

      const btnMeta = document.createElement('button');
      btnMeta.type = 'button';
      btnMeta.className = 'btn ghost sm';
      btnMeta.textContent = 'Categories / Sources / Tags';
      btnMeta.addEventListener('click', () => openMetadataManager(draw));
      btnRow.appendChild(btnMeta);

      head.append(title, btnRow);
      panel.appendChild(head);

      // Filter Toolbar
      const bar = document.createElement('div');
      bar.className = 'toolbar';

      const searchInp = document.createElement('input');
      searchInp.className = 'inp';
      searchInp.placeholder = 'Search note, category, source...';
      searchInp.value = state.search;
      searchInp.addEventListener('change', () => {
        state.search = searchInp.value;
        draw();
      });
      bar.appendChild(searchInp);

      if (!fixedType) {
        const typeSel = document.createElement('select');
        typeSel.className = 'sel';
        for (const [val, lbl] of [['', 'All Types'], ['income', 'Income'], ['expense', 'Expense'], ['transfer', 'Transfer']]) {
          const o = document.createElement('option');
          o.value = val;
          o.textContent = lbl;
          if ((state.type || '') === val) o.selected = true;
          typeSel.appendChild(o);
        }
        typeSel.addEventListener('change', () => {
          state.type = typeSel.value || null;
          draw();
        });
        bar.appendChild(typeSel);
      }

      const mkFilterSel = (allLabel, items, curVal, onChange) => {
        const s = document.createElement('select');
        s.className = 'sel';
        const def = document.createElement('option');
        def.value = '';
        def.textContent = allLabel;
        s.appendChild(def);
        for (const it of items) {
          const o = document.createElement('option');
          o.value = it.id;
          o.textContent = it.name;
          if (curVal === it.id) o.selected = true;
          s.appendChild(o);
        }
        s.addEventListener('change', () => onChange(s.value));
        return s;
      };

      bar.appendChild(mkFilterSel('All Accounts', accounts, state.accountId, (v) => { state.accountId = v; draw(); }));
      bar.appendChild(mkFilterSel('All Categories', categories, state.categoryId, (v) => { state.categoryId = v; draw(); }));
      bar.appendChild(mkFilterSel('All Sources', sources, state.sourceId, (v) => { state.sourceId = v; draw(); }));
      bar.appendChild(mkFilterSel('All Tags', tags, state.tagId, (v) => { state.tagId = v; draw(); }));

      const sortSel = document.createElement('select');
      sortSel.className = 'sel';
      for (const [val, lbl] of [['date_desc', 'Newest First'], ['date_asc', 'Oldest First'], ['amount_desc', 'Highest Amount'], ['amount_asc', 'Lowest Amount']]) {
        const o = document.createElement('option');
        o.value = val;
        o.textContent = lbl;
        if (state.sortBy === val) o.selected = true;
        sortSel.appendChild(o);
      }
      sortSel.addEventListener('change', () => { state.sortBy = sortSel.value; draw(); });
      bar.appendChild(sortSel);

      const revLbl = document.createElement('label');
      revLbl.className = 'pill';
      revLbl.style.cursor = 'pointer';
      const revChk = document.createElement('input');
      revChk.type = 'checkbox';
      revChk.checked = state.includeReversed;
      revChk.style.marginRight = '5px';
      revChk.addEventListener('change', () => { state.includeReversed = revChk.checked; draw(); });
      revLbl.append(revChk, document.createTextNode('Show Reversed'));
      bar.appendChild(revLbl);

      panel.appendChild(bar);

      // Table
      if (!txs.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No transactions match your current filters.';
        panel.appendChild(empty);
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'table-wrap';
        const tbl = document.createElement('table');
        const thead = document.createElement('thead');
        const hr = document.createElement('tr');
        for (const h of ['Type', 'Amount', 'Account', 'Category / Source', 'Tags', 'Date', 'Status', 'Actions']) {
          const th = document.createElement('th');
          th.textContent = h;
          hr.appendChild(th);
        }
        thead.appendChild(hr);

        const tbody = document.createElement('tbody');
        for (const tx of txs) {
          const tr = document.createElement('tr');
          const tdType = document.createElement('td');
          tdType.textContent = tx.type;

          const tdAmt = document.createElement('td');
          tdAmt.textContent = fmtPaise(tx.amount_paise);

          const tdAcc = document.createElement('td');
          const fromNm = accMap.get(tx.account_id)?.name || 'Unknown';
          const toNm = tx.to_account_id ? accMap.get(tx.to_account_id)?.name || 'Unknown' : '';
          tdAcc.textContent = tx.type === 'transfer' ? `${fromNm} → ${toNm}` : fromNm;

          const tdCat = document.createElement('td');
          const cNm = catMap.get(tx.category_id)?.name || '';
          const sNm = srcMap.get(tx.source_id)?.name || '';
          tdCat.textContent = [cNm, sNm, tx.note].filter(Boolean).join(' • ') || '—';

          const tdTags = document.createElement('td');
          tdTags.textContent = (tx.tags || []).map((t) => t.name).join(', ') || '—';

          const tdDt = document.createElement('td');
          tdDt.textContent = fmtDate(tx.occurred_at);

          const tdSt = document.createElement('td');
          tdSt.className = tx.is_reversed ? 'tag-err' : 'tag-ok';
          tdSt.textContent = tx.is_reversed ? `Reversed (${tx.reversal_reason || 'No reason'})` : `Active (v${tx.version})`;

          const tdAct = document.createElement('td');
          if (!tx.is_reversed) {
            const btnEd = document.createElement('button');
            btnEd.type = 'button';
            btnEd.className = 'btn ghost sm';
            btnEd.textContent = 'Edit';
            btnEd.addEventListener('click', () =>
              openTransactionModal({
                mode: 'edit',
                existing: tx,
                accounts,
                categories,
                sources,
                tags,
                onSaved: () => {
                  showToast('Transaction updated');
                  return draw();
                },
              })
            );

            const btnRev = document.createElement('button');
            btnRev.type = 'button';
            btnRev.className = 'btn danger sm';
            btnRev.style.marginLeft = '6px';
            btnRev.textContent = 'Reverse';
            btnRev.addEventListener('click', async () => {
              const res = await openFormModal({
                title: 'Reverse Transaction',
                submitLabel: 'Confirm Reversal',
                fields: [
                  { name: 'reason', label: 'Mandatory Reversal Reason', required: true, maxLength: 200, placeholder: 'e.g. Duplicate or entered in error' },
                ],
                onSubmit: (v) => {
                  if (!v.reason || !v.reason.trim()) throw new Error('Reversal reason is required');
                  return window.monetra.transactions.reverse(tx.id, tx.version, v.reason.trim());
                },
              });
              if (res) {
                showToast('Transaction reversed and preserved in audit history');
                await draw();
              }
            });

            tdAct.append(btnEd, btnRev);
          } else {
            tdAct.textContent = 'Locked';
          }

          tr.append(tdType, tdAmt, tdAcc, tdCat, tdTags, tdDt, tdSt, tdAct);
          tbody.appendChild(tr);
        }

        tbl.append(thead, tbody);
        wrap.appendChild(tbl);
        panel.appendChild(wrap);
      }

      container.appendChild(panel);
    }

    await draw();
  };
}

window.MonetraPages.transactions = createTransactionsView(null);
window.MonetraPages.income = createTransactionsView('income');
window.MonetraPages.expenses = createTransactionsView('expense');
window.MonetraPages.transfers = createTransactionsView('transfer');
window.MonetraPages.openMetadataManager = openMetadataManager;
