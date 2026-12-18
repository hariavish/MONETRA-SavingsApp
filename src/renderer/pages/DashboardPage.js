'use strict';

window.MonetraPages = window.MonetraPages || {};

window.MonetraPages.dashboard = async function renderDashboard(container, { onNavigate }) {
  const { fmtPaise, fmtDate } = window.MonetraUtils;
  const { openFormModal, showToast, confirmDialog } = window.MonetraComponents;

  let showArchived = false;

  async function draw() {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const [summary, accounts, recentTxs, goals, budgets, categories, sources] = await Promise.all([
      window.monetra.balances.getSummary(),
      window.monetra.accounts.list({ includeArchived: true }),
      window.monetra.transactions.list({ limit: 8 }),
      window.monetra.goals.list({ includeArchived: false }),
      window.monetra.budgets.list(monthKey),
      window.monetra.categories.list({ includeArchived: true }),
      window.monetra.sources.list({ includeArchived: true }),
    ]);

    const accMap = new Map(accounts.map((a) => [a.id, a]));
    const catMap = new Map(categories.map((c) => [c.id, c]));
    const srcMap = new Map(sources.map((s) => [s.id, s]));

    container.textContent = '';

    // 1. KPI Summary Grid (6 required metrics)
    const kpiGrid = document.createElement('section');
    kpiGrid.className = 'kpi-grid';
    const kpis = [
      { label: 'Total Balance (incl. archived)', value: fmtPaise(summary.total_balance_paise), cls: 'accent' },
      { label: 'Total Income', value: fmtPaise(summary.total_income_paise), cls: '' },
      { label: 'Total Expenses', value: fmtPaise(summary.total_expense_paise), cls: '' },
      { label: 'Savings Allocated', value: fmtPaise(summary.total_allocated_paise), cls: '' },
      { label: 'Unallocated Balance', value: fmtPaise(summary.total_unallocated_paise), cls: summary.total_unallocated_paise < 0 ? 'warn' : '' },
      { label: 'Goal Allocation Deficit', value: fmtPaise(summary.total_deficit_paise), cls: summary.total_deficit_paise > 0 ? 'danger' : '' },
    ];
    for (const k of kpis) {
      const card = document.createElement('div');
      card.className = `kpi-card ${k.cls}`;
      const sm = document.createElement('small');
      sm.textContent = k.label;
      const st = document.createElement('strong');
      st.textContent = k.value;
      card.append(sm, st);
      kpiGrid.appendChild(card);
    }
    container.appendChild(kpiGrid);

    // 2. Account Overview
    const accPanel = document.createElement('section');
    accPanel.className = 'panel';
    const accHead = document.createElement('div');
    accHead.className = 'section-head';
    const accTitle = document.createElement('h2');
    accTitle.textContent = 'Account Overview';

    const accActions = document.createElement('div');
    accActions.className = 'btn-row';
    accActions.style.marginTop = '0';

    const btnArchToggle = document.createElement('button');
    btnArchToggle.type = 'button';
    btnArchToggle.className = 'btn ghost sm';
    btnArchToggle.textContent = showArchived ? 'Hide Archived' : 'Show Archived';
    btnArchToggle.addEventListener('click', () => {
      showArchived = !showArchived;
      draw();
    });

    const btnNewAcc = document.createElement('button');
    btnNewAcc.type = 'button';
    btnNewAcc.className = 'btn primary sm';
    btnNewAcc.textContent = '+ New Account';
    btnNewAcc.addEventListener('click', async () => {
      const created = await openFormModal({
        title: 'Create Account',
        submitLabel: 'Create Account',
        fields: [
          { name: 'name', label: 'Account Name', required: true, maxLength: 60, placeholder: 'e.g. Primary Bank' },
          {
            name: 'type',
            label: 'Account Type',
            type: 'select',
            value: 'bank',
            options: [
              { value: 'bank', label: 'Bank Account' },
              { value: 'cash', label: 'Cash' },
              { value: 'wallet', label: 'Digital Wallet' },
              { value: 'savings', label: 'Savings Vault' },
            ],
          },
          { name: 'openingBalance', label: 'Opening Balance (₹)', value: '0.00', placeholder: '0.00' },
        ],
        onSubmit: (v) => window.monetra.accounts.create(v),
      });
      if (created) {
        showToast(`Account "${created.name}" created`);
        await draw();
      }
    });

    accActions.append(btnArchToggle, btnNewAcc);
    accHead.append(accTitle, accActions);
    accPanel.appendChild(accHead);

    const visibleAccounts = showArchived ? accounts : accounts.filter((a) => !a.is_archived);
    if (!visibleAccounts.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = accounts.length
        ? 'All accounts are currently archived. Toggle "Show Archived" to view them.'
        : 'No accounts yet. Click "+ New Account" to create your first account.';
      accPanel.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'card-grid';
      for (const acc of visibleAccounts) {
        const card = document.createElement('div');
        card.className = 'sub-card';

        const head = document.createElement('div');
        head.className = 'sub-card-head';
        const nm = document.createElement('strong');
        nm.textContent = acc.name;
        const badges = document.createElement('div');
        const typePill = document.createElement('span');
        typePill.className = 'pill';
        typePill.textContent = acc.type;
        badges.appendChild(typePill);
        if (acc.is_archived) {
          const archPill = document.createElement('span');
          archPill.className = 'pill warn';
          archPill.style.marginLeft = '6px';
          archPill.textContent = 'Archived';
          badges.appendChild(archPill);
        }
        head.append(nm, badges);

        const bal = document.createElement('div');
        bal.style.fontSize = '1.25rem';
        bal.style.fontWeight = '700';
        bal.textContent = fmtPaise(acc.balance_paise);

        const meta = document.createElement('div');
        meta.className = 'desc';
        meta.textContent = `Allocated: ${fmtPaise(acc.allocated_paise)} | Unallocated: ${fmtPaise(acc.unallocated_paise)}`;

        card.append(head, bal, meta);

        if (acc.deficit_paise > 0) {
          const def = document.createElement('div');
          def.className = 'pill err';
          def.textContent = `Allocation Deficit: ${fmtPaise(acc.deficit_paise)}`;
          card.appendChild(def);
        }

        const rowBtns = document.createElement('div');
        rowBtns.className = 'btn-row';
        rowBtns.style.marginTop = '4px';

        const btnEdit = document.createElement('button');
        btnEdit.type = 'button';
        btnEdit.className = 'btn ghost sm';
        btnEdit.textContent = 'Edit';
        btnEdit.addEventListener('click', async () => {
          const upd = await openFormModal({
            title: 'Edit Account',
            fields: [
              { name: 'name', label: 'Account Name', required: true, maxLength: 60, value: acc.name },
              {
                name: 'type',
                label: 'Account Type',
                type: 'select',
                value: acc.type,
                options: [
                  { value: 'bank', label: 'Bank Account' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'wallet', label: 'Digital Wallet' },
                  { value: 'savings', label: 'Savings Vault' },
                ],
              },
            ],
            onSubmit: (v) => window.monetra.accounts.update({ id: acc.id, ...v }),
          });
          if (upd) {
            showToast('Account updated');
            await draw();
          }
        });

        const btnArch = document.createElement('button');
        btnArch.type = 'button';
        btnArch.className = 'btn ghost sm';
        btnArch.textContent = acc.is_archived ? 'Restore' : 'Archive';
        btnArch.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: acc.is_archived ? 'Restore Account' : 'Archive Account',
            message: acc.is_archived
              ? `Restore "${acc.name}" to active accounts?`
              : `Archive "${acc.name}"? Its historical balance (${fmtPaise(acc.balance_paise)}) remains included in Total Balance.`,
            confirmLabel: acc.is_archived ? 'Restore' : 'Archive',
          });
          if (!ok) return;
          await window.monetra.accounts.setArchived(acc.id, !acc.is_archived);
          showToast(acc.is_archived ? 'Account restored' : 'Account archived');
          await draw();
        });

        rowBtns.append(btnEdit, btnArch);
        card.appendChild(rowBtns);
        grid.appendChild(card);
      }
      accPanel.appendChild(grid);
    }
    container.appendChild(accPanel);

    // 3. Recent Transactions + Goals & Budgets Snapshot
    const split = document.createElement('section');
    split.className = 'two-col';

    // Recent Transactions
    const txPanel = document.createElement('div');
    txPanel.className = 'panel';
    const txHead = document.createElement('div');
    txHead.className = 'section-head';
    const txTitle = document.createElement('h2');
    txTitle.textContent = 'Recent Transactions';
    const btnAllTx = document.createElement('button');
    btnAllTx.type = 'button';
    btnAllTx.className = 'btn ghost sm';
    btnAllTx.textContent = 'View All';
    btnAllTx.addEventListener('click', () => onNavigate('transactions'));
    txHead.append(txTitle, btnAllTx);
    txPanel.appendChild(txHead);

    if (!recentTxs.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No transactions recorded yet.';
      txPanel.appendChild(empty);
    } else {
      const tblWrap = document.createElement('div');
      tblWrap.className = 'table-wrap';
      const tbl = document.createElement('table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Type', 'Amount', 'Account', 'Details', 'Date']) {
        const th = document.createElement('th');
        th.textContent = h;
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      const tbody = document.createElement('tbody');
      for (const tx of recentTxs) {
        const tr = document.createElement('tr');
        const tdT = document.createElement('td');
        tdT.textContent = tx.type;
        const tdA = document.createElement('td');
        tdA.textContent = fmtPaise(tx.amount_paise);
        const tdAcc = document.createElement('td');
        const fromNm = accMap.get(tx.account_id)?.name || 'Unknown';
        const toNm = tx.to_account_id ? accMap.get(tx.to_account_id)?.name || 'Unknown' : '';
        tdAcc.textContent = tx.type === 'transfer' ? `${fromNm} → ${toNm}` : fromNm;
        const tdDet = document.createElement('td');
        tdDet.textContent =
          catMap.get(tx.category_id)?.name || srcMap.get(tx.source_id)?.name || tx.note || '—';
        const tdDt = document.createElement('td');
        tdDt.textContent = fmtDate(tx.occurred_at);
        tr.append(tdT, tdA, tdAcc, tdDet, tdDt);
        tbody.appendChild(tr);
      }
      tbl.append(thead, tbody);
      tblWrap.appendChild(tbl);
      txPanel.appendChild(tblWrap);
    }

    // Goals & Budgets Overview
    const gbCol = document.createElement('div');
    gbCol.style.display = 'grid';
    gbCol.style.gap = '18px';

    // Goals card
    const gPanel = document.createElement('div');
    gPanel.className = 'panel';
    const gHead = document.createElement('div');
    gHead.className = 'section-head';
    const gTitle = document.createElement('h2');
    gTitle.textContent = 'Savings Goals Overview';
    const btnAllG = document.createElement('button');
    btnAllG.type = 'button';
    btnAllG.className = 'btn ghost sm';
    btnAllG.textContent = 'Manage Goals';
    btnAllG.addEventListener('click', () => onNavigate('goals'));
    gHead.append(gTitle, btnAllG);
    gPanel.appendChild(gHead);

    if (!goals.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No active savings goals.';
      gPanel.appendChild(empty);
    } else {
      for (const g of goals.slice(0, 4)) {
        const row = document.createElement('div');
        row.style.marginBottom = '10px';
        const top = document.createElement('div');
        top.className = 'sub-card-head';
        const nm = document.createElement('span');
        nm.textContent = g.name;
        const val = document.createElement('span');
        val.className = 'desc';
        val.textContent = `${fmtPaise(g.allocated_paise)} / ${fmtPaise(g.target_paise)} (${g.progress_pct}%)`;
        top.append(nm, val);

        const track = document.createElement('div');
        track.className = 'progress-track';
        track.style.marginTop = '5px';
        const fill = document.createElement('div');
        fill.className = 'progress-fill';
        fill.style.width = `${g.progress_pct}%`;
        track.appendChild(fill);
        row.append(top, track);
        if (g.has_allocation_deficit) {
          const d = document.createElement('div');
          d.className = 'tag-warn';
          d.style.fontSize = '0.76rem';
          d.textContent = `Backing deficit: ${fmtPaise(g.backing_deficit_paise)}`;
          row.appendChild(d);
        }
        gPanel.appendChild(row);
      }
    }

    // Budgets card
    const bPanel = document.createElement('div');
    bPanel.className = 'panel';
    const bHead = document.createElement('div');
    bHead.className = 'section-head';
    const bTitle = document.createElement('h2');
    bTitle.textContent = `Budgets (${monthKey})`;
    const btnAllB = document.createElement('button');
    btnAllB.type = 'button';
    btnAllB.className = 'btn ghost sm';
    btnAllB.textContent = 'Manage Budgets';
    btnAllB.addEventListener('click', () => onNavigate('budgets'));
    bHead.append(bTitle, btnAllB);
    bPanel.appendChild(bHead);

    if (!budgets.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = `No budgets configured for ${monthKey}.`;
      bPanel.appendChild(empty);
    } else {
      for (const b of budgets.slice(0, 4)) {
        const row = document.createElement('div');
        row.style.marginBottom = '10px';
        const top = document.createElement('div');
        top.className = 'sub-card-head';
        const nm = document.createElement('span');
        nm.textContent = b.category_name;
        const val = document.createElement('span');
        val.className = b.is_over_budget ? 'tag-err' : 'desc';
        val.textContent = `${fmtPaise(b.spent_paise)} / ${fmtPaise(b.limit_paise)} (${b.utilization_pct}%)`;
        top.append(nm, val);

        const track = document.createElement('div');
        track.className = 'progress-track';
        track.style.marginTop = '5px';
        const fill = document.createElement('div');
        fill.className = `progress-fill${b.is_over_budget ? ' over' : ''}`;
        fill.style.width = `${Math.min(100, b.utilization_pct)}%`;
        track.appendChild(fill);
        row.append(top, track);
        bPanel.appendChild(row);
      }
    }

    gbCol.append(gPanel, bPanel);
    split.append(txPanel, gbCol);
    container.appendChild(split);
  }

  await draw();
};
