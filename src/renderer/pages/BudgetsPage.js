'use strict';

window.MonetraPages = window.MonetraPages || {};

window.MonetraPages.budgets = async function renderBudgets(container) {
  const { fmtPaise } = window.MonetraUtils;
  const { openFormModal, confirmDialog, showToast } = window.MonetraComponents;

  const now = new Date();
  let monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let includeArchived = false;

  async function draw() {
    const [budgets, expenseCategories] = await Promise.all([
      window.monetra.budgets.list(monthKey, { includeArchived }),
      window.monetra.categories.list({ type: 'expense', includeArchived: false }),
    ]);

    container.textContent = '';

    const panel = document.createElement('section');
    panel.className = 'panel';

    const head = document.createElement('div');
    head.className = 'section-head';
    const title = document.createElement('h2');
    title.textContent = 'Monthly & Category Budgets';

    const controls = document.createElement('div');
    controls.className = 'toolbar';
    controls.style.marginBottom = '0';

    const monthInp = document.createElement('input');
    monthInp.type = 'month';
    monthInp.className = 'inp';
    monthInp.value = monthKey;
    monthInp.addEventListener('change', () => {
      if (monthInp.value) {
        monthKey = monthInp.value;
        draw();
      }
    });

    const btnArchToggle = document.createElement('button');
    btnArchToggle.type = 'button';
    btnArchToggle.className = 'btn ghost sm';
    btnArchToggle.textContent = includeArchived ? 'Hide Archived' : 'Show Archived History';
    btnArchToggle.addEventListener('click', () => {
      includeArchived = !includeArchived;
      draw();
    });

    const btnOverall = document.createElement('button');
    btnOverall.type = 'button';
    btnOverall.className = 'btn primary sm';
    btnOverall.textContent = '+ Set Overall Budget';
    btnOverall.addEventListener('click', async () => {
      const res = await openFormModal({
        title: `Set Overall Budget (${monthKey})`,
        fields: [{ name: 'limitAmount', label: 'Monthly Limit (₹)', required: true, placeholder: '10000.00' }],
        onSubmit: (v) =>
          window.monetra.budgets.upsert({ categoryId: null, monthKey, limitAmount: v.limitAmount }),
      });
      if (res) {
        showToast('Overall monthly budget saved');
        await draw();
      }
    });

    const btnCat = document.createElement('button');
    btnCat.type = 'button';
    btnCat.className = 'btn primary sm';
    btnCat.textContent = '+ Set Category Budget';
    btnCat.addEventListener('click', async () => {
      if (!expenseCategories.length) {
        showToast('Create an expense category in Transactions first');
        return;
      }
      const res = await openFormModal({
        title: `Set Category Budget (${monthKey})`,
        fields: [
          {
            name: 'categoryId',
            label: 'Expense Category',
            type: 'select',
            value: expenseCategories[0].id,
            options: expenseCategories.map((c) => ({ value: c.id, label: c.name })),
          },
          { name: 'limitAmount', label: 'Monthly Limit (₹)', required: true, placeholder: '2500.00' },
        ],
        onSubmit: (v) =>
          window.monetra.budgets.upsert({
            categoryId: v.categoryId,
            monthKey,
            limitAmount: v.limitAmount,
          }),
      });
      if (res) {
        showToast('Category budget saved');
        await draw();
      }
    });

    controls.append(monthInp, btnArchToggle, btnOverall, btnCat);
    head.append(title, controls);
    panel.appendChild(head);

    if (!budgets.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = `No budgets found for ${monthKey}.`;
      panel.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'card-grid';

      for (const b of budgets) {
        const card = document.createElement('div');
        card.className = 'sub-card';

        const ch = document.createElement('div');
        ch.className = 'sub-card-head';
        const nm = document.createElement('strong');
        nm.textContent = b.category_name;

        const pills = document.createElement('div');
        if (b.is_archived) {
          const ap = document.createElement('span');
          ap.className = 'pill warn';
          ap.textContent = 'Archived';
          pills.appendChild(ap);
        } else if (b.is_over_budget) {
          const op = document.createElement('span');
          op.className = 'pill err';
          op.textContent = 'Over Budget';
          pills.appendChild(op);
        } else {
          const okp = document.createElement('span');
          okp.className = 'pill ok';
          okp.textContent = `${b.utilization_pct}% Used`;
          pills.appendChild(okp);
        }
        ch.append(nm, pills);

        const nums = document.createElement('div');
        nums.className = 'desc';
        const remTxt =
          b.remaining_paise >= 0
            ? `Remaining: ${fmtPaise(b.remaining_paise)}`
            : `Exceeded by: ${fmtPaise(Math.abs(b.remaining_paise))}`;
        nums.textContent = `Spent: ${fmtPaise(b.spent_paise)} / Limit: ${fmtPaise(b.limit_paise)} • ${remTxt}`;

        const track = document.createElement('div');
        track.className = 'progress-track';
        const fill = document.createElement('div');
        fill.className = `progress-fill${b.is_over_budget ? ' over' : ''}`;
        fill.style.width = `${Math.min(100, b.utilization_pct)}%`;
        track.appendChild(fill);

        card.append(ch, nums, track);

        if (!b.is_archived) {
          const btns = document.createElement('div');
          btns.className = 'btn-row';
          btns.style.marginTop = '4px';

          const btnEdit = document.createElement('button');
          btnEdit.type = 'button';
          btnEdit.className = 'btn ghost sm';
          btnEdit.textContent = 'Edit Limit';
          btnEdit.addEventListener('click', async () => {
            const res = await openFormModal({
              title: `Edit Budget: ${b.category_name}`,
              fields: [
                { name: 'limitAmount', label: 'New Limit (₹)', required: true, value: (b.limit_paise / 100).toFixed(2) },
              ],
              onSubmit: (v) =>
                window.monetra.budgets.upsert({
                  categoryId: b.category_id,
                  monthKey: b.month_key,
                  limitAmount: v.limitAmount,
                }),
            });
            if (res) {
              showToast('Budget updated');
              await draw();
            }
          });

          const btnArch = document.createElement('button');
          btnArch.type = 'button';
          btnArch.className = 'btn ghost sm';
          btnArch.textContent = 'Archive';
          btnArch.addEventListener('click', async () => {
            const ok = await confirmDialog({
              title: 'Archive Budget',
              message: `Archive the ${b.month_key} budget for "${b.category_name}"? Historical records are preserved.`,
              confirmLabel: 'Archive',
            });
            if (!ok) return;
            await window.monetra.budgets.archive(b.id);
            showToast('Budget archived');
            await draw();
          });

          btns.append(btnEdit, btnArch);
          card.appendChild(btns);
        }

        grid.appendChild(card);
      }

      panel.appendChild(grid);
    }

    container.appendChild(panel);
  }

  await draw();
};
