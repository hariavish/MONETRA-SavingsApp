'use strict';

(async function initMonetraShell() {
  const { THEMES, PRIMARY_NAV, MORE_NAV, fmtPaise, fmtDate } = window.MonetraUtils;
  const { renderSidebar, showToast, openFormModal, showLockScreen } = window.MonetraComponents;

  let activeView = 'home';
  let moreMenuOpen = false;
  let currentSettings = { theme: 'sapphire', userName: '', sidebarCollapsed: false };
  let pendingRestorePath = null;
  let pendingV1Preview = null;
  let idleTimer = null;

  function applyTheme(themeId) {
    document.documentElement.dataset.theme = themeId;
    document.querySelectorAll('.theme-card').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeId === themeId);
    });
  }

  function renderThemeGrid() {
    const grid = document.getElementById('themeGrid');
    grid.textContent = '';
    for (const t of THEMES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `theme-card${t.id === currentSettings.theme ? ' active' : ''}`;
      btn.dataset.themeId = t.id;

      const swatch = document.createElement('span');
      swatch.className = 'theme-swatch';
      swatch.style.background = t.swatch;

      const label = document.createElement('span');
      label.textContent = t.name;

      btn.append(swatch, label);
      btn.addEventListener('click', async () => {
        try {
          currentSettings = await window.monetra.settings.set({ theme: t.id });
          applyTheme(currentSettings.theme);
          showToast(`Theme switched to ${t.name}`);
        } catch (err) {
          showToast(`Theme update failed: ${err.message}`);
        }
      });
      grid.appendChild(btn);
    }
  }

  function toggleMore() {
    moreMenuOpen = !moreMenuOpen;
    renderSidebar(document.getElementById('sidebarNav'), activeView, moreMenuOpen, setView, toggleMore);
  }

  async function setView(viewId) {
    // Handle More -> Categories / Sources / Tags / Backup / Security shortcuts cleanly
    if (viewId === 'categories' || viewId === 'sources' || viewId === 'tags') {
      await setView('transactions');
      if (window.MonetraPages.openMetadataManager) {
        await window.MonetraPages.openMetadataManager(() => setView('transactions'), viewId);
      }
      return;
    }

    const scrollTargetId =
      viewId === 'backup' ? 'backupSection' : viewId === 'security' ? 'securitySection' : null;
    const effectiveView = scrollTargetId ? 'settings' : viewId;

    activeView = viewId;
    if (MORE_NAV.some((m) => m.id === viewId)) {
      moreMenuOpen = true;
    }

    const allNav = [...PRIMARY_NAV, ...MORE_NAV];
    const navMeta = allNav.find((v) => v.id === viewId) || PRIMARY_NAV[0];
    document.getElementById('viewTitle').textContent = navMeta.label;
    renderSidebar(
      document.getElementById('sidebarNav'),
      activeView,
      moreMenuOpen,
      setView,
      toggleMore
    );

    const isSettings = effectiveView === 'settings';
    const pageFn = window.MonetraPages?.[effectiveView];
    const pageContainer = document.getElementById('pageContainer');

    document.getElementById('settingsView').classList.toggle('hidden', !isSettings);
    document.getElementById('placeholderView').classList.toggle('hidden', isSettings || Boolean(pageFn));
    pageContainer.classList.toggle('hidden', isSettings || !pageFn);

    if (isSettings) {
      await refreshStatus();
      if (scrollTargetId) {
        document.getElementById(scrollTargetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } else if (pageFn) {
      pageContainer.textContent = '';
      await pageFn(pageContainer, { onNavigate: setView });
    } else {
      document.getElementById('placeholderTitle').textContent = navMeta.label;
      document.getElementById('placeholderDesc').textContent =
        `${navMeta.label} workspace is ready.`;
    }
  }

  function applySidebarCollapsed(collapsed) {
    const layout = document.getElementById('appLayout');
    const toggleBtn = document.getElementById('btnToggleSidebar');
    layout.classList.toggle('sidebar--collapsed', Boolean(collapsed));
    if (toggleBtn) {
      toggleBtn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
      toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  }

  document.getElementById('btnToggleSidebar').addEventListener('click', async () => {
    const layout = document.getElementById('appLayout');
    const collapsed = !layout.classList.contains('sidebar--collapsed');
    applySidebarCollapsed(collapsed);
    try {
      currentSettings = await window.monetra.settings.set({ sidebarCollapsed: collapsed });
    } catch {}
  });

  async function refreshStatus() {
    const [status, summary, auth] = await Promise.all([
      window.monetra.system.getStatus(),
      window.monetra.balances.getSummary(),
      window.monetra.auth.getStatus(),
    ]);

    document.getElementById('dbStatus').textContent = `SQLite (${status.integrity})`;
    document.getElementById('appVersionStatus').textContent = `${status.app} ${status.version}`;
    document.getElementById('userDataStatus').textContent = status.userDataPath;
    document.getElementById('summaryStatus').textContent = `${summary.account_count} accounts / ${fmtPaise(summary.total_balance_paise)}`;

    document.getElementById('inpUserName').value = currentSettings.userName || '';
    renderPinControls(auth);
  }

  function resetIdleTimer(autoLockMinutes) {
    clearTimeout(idleTimer);
    if (autoLockMinutes > 0) {
      idleTimer = setTimeout(async () => {
        try {
          await window.monetra.auth.lock();
          showLockScreen(onUnlocked);
        } catch {}
      }, autoLockMinutes * 60 * 1000);
    }
  }

  function renderPinControls(auth) {
    const lockBtn = document.getElementById('btnLockNow');
    lockBtn.classList.toggle('hidden', !auth.hasPin);

    const statusEl = document.getElementById('pinStatusText');
    const row = document.getElementById('pinControls');
    row.textContent = '';

    if (!auth.hasPin) {
      statusEl.textContent = 'PIN Lock is currently disabled.';
      const bSet = document.createElement('button');
      bSet.type = 'button';
      bSet.className = 'btn primary sm';
      bSet.textContent = 'Enable PIN Lock';
      bSet.addEventListener('click', async () => {
        const res = await openFormModal({
          title: 'Set PIN Lock',
          fields: [
            { name: 'newPin', label: 'New PIN (4-12 digits)', type: 'password', required: true, maxLength: 12 },
            {
              name: 'autoLockMinutes',
              label: 'Auto-Lock After Inactivity',
              type: 'select',
              value: '0',
              options: [
                { value: '0', label: 'Disabled' },
                { value: '5', label: '5 minutes' },
                { value: '15', label: '15 minutes' },
                { value: '30', label: '30 minutes' },
              ],
            },
          ],
          onSubmit: (v) => window.monetra.auth.setPin({
            newPin: v.newPin,
            autoLockMinutes: Number(v.autoLockMinutes),
          }),
        });
        if (res) {
          showToast('PIN Lock enabled');
          await refreshStatus();
          resetIdleTimer(res.autoLockMinutes);
        }
      });
      row.appendChild(bSet);
    } else {
      statusEl.textContent = `PIN Lock is enabled (Auto-lock: ${auth.autoLockMinutes > 0 ? auth.autoLockMinutes + ' min' : 'Off'}).`;

      const bChg = document.createElement('button');
      bChg.type = 'button';
      bChg.className = 'btn ghost sm';
      bChg.textContent = 'Change PIN';
      bChg.addEventListener('click', async () => {
        const res = await openFormModal({
          title: 'Change PIN',
          fields: [
            { name: 'currentPin', label: 'Current PIN', type: 'password', required: true, maxLength: 12 },
            { name: 'newPin', label: 'New PIN (4-12 digits)', type: 'password', required: true, maxLength: 12 },
          ],
          onSubmit: (v) => window.monetra.auth.setPin(v),
        });
        if (res) {
          showToast('PIN updated');
          await refreshStatus();
        }
      });

      const bRem = document.createElement('button');
      bRem.type = 'button';
      bRem.className = 'btn danger sm';
      bRem.textContent = 'Remove PIN';
      bRem.addEventListener('click', async () => {
        const res = await openFormModal({
          title: 'Remove PIN Lock',
          submitLabel: 'Remove PIN',
          fields: [{ name: 'pin', label: 'Enter Current PIN', type: 'password', required: true, maxLength: 12 }],
          onSubmit: (v) => window.monetra.auth.removePin(v.pin),
        });
        if (res) {
          showToast('PIN Lock removed');
          clearTimeout(idleTimer);
          await refreshStatus();
        }
      });

      row.append(bChg, bRem);
    }
  }

  document.getElementById('btnSaveProfile').addEventListener('click', async () => {
    const val = document.getElementById('inpUserName').value.trim();
    currentSettings = await window.monetra.settings.set({ userName: val });
    showToast('Display name saved');
  });

  document.getElementById('btnLockNow').addEventListener('click', async () => {
    await window.monetra.auth.lock();
    showLockScreen(onUnlocked);
  });

  function showNotice(elId, message, type) {
    const el = document.getElementById(elId);
    el.textContent = message;
    el.className = `notice ${type}`;
  }

  document.getElementById('btnCreateBackup').addEventListener('click', async () => {
    try {
      const res = await window.monetra.backup.create();
      if (res.cancelled) return;
      showNotice(
        'backupNotice',
        `Backup saved and verified: ${res.path} (Schema v${res.metadata.schemaVersion}, SHA-256: ${res.metadata.sha256.slice(0, 12)}...)`,
        'ok'
      );
    } catch (err) {
      showNotice('backupNotice', `Backup failed: ${err.message}`, 'err');
    }
  });

  document.getElementById('btnSelectRestore').addEventListener('click', async () => {
    try {
      const res = await window.monetra.backup.selectAndValidate();
      if (res.cancelled) return;
      pendingRestorePath = res.filePath;
      const metaEl = document.getElementById('restoreMeta');
      metaEl.textContent = '';
      for (const line of [
        `File: ${res.filePath}`,
        `App Version: ${res.metadata.appVersion} | Schema Version: v${res.metadata.schemaVersion}`,
        `Created: ${fmtDate(res.metadata.createdAt)} | Integrity: ${res.metadata.integrity}`,
        `SHA-256: ${res.metadata.sha256.slice(0, 20)}...`,
      ]) {
        const div = document.createElement('div');
        div.textContent = line;
        metaEl.appendChild(div);
      }
      document.getElementById('restorePreview').classList.remove('hidden');
    } catch (err) {
      showNotice('backupNotice', `Invalid backup: ${err.message}`, 'err');
    }
  });

  document.getElementById('btnCancelRestore').addEventListener('click', () => {
    pendingRestorePath = null;
    document.getElementById('restorePreview').classList.add('hidden');
  });

  document.getElementById('btnConfirmRestore').addEventListener('click', async () => {
    if (!pendingRestorePath) return;
    try {
      const res = await window.monetra.backup.restore(pendingRestorePath);
      pendingRestorePath = null;
      document.getElementById('restorePreview').classList.add('hidden');
      showNotice(
        'backupNotice',
        `Restore succeeded (Integrity: ${res.integrity}). Recovery backup saved at: ${res.recoveryBackupPath}`,
        'ok'
      );
      await refreshStatus();
    } catch (err) {
      showNotice('backupNotice', `Restore failed (previous database preserved): ${err.message}`, 'err');
    }
  });

  function renderV1Preview(preview) {
    pendingV1Preview = preview;
    const goalTxt = preview.goalPaise > 0 ? ` | Legacy Goal: ${fmtPaise(preview.goalPaise)}` : '';
    document.getElementById('v1SummaryText').textContent =
      `Found ${preview.totalCount} entries (${preview.validCount} valid, ${preview.duplicateCount} potential duplicates, ${preview.invalidCount} invalid). Total valid: ${fmtPaise(preview.totalValidPaise)}${goalTxt}`;

    const tbody = document.getElementById('v1PreviewBody');
    tbody.textContent = '';

    for (const entry of preview.entries) {
      const tr = document.createElement('tr');
      const tdChk = document.createElement('td');
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.dataset.idx = String(entry.index);
      chk.checked = !entry.isDuplicate;
      tdChk.appendChild(chk);

      const tdAmt = document.createElement('td');
      tdAmt.textContent = fmtPaise(entry.amountPaise);
      const tdSrc = document.createElement('td');
      tdSrc.textContent = entry.source;
      const tdDt = document.createElement('td');
      tdDt.textContent = fmtDate(entry.ts);

      const tdStatus = document.createElement('td');
      tdStatus.className = entry.isDuplicate ? 'tag-warn' : 'tag-ok';
      tdStatus.textContent = entry.isDuplicate ? entry.duplicateReason : 'Ready to import';

      tr.append(tdChk, tdAmt, tdSrc, tdDt, tdStatus);
      tbody.appendChild(tr);
    }

    for (const inv of preview.invalidEntries) {
      const tr = document.createElement('tr');
      const tdChk = document.createElement('td');
      tdChk.textContent = '—';
      const tdAmt = document.createElement('td');
      tdAmt.textContent = String(inv.raw?.amount ?? 'Invalid');
      const tdSrc = document.createElement('td');
      tdSrc.textContent = String(inv.raw?.source ?? '—');
      const tdDt = document.createElement('td');
      tdDt.textContent = '—';
      const tdStatus = document.createElement('td');
      tdStatus.className = 'tag-err';
      tdStatus.textContent = `Rejected: ${inv.reason}`;
      tr.append(tdChk, tdAmt, tdSrc, tdDt, tdStatus);
      tbody.appendChild(tr);
    }

    document.getElementById('v1PreviewPanel').classList.remove('hidden');
  }

  document.getElementById('btnSelectV1').addEventListener('click', async () => {
    try {
      const res = await window.monetra.migrationV1.selectAndPreview();
      if (res.cancelled) return;
      renderV1Preview(res.preview);
    } catch (err) {
      showNotice('migrationNotice', `Could not read V1 backup: ${err.message}`, 'err');
    }
  });

  document.getElementById('btnCancelV1').addEventListener('click', () => {
    pendingV1Preview = null;
    document.getElementById('v1PreviewPanel').classList.add('hidden');
  });

  document.getElementById('btnConfirmV1').addEventListener('click', async () => {
    if (!pendingV1Preview) return;
    const checked = [...document.querySelectorAll('#v1PreviewBody input[type="checkbox"]:checked')]
      .map((el) => Number(el.dataset.idx));
    try {
      const res = await window.monetra.migrationV1.execute({
        filePath: pendingV1Preview.filePath,
        selectedIndices: checked,
        importGoal: true,
      });
      pendingV1Preview = null;
      document.getElementById('v1PreviewPanel').classList.add('hidden');
      showNotice(
        'migrationNotice',
        `Imported ${res.importedCount} transactions (${fmtPaise(res.importedTotalPaise)}) into "${res.accountName}". Pre-migration backup: ${res.backupPath}`,
        'ok'
      );
      await refreshStatus();
    } catch (err) {
      showNotice('migrationNotice', `Migration failed (rolled back): ${err.message}`, 'err');
    }
  });

  window.__monetraTestPreview = renderV1Preview;

  async function onUnlocked() {
    const auth = await window.monetra.auth.getStatus();
    resetIdleTimer(auth.autoLockMinutes);
    await setView(activeView);
    await refreshStatus();
  }

  for (const evt of ['mousedown', 'keydown']) {
    window.addEventListener(evt, async () => {
      try {
        const auth = await window.monetra.auth.getStatus();
        if (auth.hasPin && !auth.isLocked && auth.autoLockMinutes > 0) {
          resetIdleTimer(auth.autoLockMinutes);
        }
      } catch {}
    }, { passive: true });
  }

  try {
    currentSettings = await window.monetra.settings.getAll();
    applyTheme(currentSettings.theme);
    applySidebarCollapsed(Boolean(currentSettings.sidebarCollapsed));
    renderThemeGrid();

    const auth = await window.monetra.auth.getStatus();
    if (auth.isLocked) {
      showLockScreen(onUnlocked);
    } else {
      await setView('home');
      await refreshStatus();
      resetIdleTimer(auth.autoLockMinutes);
    }
  } catch (err) {
    document.getElementById('dbStatus').textContent = `Error: ${err.message}`;
  }
})();
