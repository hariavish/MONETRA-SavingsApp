'use strict';

const fs = require('fs');
const path = require('path');
const { getMonthBounds } = require('./budgetService');

function fmtInr(paise) {
  return (
    'Rs. ' +
    (Number(paise) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/**
 * Protects CSV cells against spreadsheet formula injection (=, +, -, @, tab, CR).
 */
function sanitizeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

class ReportsService {
  constructor(dbManager, balanceService, goalAllocationService, budgetService) {
    this.db = dbManager;
    this.balanceService = balanceService;
    this.goalAllocationService = goalAllocationService;
    this.budgetService = budgetService;
  }

  getCalendarMonth(monthKey) {
    const { startMs, endMs } = getMonthBounds(monthKey);
    const rows = this.db.query(
      `SELECT t.*, c.name AS category_name, s.name AS source_name, a.name AS account_name, a2.name AS to_account_name
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN sources s ON s.id = t.source_id
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts a2 ON a2.id = t.to_account_id
       WHERE t.is_reversed = 0 AND t.occurred_at >= ? AND t.occurred_at < ?
       ORDER BY t.occurred_at ASC`,
      [startMs, endMs]
    );

    const days = {};
    for (const r of rows) {
      const day = new Date(r.occurred_at).getDate();
      if (!days[day]) {
        days[day] = {
          day,
          income_paise: 0,
          expense_paise: 0,
          transfer_paise: 0,
          transactions: [],
        };
      }
      if (r.type === 'income') days[day].income_paise += r.amount_paise;
      else if (r.type === 'expense') days[day].expense_paise += r.amount_paise;
      else if (r.type === 'transfer') days[day].transfer_paise += r.amount_paise;
      days[day].transactions.push(r);
    }

    const undated = this.db.query(
      `SELECT t.*, c.name AS category_name, s.name AS source_name, a.name AS account_name
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN sources s ON s.id = t.source_id
       LEFT JOIN accounts a ON a.id = t.account_id
       WHERE t.is_reversed = 0 AND t.occurred_at IS NULL
       ORDER BY t.created_at DESC`
    );

    return { monthKey, days, undated };
  }

  generateReport({ mode = 'monthly', monthKey = null, year = null, fromTs = null, toTs = null } = {}) {
    let startMs = null;
    let endMs = null;
    let heading = 'All Dated Transactions';
    let effectiveMonthKey = monthKey;

    if (mode === 'monthly') {
      const now = new Date();
      effectiveMonthKey = monthKey || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const b = getMonthBounds(effectiveMonthKey);
      startMs = b.startMs;
      endMs = b.endMs;
      heading = `Monthly Financial Report (${effectiveMonthKey})`;
    } else if (mode === 'yearly') {
      const y = Number(year || new Date().getFullYear());
      startMs = new Date(y, 0, 1, 0, 0, 0, 0).getTime();
      endMs = new Date(y + 1, 0, 1, 0, 0, 0, 0).getTime();
      heading = `Yearly Financial Report (${y})`;
    } else if (mode === 'custom') {
      startMs = fromTs;
      endMs = toTs !== null ? toTs + 1 : null;
      const fStr = fromTs ? new Date(fromTs).toISOString().slice(0, 10) : 'Beginning';
      const tStr = toTs ? new Date(toTs).toISOString().slice(0, 10) : 'Present';
      heading = `Custom Report (${fStr} to ${tStr})`;
    }

    const clauses = ['t.is_reversed = 0', 't.occurred_at IS NOT NULL'];
    const params = [];
    if (startMs !== null) {
      clauses.push('t.occurred_at >= ?');
      params.push(startMs);
    }
    if (endMs !== null) {
      clauses.push('t.occurred_at < ?');
      params.push(endMs);
    }
    const where = `WHERE ${clauses.join(' AND ')}`;

    const totals = this.db.query(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income'   THEN t.amount_paise ELSE 0 END), 0) AS income_paise,
         COALESCE(SUM(CASE WHEN t.type = 'expense'  THEN t.amount_paise ELSE 0 END), 0) AS expense_paise,
         COALESCE(SUM(CASE WHEN t.type = 'transfer' THEN t.amount_paise ELSE 0 END), 0) AS transfer_volume_paise,
         COUNT(*) AS tx_count
       FROM transactions t ${where}`,
      params
    )[0] || { income_paise: 0, expense_paise: 0, transfer_volume_paise: 0, tx_count: 0 };

    const categoryBreakdown = this.db.query(
      `SELECT COALESCE(c.name, 'Uncategorized') AS name, SUM(t.amount_paise) AS total_paise
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       ${where} AND t.type = 'expense'
       GROUP BY c.name
       ORDER BY total_paise DESC`,
      params
    );

    const sourceBreakdown = this.db.query(
      `SELECT COALESCE(s.name, 'Unspecified') AS name, SUM(t.amount_paise) AS total_paise
       FROM transactions t
       LEFT JOIN sources s ON s.id = t.source_id
       ${where} AND t.type = 'income'
       GROUP BY s.name
       ORDER BY total_paise DESC`,
      params
    );

    const transactions = this.db.query(
      `SELECT t.id, t.type, t.amount_paise, t.occurred_at, t.note,
              a.name AS account_name, a2.name AS to_account_name,
              c.name AS category_name, s.name AS source_name
       FROM transactions t
       LEFT JOIN accounts a ON a.id = t.account_id
       LEFT JOIN accounts a2 ON a2.id = t.to_account_id
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN sources s ON s.id = t.source_id
       ${where}
       ORDER BY t.occurred_at DESC`,
      params
    );

    const accounts = this.balanceService.getAccountBalances({ includeArchived: true });
    const goals = this.goalAllocationService.listGoalsWithProgress({ includeArchived: false });
    const budgets = effectiveMonthKey
      ? this.budgetService.listBudgetsWithSpending(effectiveMonthKey, { includeArchived: false })
      : [];

    return {
      heading,
      mode,
      generatedAt: Date.now(),
      income_paise: totals.income_paise,
      expense_paise: totals.expense_paise,
      net_cashflow_paise: totals.income_paise - totals.expense_paise,
      transfer_volume_paise: totals.transfer_volume_paise,
      tx_count: totals.tx_count,
      categoryBreakdown,
      sourceBreakdown,
      accounts,
      goals,
      budgets,
      transactions,
    };
  }

  formatCsv(report) {
    const lines = [];
    lines.push(['Monetra Report', sanitizeCsvCell(report.heading)].join(','));
    lines.push(['Total Income', sanitizeCsvCell(fmtInr(report.income_paise))].join(','));
    lines.push(['Total Expenses', sanitizeCsvCell(fmtInr(report.expense_paise))].join(','));
    lines.push(['Net Cash Flow', sanitizeCsvCell(fmtInr(report.net_cashflow_paise))].join(','));
    lines.push(['Transfer Volume', sanitizeCsvCell(fmtInr(report.transfer_volume_paise))].join(','));
    lines.push('');
    lines.push(['ID', 'Type', 'Amount (INR)', 'Account', 'To Account', 'Category', 'Source', 'Date', 'Note'].join(','));
    for (const t of report.transactions) {
      lines.push([
        sanitizeCsvCell(t.id),
        sanitizeCsvCell(t.type),
        sanitizeCsvCell((t.amount_paise / 100).toFixed(2)),
        sanitizeCsvCell(t.account_name || ''),
        sanitizeCsvCell(t.to_account_name || ''),
        sanitizeCsvCell(t.category_name || ''),
        sanitizeCsvCell(t.source_name || ''),
        sanitizeCsvCell(t.occurred_at ? new Date(t.occurred_at).toISOString() : 'Unknown'),
        sanitizeCsvCell(t.note || ''),
      ].join(','));
    }
    return lines.join('\r\n');
  }

  formatTxt(report) {
    const out = [
      '============================================================',
      report.heading,
      `Generated: ${new Date(report.generatedAt).toLocaleString('en-IN')}`,
      '============================================================',
      `Total Income:    ${fmtInr(report.income_paise)}`,
      `Total Expenses:  ${fmtInr(report.expense_paise)}`,
      `Net Cash Flow:   ${fmtInr(report.net_cashflow_paise)}`,
      `Transfer Volume: ${fmtInr(report.transfer_volume_paise)}`,
      '',
      '--- Expense Categories ---',
      ...report.categoryBreakdown.map((c) => `  ${c.name}: ${fmtInr(c.total_paise)}`),
      '',
      '--- Income Sources ---',
      ...report.sourceBreakdown.map((s) => `  ${s.name}: ${fmtInr(s.total_paise)}`),
      '',
      '--- Accounts ---',
      ...report.accounts.map((a) => `  ${a.name}${a.is_archived ? ' (Archived)' : ''}: ${fmtInr(a.balance_paise)}`),
      '',
      `--- Transactions (${report.transactions.length}) ---`,
      ...report.transactions.map((t) =>
        `  [${t.type.toUpperCase()}] ${fmtInr(t.amount_paise)} | ${t.account_name || ''}${t.to_account_name ? ' -> ' + t.to_account_name : ''} | ${t.category_name || t.source_name || ''} | ${t.note || ''}`
      ),
    ];
    return out.join('\r\n');
  }

  async exportReport({ reportParams, format, targetPath }) {
    const finalPath = path.resolve(targetPath);
    if (fs.existsSync(finalPath)) {
      throw new Error(`Export file already exists and will not be overwritten: ${finalPath}`);
    }

    const report = this.generateReport(reportParams);
    let content;
    if (format === 'csv') {
      content = Buffer.from(this.formatCsv(report), 'utf8');
    } else if (format === 'json') {
      content = Buffer.from(JSON.stringify(report, null, 2), 'utf8');
    } else if (format === 'txt') {
      content = Buffer.from(this.formatTxt(report), 'utf8');
    } else if (format === 'pdf') {
      const { BrowserWindow } = require('electron');
      const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
      try {
        const html = `<!doctype html><html><head><meta charset="utf-8"><style>
          body{font-family:"Segoe UI",sans-serif;padding:28px;color:#0f172a}
          h1{font-size:20px;margin-bottom:4px} .sub{color:#475569;font-size:12px;margin-bottom:16px}
          table{width:100%;border-collapse:collapse;margin-top:14px;font-size:11px}
          th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left} th{background:#f1f5f9}
        </style></head><body>
          <h1>${escapeHtml(report.heading)}</h1>
          <div class="sub">Generated ${escapeHtml(new Date(report.generatedAt).toLocaleString('en-IN'))}</div>
          <p><strong>Income:</strong> ${escapeHtml(fmtInr(report.income_paise))} |
             <strong>Expenses:</strong> ${escapeHtml(fmtInr(report.expense_paise))} |
             <strong>Net Cash Flow:</strong> ${escapeHtml(fmtInr(report.net_cashflow_paise))}</p>
          <table><thead><tr><th>Type</th><th>Amount</th><th>Account</th><th>Category/Source</th><th>Note</th></tr></thead><tbody>
          ${report.transactions.map((t) => `<tr>
            <td>${escapeHtml(t.type)}</td>
            <td>${escapeHtml(fmtInr(t.amount_paise))}</td>
            <td>${escapeHtml((t.account_name || '') + (t.to_account_name ? ' -> ' + t.to_account_name : ''))}</td>
            <td>${escapeHtml(t.category_name || t.source_name || '—')}</td>
            <td>${escapeHtml(t.note || '—')}</td>
          </tr>`).join('')}
          </tbody></table></body></html>`;
        await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
        content = await win.webContents.printToPDF({});
      } finally {
        if (!win.isDestroyed()) win.close();
      }
    } else {
      throw new Error(`Unsupported export format: ${format}`);
    }

    const tmpPath = `${finalPath}.tmp`;
    fs.mkdirSync(path.dirname(finalPath), { recursive: true });
    try {
      fs.writeFileSync(tmpPath, content);
      fs.renameSync(tmpPath, finalPath);
      return { ok: true, path: finalPath, format, txCount: report.transactions.length };
    } catch (err) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
      throw err;
    }
  }
}

module.exports = { ReportsService, sanitizeCsvCell };
