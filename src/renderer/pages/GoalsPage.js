'use strict';

window.MonetraPages = window.MonetraPages || {};

window.MonetraPages.goals = async function renderGoals(container) {
  const { fmtPaise, fmtDate } = window.MonetraUtils;
  const { openFormModal, confirmDialog, showToast } = window.MonetraComponents;

  let includeArchived = false;

  async function showHistoryModal(goal, accounts) {
    const accMap = new Map(accounts.map((a) => [a.id, a.name]));
    const allocs = await window.monetra.goals.listAllocations({ goalId: goal.id });
    const previouslyFocused = document.activeElement;

    const dlg = document.createElement('dialog');
    dlg.className = 'modal';
    dlg.style.width = 'min(620px, 94vw)';

    const head = document.createElement('div');
    head.className = 'section-head';
    const h2 = document.createElement('h2');
    h2.textContent = `Allocation History — ${goal.name}`;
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

    if (!allocs.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No allocations or releases recorded for this goal yet.';
      dlg.appendChild(empty);
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      const tbl = document.createElement('table');
      const tbody = document.createElement('tbody');
      for (const a of allocs) {
        const tr = document.createElement('tr');
        const tdAmt = document.createElement('td');
        tdAmt.className = a.amount_paise >= 0 ? 'tag-ok' : 'tag-warn';
        tdAmt.textContent = (a.amount_paise >= 0 ? '+' : '') + fmtPaise(a.amount_paise);
        const tdAcc = document.createElement('td');
        tdAcc.textContent = accMap.get(a.account_id) || 'Unknown';
        const tdNote = document.createElement('td');
        tdNote.textContent = a.note || '—';
        const tdDt = document.createElement('td');
        tdDt.textContent = fmtDate(a.occurred_at);
        tr.append(tdAmt, tdAcc, tdNote, tdDt);
        tbody.appendChild(tr);
      }
      tbl.appendChild(tbody);
      wrap.appendChild(tbl);
      dlg.appendChild(wrap);
    }

    document.body.appendChild(dlg);
    dlg.showModal();
  }

  async function draw() {
    const [goals, accounts] = await Promise.all([
      window.monetra.goals.list({ includeArchived }),
      window.monetra.accounts.list({ includeArchived: true }),
    ]);
    const activeAccounts = accounts.filter((a) => !a.is_archived);

    container.textContent = '';

    const panel = document.createElement('section');
    panel.className = 'panel';

    const head = document.createElement('div');
    head.className = 'section-head';
    const title = document.createElement('h2');
    title.textContent = 'Savings Goals & Virtual Allocations';

    const controls = document.createElement('div');
    controls.className = 'btn-row';
    controls.style.marginTop = '0';

    const btnArchToggle = document.createElement('button');
    btnArchToggle.type = 'button';
    btnArchToggle.className = 'btn ghost sm';
    btnArchToggle.textContent = includeArchived ? 'Hide Archived' : 'Show Archived';
    btnArchToggle.addEventListener('click', () => {
      includeArchived = !includeArchived;
      draw();
    });

    const btnNew = document.createElement('button');
    btnNew.type = 'button';
    btnNew.className = 'btn primary sm';
    btnNew.textContent = '+ New Savings Goal';
    btnNew.addEventListener('click', async () => {
      const res = await openFormModal({
        title: 'Create Savings Goal',
        fields: [
          { name: 'name', label: 'Goal Name', required: true, maxLength: 80, placeholder: 'e.g. Emergency Fund' },
          { name: 'targetAmount', label: 'Target Amount (₹)', required: true, placeholder: '50000.00' },
          { name: 'deadlineDate', label: 'Target Date (optional)', type: 'date' },
        ],
        onSubmit: (v) =>
          window.monetra.goals.create({
            name: v.name,
            targetAmount: v.targetAmount,
            deadlineAt: v.deadlineDate ? new Date(`${v.deadlineDate}T00:00:00`).getTime() : null,
          }),
      });
      if (res) {
        showToast('Savings goal created');
        await draw();
      }
    });

    controls.append(btnArchToggle, btnNew);
    head.append(title, controls);
    panel.appendChild(head);

    if (!goals.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No savings goals yet. Click "+ New Savings Goal" to start earmarking savings.';
      panel.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'card-grid';

      for (const g of goals) {
        const card = document.createElement('div');
        card.className = 'sub-card';

        const ch = document.createElement('div');
        ch.className = 'sub-card-head';
        const nm = document.createElement('strong');
        nm.textContent = g.name;
        const pill = document.createElement('span');
        pill.className = `pill ${g.is_archived ? 'warn' : g.is_completed ? 'ok' : ''}`;
        pill.textContent = g.is_archived ? 'Archived' : g.is_completed ? 'Completed' : `${g.progress_pct}%`;
        ch.append(nm, pill);

        const nums = document.createElement('div');
        nums.className = 'desc';
        nums.textContent = `Allocated: ${fmtPaise(g.allocated_paise)} / Target: ${fmtPaise(g.target_paise)} • Remaining: ${fmtPaise(g.remaining_paise)}`;

        const track = document.createElement('div');
        track.className = 'progress-track';
        const fill = document.createElement('div');
        fill.className = 'progress-fill';
        fill.style.width = `${g.progress_pct}%`;
        track.appendChild(fill);

        card.append(ch, nums, track);

        if (g.deadline_at) {
          const dl = document.createElement('div');
          dl.className = 'desc';
          dl.textContent = `Target date: ${new Date(g.deadline_at).toLocaleDateString('en-IN')}`;
          card.appendChild(dl);
        }

        if (g.has_allocation_deficit) {
          const def = document.createElement('div');
          def.className = 'pill err';
          def.textContent = `Backing Deficit: ${fmtPaise(g.backing_deficit_paise)}`;
          card.appendChild(def);
        }

        const btns = document.createElement('div');
        btns.className = 'btn-row';
        btns.style.marginTop = '4px';

        if (!g.is_archived) {
          const btnAlloc = document.createElement('button');
          btnAlloc.type = 'button';
          btnAlloc.className = 'btn primary sm';
          btnAlloc.textContent = 'Allocate';
          btnAlloc.addEventListener('click', async () => {
            if (!activeAccounts.length) {
              showToast('Create an active account first');
              return;
            }
            const res = await openFormModal({
              title: `Allocate to "${g.name}"`,
              submitLabel: 'Allocate',
              fields: [
                {
                  name: 'accountId',
                  label: 'Source Account (unallocated cash)',
                  type: 'select',
                  value: activeAccounts[0].id,
                  options: activeAccounts.map((a) => ({
                    value: a.id,
                    label: `${a.name} (Unallocated: ${fmtPaise(a.unallocated_paise)})`,
                  })),
                },
                { name: 'amount', label: 'Amount (₹)', required: true, placeholder: '500.00' },
                { name: 'note', label: 'Note', maxLength: 300 },
              ],
              onSubmit: (v) =>
                window.monetra.goals.allocate({
                  goalId: g.id,
                  accountId: v.accountId,
                  amount: v.amount,
                  note: v.note || null,
                }),
            });
            if (res) {
              showToast('Funds earmarked to goal');
              await draw();
            }
          });
          btns.appendChild(btnAlloc);
        }

        if (g.allocated_paise > 0) {
          const btnRel = document.createElement('button');
          btnRel.type = 'button';
          btnRel.className = 'btn ghost sm';
          btnRel.textContent = 'Release';
          btnRel.addEventListener('click', async () => {
            const res = await openFormModal({
              title: `Release from "${g.name}"`,
              submitLabel: 'Release Funds',
              fields: [
                {
                  name: 'accountId',
                  label: 'Account',
                  type: 'select',
                  value: accounts[0]?.id || '',
                  options: accounts.map((a) => ({ value: a.id, label: a.name })),
                },
                { name: 'amount', label: 'Amount to Release (₹, enter positive or negative)', required: true, placeholder: '200.00' },
                { name: 'note', label: 'Note', maxLength: 300 },
              ],
              onSubmit: (v) => {
                const raw = String(v.amount).trim();
                const neg = raw.startsWith('-') ? raw : `-${raw}`;
                return window.monetra.goals.release({
                  goalId: g.id,
                  accountId: v.accountId,
                  amount: neg,
                  note: v.note || null,
                });
              },
            });
            if (res) {
              showToast('Allocation released back to unallocated');
              await draw();
            }
          });
          btns.appendChild(btnRel);
        }

        const btnHist = document.createElement('button');
        btnHist.type = 'button';
        btnHist.className = 'btn ghost sm';
        btnHist.textContent = 'History';
        btnHist.addEventListener('click', () => showHistoryModal(g, accounts));

        const btnArch = document.createElement('button');
        btnArch.type = 'button';
        btnArch.className = 'btn ghost sm';
        btnArch.textContent = g.is_archived ? 'Restore' : 'Archive';
        btnArch.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: g.is_archived ? 'Restore Goal' : 'Archive Goal',
            message: `${g.is_archived ? 'Restore' : 'Archive'} "${g.name}"?`,
            confirmLabel: g.is_archived ? 'Restore' : 'Archive',
          });
          if (!ok) return;
          await window.monetra.goals.setArchived(g.id, !g.is_archived);
          showToast(g.is_archived ? 'Goal restored' : 'Goal archived');
          await draw();
        });

        btns.append(btnHist, btnArch);
        card.appendChild(btns);
        grid.appendChild(card);
      }

      panel.appendChild(grid);
    }

    container.appendChild(panel);
  }

  await draw();
};
