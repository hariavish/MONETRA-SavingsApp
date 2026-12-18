'use strict';

window.MonetraUtils = Object.freeze({
  THEMES: Object.freeze([
    { id: 'sapphire', name: 'Midnight Sapphire', swatch: '#3B82F6' },
    { id: 'obsidian', name: 'Obsidian Emerald', swatch: '#10B981' },
    { id: 'arctic', name: 'Arctic Light', swatch: '#2563EB' },
    { id: 'sand', name: 'Warm Sand', swatch: '#B45309' },
    { id: 'slate', name: 'Slate Mono', swatch: '#64748B' },
    { id: 'crimson', name: 'Crimson Velvet', swatch: '#E11D48' },
    { id: 'forest', name: 'Forest Sage', swatch: '#16A34A' },
    { id: 'dusk', name: 'Solar Dusk', swatch: '#EA580C' },
  ]),

  PRIMARY_NAV: Object.freeze([
    { id: 'home', label: 'Home', icon: '⌂' },
    { id: 'my-savings', label: 'My Savings', icon: '₹' },
    { id: 'transactions', label: 'History', icon: '⇄' },
    { id: 'goals', label: 'Goals', icon: '◎' },
    { id: 'analytics', label: 'Analytics', icon: '◔' },
  ]),

  MORE_NAV: Object.freeze([
    { id: 'income', label: 'Income', icon: '＋' },
    { id: 'expenses', label: 'Expenses', icon: '－' },
    { id: 'transfers', label: 'Transfers', icon: '⇆' },
    { id: 'budgets', label: 'Budgets', icon: '◫' },
    { id: 'dashboard', label: 'Accounts', icon: '▤' },
    { id: 'categories', label: 'Categories', icon: '◧' },
    { id: 'sources', label: 'Sources', icon: '◈' },
    { id: 'tags', label: 'Tags', icon: '⚑' },
    { id: 'calendar', label: 'Calendar', icon: '▦' },
    { id: 'reports', label: 'Reports', icon: '▥' },
    { id: 'backup', label: 'Backup and Restore', icon: '⇪' },
    { id: 'settings', label: 'Settings', icon: '⚙' },
    { id: 'security', label: 'Security', icon: '⛨' },
  ]),

  DENOMINATIONS: Object.freeze([
    { value: 500, kind: 'notes' },
    { value: 200, kind: 'notes' },
    { value: 100, kind: 'notes' },
    { value: 50, kind: 'notes' },
    { value: 20, kind: 'notes' },
    { value: 10, kind: 'notes' },
    { value: 5, kind: 'coins' },
    { value: 2, kind: 'coins' },
    { value: 1, kind: 'coins' },
  ]),

  fmtPaise(paise) {
    return (
      '₹' +
      (Number(paise) / 100).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  },

  fmtDate(ts) {
    return ts
      ? new Date(ts).toLocaleString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Unknown date';
  },
});
