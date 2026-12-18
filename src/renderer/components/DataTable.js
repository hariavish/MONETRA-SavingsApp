'use strict';

window.MonetraComponents = window.MonetraComponents || {};

window.MonetraComponents.renderDataTable = function renderDataTable(tbody, rows, buildCells) {
  tbody.textContent = '';
  for (const row of rows) {
    const tr = document.createElement('tr');
    const cells = buildCells(row);
    for (const td of cells) tr.appendChild(td);
    tbody.appendChild(tr);
  }
};
