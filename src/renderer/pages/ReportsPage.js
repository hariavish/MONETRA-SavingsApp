'use strict';

window.MonetraPages = window.MonetraPages || {};

window.MonetraPages.reports = async function renderReports(container) {
  const { fmtPaise } = window.MonetraUtils;
  const { showToast } = window.MonetraComponents;

  const now = new Date();
  const state = {
    mode: 'monthly',
    monthKey: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
    year: now.getFullYear(),
    fromDate: '',
    toDate: '',
  };

  function getParams() {
    if (state.mode === 'monthly') return { mode: 'monthly', monthKey: state.monthKey };
    if (state.mode === 'yearly') return { mode: 'yearly', year: Number(state.year) };
    return {
      mode: 'custom',
      fromTs: state.fromDate ? new Date(`${state.fromDate}T00:00:00`).getTime() : null,
      toTs: state.toDate ? new Date(`${state.toDate}T23:59:59.999`).getTime() : null,
    };
  }

  async function draw() {
    const reportParams = getParams();
    const report = await window.monetra.reports.generate(reportParams);

    container.textContent = '';

    const ctrlPanel = document.createElement('section');
    ctrlPanel.className = 'panel';
    const head = document.createElement('div');
    head.className = 'section-head';
    const h2 = document.createElement('h2');
    h2.textContent = report.heading;

    const bar = document.createElement('div');
    bar.className = 'toolbar';
    bar.style.marginBottom = '0';

    const modeSel = document.createElement('select');
    modeSel.className = 'sel';
    for (const [v, l] of [['monthly', 'Monthly'], ['yearly', 'Yearly'], ['custom', 'Custom Range']]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = l;
      if (state.mode === v) o.selected = true;
      modeSel.appendChild(o);
    }
    modeSel.addEventListener('change', () => { state.mode = modeSel.value; draw(); });
    bar.appendChild(modeSel);

    if (state.mode === 'monthly') {
      const mInp = document.createElement('input');
      mInp.type = 'month';
      mInp.className = 'inp';
      mInp.value = state.monthKey;
      mInp.addEventListener('change', () => { if (mInp.value) { state.monthKey = mInp.value; draw(); } });
      bar.appendChild(mInp);
    } else if (state.mode === 'yearly') {
      const yInp = document.createElement('input');
      yInp.type = 'number';
      yInp.className = 'inp';
      yInp.min = '1970';
      yInp.max = '2100';
      yInp.value = String(state.year);
      yInp.addEventListener('change', () => { state.year = Number(yInp.value) || now.getFullYear(); draw(); });
      bar.appendChild(yInp);
    } else {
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

    for (const fmt of ['csv', 'json', 'pdf', 'txt']) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ghost sm';
      b.textContent = `Export ${fmt.toUpperCase()}`;
      b.addEventListener('click', async () => {
        try {
          const res = await window.monetra.reports.exportFile({ reportParams, format: fmt });
          if (res.cancelled) return;
          showToast(`Exported ${fmt.toUpperCase()} report to ${res.path}`);
        } catch (err) {
          showToast(`Export failed: ${err.message}`);
        }
      });
      bar.appendChild(b);
    }

    head.append(h2, bar);
    ctrlPanel.appendChild(head);

    // Summary KPIs
    const kpis = document.createElement('div');
    kpis.className = 'status-grid';
    for (const [lbl, val] of [
      ['Total Income', fmtPaise(report.income_paise)],
      ['Total Expenses', fmtPaise(report.expense_paise)],
      ['Net Cash Flow', fmtPaise(report.net_cashflow_paise)],
      ['Transfer Volume', fmtPaise(report.transfer_volume_paise)],
    ]) {
      const item = document.createElement('div');
      item.className = 'status-item';
      const sm = document.createElement('small');
      sm.textContent = lbl;
      const st = document.createElement('strong');
      st.textContent = val;
      item.append(sm, st);
      kpis.appendChild(item);
    }
    ctrlPanel.appendChild(kpis);
    container.appendChild(ctrlPanel);

    // Category & Source Breakdowns
    const split = document.createElement('section');
    split.className = 'two-col';

    const mkBreakPanel = (title, rows, emptyMsg) => {
      const p = document.createElement('div');
      p.className = 'panel';
      const t = document.createElement('h2');
      t.textContent = title;
      p.appendChild(t);
      if (!rows.length) {
        const e = document.createElement('div');
        e.className = 'empty-state';
        e.textContent = emptyMsg;
        p.appendChild(e);
      } else {
        const w = document.createElement('div');
        w.className = 'table-wrap';
        const tbl = document.createElement('table');
        const tbody = document.createElement('tbody');
        for (const r of rows) {
          const tr = document.createElement('tr');
          const td1 = document.createElement('td');
          td1.textContent = r.name;
          const td2 = document.createElement('td');
          td2.textContent = fmtPaise(r.total_paise);
          tr.append(td1, td2);
          tbody.appendChild(tr);
        }
        tbl.appendChild(tbody);
        w.appendChild(tbl);
        p.appendChild(w);
      }
      return p;
    };

    split.append(
      mkBreakPanel('Expense Category Breakdown', report.categoryBreakdown, 'No expense data in period.'),
      mkBreakPanel('Income Source Breakdown', report.sourceBreakdown, 'No income data in period.')
    );
    container.appendChild(split);
  }

  await draw();
};
