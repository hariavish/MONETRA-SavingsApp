'use strict';

window.MonetraPages = window.MonetraPages || {};

window.MonetraPages.calendar = async function renderCalendar(container) {
  const { fmtPaise, fmtDate } = window.MonetraUtils;

  const now = new Date();
  let monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let selectedDay = now.getDate();

  async function draw() {
    const data = await window.monetra.calendar.getMonth(monthKey);
    const [yr, mo] = monthKey.split('-').map(Number);
    const firstDow = new Date(yr, mo - 1, 1).getDay();
    const daysInMonth = new Date(yr, mo, 0).getDate();
    if (selectedDay > daysInMonth) selectedDay = 1;

    container.textContent = '';

    const panel = document.createElement('section');
    panel.className = 'panel';

    const head = document.createElement('div');
    head.className = 'section-head';
    const title = document.createElement('h2');
    title.textContent = 'Financial Calendar';

    const nav = document.createElement('div');
    nav.className = 'toolbar';
    nav.style.marginBottom = '0';

    const shiftMonth = (delta) => {
      const d = new Date(yr, mo - 1 + delta, 1);
      monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      selectedDay = 1;
      draw();
    };

    const btnPrev = document.createElement('button');
    btnPrev.type = 'button';
    btnPrev.className = 'btn ghost sm';
    btnPrev.textContent = '◀ Prev';
    btnPrev.addEventListener('click', () => shiftMonth(-1));

    const monthInp = document.createElement('input');
    monthInp.type = 'month';
    monthInp.className = 'inp';
    monthInp.value = monthKey;
    monthInp.addEventListener('change', () => {
      if (monthInp.value) {
        monthKey = monthInp.value;
        selectedDay = 1;
        draw();
      }
    });

    const btnNext = document.createElement('button');
    btnNext.type = 'button';
    btnNext.className = 'btn ghost sm';
    btnNext.textContent = 'Next ▶';
    btnNext.addEventListener('click', () => shiftMonth(1));

    nav.append(btnPrev, monthInp, btnNext);
    head.append(title, nav);
    panel.appendChild(head);

    // Day-of-week headers
    const grid = document.createElement('div');
    grid.className = 'cal-grid';
    for (const dName of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) {
      const h = document.createElement('div');
      h.className = 'desc';
      h.style.textAlign = 'center';
      h.style.fontWeight = '700';
      h.textContent = dName;
      grid.appendChild(h);
    }

    for (let i = 0; i < firstDow; i++) {
      const pad = document.createElement('div');
      pad.className = 'cal-cell empty';
      grid.appendChild(pad);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const info = data.days[day];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = `cal-cell${selectedDay === day ? ' selected' : ''}`;
      cell.addEventListener('click', () => {
        selectedDay = day;
        draw();
      });

      const num = document.createElement('strong');
      num.textContent = String(day);
      cell.appendChild(num);

      if (info) {
        if (info.income_paise > 0) {
          const p = document.createElement('div');
          p.className = 'tag-ok';
          p.style.fontSize = '0.72rem';
          p.textContent = `+${fmtPaise(info.income_paise)}`;
          cell.appendChild(p);
        }
        if (info.expense_paise > 0) {
          const p = document.createElement('div');
          p.className = 'tag-err';
          p.style.fontSize = '0.72rem';
          p.textContent = `-${fmtPaise(info.expense_paise)}`;
          cell.appendChild(p);
        }
        if (info.transfer_paise > 0) {
          const p = document.createElement('div');
          p.className = 'tag-warn';
          p.style.fontSize = '0.72rem';
          p.textContent = `⇄ ${fmtPaise(info.transfer_paise)}`;
          cell.appendChild(p);
        }
      }

      grid.appendChild(cell);
    }

    panel.appendChild(grid);
    container.appendChild(panel);

    // Selected Day Details + Undated Transactions
    const split = document.createElement('section');
    split.className = 'two-col';

    const dayPanel = document.createElement('div');
    dayPanel.className = 'panel';
    const dayH = document.createElement('h2');
    dayH.textContent = `Transactions on ${monthKey}-${String(selectedDay).padStart(2, '0')}`;
    dayPanel.appendChild(dayH);

    const dayInfo = data.days[selectedDay];
    if (!dayInfo || !dayInfo.transactions.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No transactions on this date.';
      dayPanel.appendChild(empty);
    } else {
      for (const tx of dayInfo.transactions) {
        const row = document.createElement('div');
        row.className = 'sub-card';
        row.style.marginBottom = '8px';
        const top = document.createElement('div');
        top.className = 'sub-card-head';
        const lbl = document.createElement('strong');
        lbl.textContent = `${tx.type.toUpperCase()} — ${fmtPaise(tx.amount_paise)}`;
        const acc = document.createElement('span');
        acc.className = 'pill';
        acc.textContent = tx.type === 'transfer'
          ? `${tx.account_name} → ${tx.to_account_name}`
          : tx.account_name;
        top.append(lbl, acc);
        const det = document.createElement('div');
        det.className = 'desc';
        det.textContent = [tx.category_name, tx.source_name, tx.note].filter(Boolean).join(' • ') || '—';
        row.append(top, det);
        dayPanel.appendChild(row);
      }
    }

    const undatedPanel = document.createElement('div');
    undatedPanel.className = 'panel';
    const unH = document.createElement('h2');
    unH.textContent = `Undated Transactions (${data.undated.length})`;
    undatedPanel.appendChild(unH);

    if (!data.undated.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No undated transactions.';
      undatedPanel.appendChild(empty);
    } else {
      for (const tx of data.undated.slice(0, 20)) {
        const row = document.createElement('div');
        row.className = 'sub-card';
        row.style.marginBottom = '8px';
        const lbl = document.createElement('strong');
        lbl.textContent = `${tx.type.toUpperCase()} — ${fmtPaise(tx.amount_paise)}`;
        const det = document.createElement('div');
        det.className = 'desc';
        det.textContent = `${tx.account_name || ''} • ${tx.source_name || tx.category_name || 'Unknown date'} • ${fmtDate(tx.occurred_at)}`;
        row.append(lbl, det);
        undatedPanel.appendChild(row);
      }
    }

    split.append(dayPanel, undatedPanel);
    container.appendChild(split);
  }

  await draw();
};
