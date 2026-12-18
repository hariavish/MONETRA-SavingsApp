'use strict';

window.MonetraPages = window.MonetraPages || {};

window.MonetraPages.analytics = async function renderAnalytics(container) {
  const { fmtPaise } = window.MonetraUtils;
  let activeCharts = [];

  function destroyCharts() {
    for (const c of activeCharts) {
      try { c.destroy(); } catch {}
    }
    activeCharts = [];
  }

  const state = {
    range: 'all',
    fromDate: '',
    toDate: '',
    accountId: '',
  };

  async function draw() {
    destroyCharts();
    const now = new Date();
    let fromTs = null;
    let toTs = null;
    if (state.range === 'month') {
      fromTs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
      toTs = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).getTime();
    } else if (state.range === 'year') {
      fromTs = new Date(now.getFullYear(), 0, 1).getTime();
      toTs = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999).getTime();
    } else if (state.range === 'custom') {
      fromTs = state.fromDate ? new Date(`${state.fromDate}T00:00:00`).getTime() : null;
      toTs = state.toDate ? new Date(`${state.toDate}T23:59:59.999`).getTime() : null;
    }

    const [accounts, data] = await Promise.all([
      window.monetra.accounts.list({ includeArchived: true }),
      window.monetra.analytics.getOverview({
        fromTs,
        toTs,
        accountId: state.accountId || null,
      }),
    ]);

    container.textContent = '';

    // Filter bar
    const topPanel = document.createElement('section');
    topPanel.className = 'panel';
    const bar = document.createElement('div');
    bar.className = 'toolbar';
    bar.style.marginBottom = '0';

    const rangeSel = document.createElement('select');
    rangeSel.className = 'sel';
    for (const [val, lbl] of [['all', 'All Time'], ['month', 'This Month'], ['year', 'This Year'], ['custom', 'Custom Range']]) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = lbl;
      if (state.range === val) o.selected = true;
      rangeSel.appendChild(o);
    }
    rangeSel.addEventListener('change', () => { state.range = rangeSel.value; draw(); });
    bar.appendChild(rangeSel);

    if (state.range === 'custom') {
      const fInp = document.createElement('input');
      fInp.type = 'date';
      fInp.className = 'inp';
      fInp.value = state.fromDate;
      fInp.addEventListener('change', () => { state.fromDate = fInp.value; draw(); });

      const tInp = document.createElement('input');
      tInp.type = 'date';
      tInp.className = 'inp';
      tInp.value = state.toDate;
      tInp.addEventListener('change', () => { state.toDate = tInp.value; draw(); });
      bar.append(fInp, tInp);
    }

    const accSel = document.createElement('select');
    accSel.className = 'sel';
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = 'All Accounts';
    accSel.appendChild(allOpt);
    for (const a of accounts) {
      const o = document.createElement('option');
      o.value = a.id;
      o.textContent = a.name;
      if (state.accountId === a.id) o.selected = true;
      accSel.appendChild(o);
    }
    accSel.addEventListener('change', () => { state.accountId = accSel.value; draw(); });
    bar.appendChild(accSel);

    if (data.undatedCount > 0) {
      const note = document.createElement('span');
      note.className = 'pill warn';
      note.textContent = `${data.undatedCount} undated transactions excluded from time-series (${fmtPaise(data.undatedNetPaise)})`;
      bar.appendChild(note);
    }

    topPanel.appendChild(bar);
    container.appendChild(topPanel);

    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue('--accent').trim() || '#2ee6a6';
    const accent2 = cs.getPropertyValue('--accent-2').trim() || '#22d3ee';
    const danger = cs.getPropertyValue('--danger').trim() || '#ff5c6c';
    const textClr = cs.getPropertyValue('--text').trim() || '#e8f1f5';
    const palette = [accent, accent2, '#fbbf24', '#a78bfa', '#fb7185', '#34d399', '#fb923c', '#94a3b8'];

    const chartGrid = document.createElement('section');
    chartGrid.className = 'chart-grid';

    const makeChartCard = (title, hasData, buildConfig) => {
      const card = document.createElement('div');
      card.className = 'panel';
      const h2 = document.createElement('h2');
      h2.textContent = title;
      card.appendChild(h2);

      if (!hasData || typeof window.Chart !== 'function') {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Insufficient data for this chart.';
        card.appendChild(empty);
        chartGrid.appendChild(card);
        return;
      }

      const box = document.createElement('div');
      box.className = 'chart-box';
      const canvas = document.createElement('canvas');
      box.appendChild(canvas);
      card.appendChild(box);
      chartGrid.appendChild(card);

      const cfg = buildConfig();
      cfg.options = cfg.options || {};
      cfg.options.responsive = true;
      cfg.options.maintainAspectRatio = false;
      cfg.options.plugins = cfg.options.plugins || {};
      cfg.options.plugins.legend = { labels: { color: textClr } };
      cfg.options.plugins.tooltip = {
        callbacks: {
          label: (ctx) => `${ctx.dataset.label || ctx.label}: ${fmtPaise(Math.round(Number(ctx.raw) * 100))}`,
        },
      };
      activeCharts.push(new window.Chart(canvas.getContext('2d'), cfg));
    };

    const toRs = (paise) => Number((paise / 100).toFixed(2));

    // 1. Income vs Expense
    makeChartCard(
      'Income vs Expense',
      data.incomeVsExpense.income_paise > 0 || data.incomeVsExpense.expense_paise > 0,
      () => ({
        type: 'bar',
        data: {
          labels: ['Income', 'Expenses'],
          datasets: [{
            label: 'Amount (₹)',
            data: [toRs(data.incomeVsExpense.income_paise), toRs(data.incomeVsExpense.expense_paise)],
            backgroundColor: [accent, danger],
          }],
        },
      })
    );

    // 2. Monthly Cash-Flow
    makeChartCard('Monthly Cash Flow', data.monthlyCashflow.length > 0, () => ({
      type: 'bar',
      data: {
        labels: data.monthlyCashflow.map((m) => m.month_key),
        datasets: [
          { label: 'Income', data: data.monthlyCashflow.map((m) => toRs(m.income_paise)), backgroundColor: accent },
          { label: 'Expenses', data: data.monthlyCashflow.map((m) => toRs(m.expense_paise)), backgroundColor: danger },
        ],
      },
    }));

    // 3. Expense Category Breakdown
    makeChartCard('Expense Category Breakdown', data.expenseByCategory.length > 0, () => ({
      type: 'doughnut',
      data: {
        labels: data.expenseByCategory.map((c) => c.name),
        datasets: [{
          label: 'Spent',
          data: data.expenseByCategory.map((c) => toRs(c.total_paise)),
          backgroundColor: palette,
        }],
      },
    }));

    // 4. Income Source Breakdown
    makeChartCard('Income Source Breakdown', data.incomeBySource.length > 0, () => ({
      type: 'doughnut',
      data: {
        labels: data.incomeBySource.map((s) => s.name),
        datasets: [{
          label: 'Earned',
          data: data.incomeBySource.map((s) => toRs(s.total_paise)),
          backgroundColor: palette,
        }],
      },
    }));

    // 5. Net-Worth Trend
    makeChartCard('Net-Worth Trend (Dated)', data.netWorthTrend.length > 0, () => ({
      type: 'line',
      data: {
        labels: data.netWorthTrend.map((n) => n.month_key),
        datasets: [{
          label: 'Cumulative Balance (₹)',
          data: data.netWorthTrend.map((n) => toRs(n.balance_paise)),
          borderColor: accent2,
          tension: 0.25,
        }],
      },
    }));

    // 6. Savings Progress
    makeChartCard('Savings Goal Progress', data.savingsProgress.length > 0, () => ({
      type: 'bar',
      data: {
        labels: data.savingsProgress.map((g) => g.name),
        datasets: [
          { label: 'Allocated', data: data.savingsProgress.map((g) => toRs(g.allocated_paise)), backgroundColor: accent },
          { label: 'Target', data: data.savingsProgress.map((g) => toRs(g.target_paise)), backgroundColor: 'rgba(148,163,184,0.35)' },
        ],
      },
    }));

    // 7. Budget Utilization
    makeChartCard(`Budget Utilization (${data.effectiveMonth})`, data.budgetUtilization.length > 0, () => ({
      type: 'bar',
      data: {
        labels: data.budgetUtilization.map((b) => b.category_name),
        datasets: [
          { label: 'Spent', data: data.budgetUtilization.map((b) => toRs(b.spent_paise)), backgroundColor: danger },
          { label: 'Limit', data: data.budgetUtilization.map((b) => toRs(b.limit_paise)), backgroundColor: accent2 },
        ],
      },
    }));

    // 8. Account Distribution
    makeChartCard('Account Balance Distribution', data.accountDistribution.length > 0, () => ({
      type: 'pie',
      data: {
        labels: data.accountDistribution.map((a) => a.name + (a.is_archived ? ' (Archived)' : '')),
        datasets: [{
          label: 'Balance',
          data: data.accountDistribution.map((a) => toRs(Math.max(0, a.balance_paise))),
          backgroundColor: palette,
        }],
      },
    }));

    container.appendChild(chartGrid);
  }

  await draw();
};
