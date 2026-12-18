'use strict';

window.MonetraPages = window.MonetraPages || {};

function formatDenomBreakdown(denominations) {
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

window.MonetraPages['my-savings'] = async function renderMySavings(container) {
  const { fmtPaise, fmtDate } = window.MonetraUtils;
  const { openTransactionModal, openFormModal, showToast } = window.MonetraComponents;

  let includeReversed = false;

  async function draw() {
    const [overview, categories, sources, tags] = await Promise.all([
      window.monetra.cashSavings.getOverview({ includeReversed }),
      window.monetra.categories.list({ includeArchived: true }),
      window.monetra.sources.list({ includeArchived: true }),
      window.monetra.tags.list(),
    ]);

    container.textContent = '';

    // 1. Top Totals
    const kpiGrid = document.createElement('section');
    kpiGrid.className = 'kpi-grid';
    for (const [lbl, val, cls] of [
      ['Total Savings', fmtPaise(overview.totalSavingsPaise), 'accent'],
      ['Total Cash & Wallets', fmtPaise(overview.totalCashAccountsPaise), ''],
      ['Total Bank & Vaults', fmtPaise(overview.totalBankAccountsPaise), ''],
    ]) {
      const card = document.createElement('div');
      card.className = `kpi-card ${cls}`;
      const sm = document.createElement('small');
      sm.textContent = lbl;
      const st = document.createElement('strong');
      st.textContent = val;
      card.append(sm, st);
      kpiGrid.appendChild(card);
    }
    container.appendChild(kpiGrid);

    // 2. Money by Storage Location & Money by Account
    const split = document.createElement('section');
    split.className = 'two-col';

    const locPanel = document.createElement('div');
    locPanel.className = 'panel';
    const locH = document.createElement('h2');
    locH.textContent = 'Money by Storage Location';
    locPanel.appendChild(locH);

    if (!overview.byLocation.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      e.textContent = 'No storage locations yet.';
      locPanel.appendChild(e);
    } else {
      const g = document.createElement('div');
      g.className = 'card-grid';
      for (const loc of overview.byLocation) {
        const c = document.createElement('div');
        c.className = 'sub-card';
        const nm = document.createElement('strong');
        nm.textContent = loc.name + (loc.is_archived ? ' (Archived)' : '');
        const amt = document.createElement('div');
        amt.style.fontSize = '1.15rem';
        amt.style.fontWeight = '700';
        amt.textContent = fmtPaise(loc.total_paise);
        const cnt = document.createElement('div');
        cnt.className = 'desc';
        cnt.textContent = `${loc.entry_count} cash ${loc.entry_count === 1 ? 'entry' : 'entries'}`;
        c.append(nm, amt, cnt);
        g.appendChild(c);
      }
      locPanel.appendChild(g);
    }

    const accPanel = document.createElement('div');
    accPanel.className = 'panel';
    const accH = document.createElement('h2');
    accH.textContent = 'Money by Account';
    accPanel.appendChild(accH);

    if (!overview.accounts.length) {
      const e = document.createElement('div');
      e.className = 'empty-state';
      e.textContent = 'No accounts yet.';
      accPanel.appendChild(e);
    } else {
      const g = document.createElement('div');
      g.className = 'card-grid';
      for (const acc of overview.accounts) {
        const c = document.createElement('div');
        c.className = 'sub-card';
        const nm = document.createElement('strong');
        nm.textContent = acc.name + (acc.is_archived ? ' (Archived)' : '');
        const amt = document.createElement('div');
        amt.style.fontSize = '1.15rem';
        amt.style.fontWeight = '700';
        amt.textContent = fmtPaise(acc.balance_paise);
        const meta = document.createElement('div');
        meta.className = 'desc';
        meta.textContent = `Type: ${acc.type} • Unallocated: ${fmtPaise(acc.unallocated_paise)}`;
        c.append(nm, amt, meta);
        g.appendChild(c);
      }
      accPanel.appendChild(g);
    }

    split.append(locPanel, accPanel);
    container.appendChild(split);

    // 3. Recent Cash Entries & Denomination Breakdown
    const histPanel = document.createElement('section');
    histPanel.className = 'panel';
    const histHead = document.createElement('div');
    histHead.className = 'section-head';
    const histH = document.createElement('h2');
    histH.textContent = 'Cash Savings History & Denomination Breakdown';

    const revLbl = document.createElement('label');
    revLbl.className = 'pill';
    revLbl.style.cursor = 'pointer';
    const revChk = document.createElement('input');
    revChk.type = 'checkbox';
    revChk.checked = includeReversed;
    revChk.style.marginRight = '5px';
    revChk.addEventListener('change', () => {
      includeReversed = revChk.checked;
      draw();
    });
    revLbl.append(revChk, document.createTextNode('Show Reversed'));
    histHead.append(histH, revLbl);
    histPanel.appendChild(histHead);

    if (!overview.entries.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No cash denomination entries yet. Use "Add My Savings" on the Home page to record your first cash deposit.';
      histPanel.appendChild(empty);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const tbl = document.createElement('table');
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      for (const h of ['Date', 'Storage Location', 'Account', 'Amount', 'Denomination Breakdown', 'Status', 'Actions']) {
        const th = document.createElement('th');
        th.textContent = h;
        hr.appendChild(th);
      }
      thead.appendChild(hr);

      const tbody = document.createElement('tbody');
      for (const entry of overview.entries) {
        const tr = document.createElement('tr');
        const tdDt = document.createElement('td');
        tdDt.textContent = fmtDate(entry.occurred_at);
        const tdLoc = document.createElement('td');
        tdLoc.textContent = entry.storage_location_name || '—';
        const tdAcc = document.createElement('td');
        tdAcc.textContent = entry.account_name || '—';
        const tdAmt = document.createElement('td');
        tdAmt.textContent = fmtPaise(entry.amount_paise);
        const tdDen = document.createElement('td');
        tdDen.textContent = formatDenomBreakdown(entry.denominations);
        const tdSt = document.createElement('td');
        tdSt.className = entry.is_reversed ? 'tag-err' : 'tag-ok';
        tdSt.textContent = entry.is_reversed
          ? `Reversed (${entry.reversal_reason || 'No reason'})`
          : `Active (v${entry.version})`;

        const tdAct = document.createElement('td');
        if (!entry.is_reversed) {
          const btnEd = document.createElement('button');
          btnEd.type = 'button';
          btnEd.className = 'btn ghost sm';
          btnEd.textContent = 'Edit';
          btnEd.addEventListener('click', () =>
            openTransactionModal({
              mode: 'edit',
              existing: entry,
              accounts: overview.accounts,
              categories,
              sources,
              tags,
              onSaved: () => {
                showToast('Cash entry updated');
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
              title: 'Reverse Cash Entry',
              submitLabel: 'Confirm Reversal',
              fields: [
                { name: 'reason', label: 'Mandatory Reversal Reason', required: true, maxLength: 200 },
              ],
              onSubmit: (v) => {
                if (!v.reason || !v.reason.trim()) throw new Error('Reversal reason is required');
                return window.monetra.transactions.reverse(entry.id, entry.version, v.reason.trim());
              },
            });
            if (res) {
              showToast('Cash entry reversed');
              await draw();
            }
          });
          tdAct.append(btnEd, btnRev);
        } else {
          tdAct.textContent = 'Locked';
        }

        tr.append(tdDt, tdLoc, tdAcc, tdAmt, tdDen, tdSt, tdAct);
        tbody.appendChild(tr);
      }
      tbl.append(thead, tbody);
      wrap.appendChild(tbl);
      histPanel.appendChild(wrap);
    }

    container.appendChild(histPanel);
  }

  await draw();
};
