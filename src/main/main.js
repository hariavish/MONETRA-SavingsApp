'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Menu } = require('electron');
const { DatabaseManager } = require('./db/database');
const { registerIpc } = require('./ipc/registerIpc');

// Explicitly configure Version 2 userData directory BEFORE app.whenReady().
// Never access or modify Version 1's userData directory ("My Savings").
const appDataRoot = app.getPath('appData');
const isSmokeIsolated = process.env.MONETRA_SMOKE_TEST === '1' && Boolean(process.env.MONETRA_TEST_USER_DATA);
const expectedUserData = isSmokeIsolated
  ? path.resolve(process.env.MONETRA_TEST_USER_DATA)
  : path.join(appDataRoot, 'Monetra');
app.setPath('userData', expectedUserData);

const resolvedUserData = app.getPath('userData');
if (path.resolve(resolvedUserData) !== path.resolve(expectedUserData)) {
  throw new Error(`Unexpected userData path: ${resolvedUserData}`);
}

const RENDERER_INDEX_PATH = fs.realpathSync.native(path.resolve(__dirname, '../renderer/index.html'));
const EXPECTED_RENDERER_URL = pathToFileURL(RENDERER_INDEX_PATH).href;

let mainWindow = null;
let dbManager = null;

function createMainWindow() {
  Menu.setApplicationMenu(null);

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#0B1220',
    title: 'Monetra',
    icon: path.join(__dirname, '../../icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.resolve(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
      offscreen: Boolean(process.env.MONETRA_SCREENSHOT_PATH || process.env.MONETRA_THEME_SHOTS_DIR || process.env.MONETRA_REDESIGN_SHOTS_DIR),
    },
  });

  // Block all external navigation and new window / popup creation.
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (targetUrl !== EXPECTED_RENDERER_URL) {
      event.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.loadFile(RENDERER_INDEX_PATH);
  return win;
}

app.whenReady().then(async () => {
  const dbPath = path.join(resolvedUserData, 'monetra.db');
  dbManager = await new DatabaseManager(dbPath).init();

  registerIpc({
    getMainWindow: () => mainWindow,
    expectedRendererUrl: EXPECTED_RENDERER_URL,
    dbManager,
    userDataPath: resolvedUserData,
  });

  mainWindow = createMainWindow();

  // Optional automated smoke-test exit flag for headless verification
  if (process.env.MONETRA_SMOKE_TEST === '1') {
    const externalRequests = [];
    mainWindow.webContents.session.webRequest.onBeforeRequest((details, callback) => {
      if (!details.url.startsWith('file://')) {
        externalRequests.push(details.url);
      }
      callback({ cancel: false });
    });

    mainWindow.webContents.once('did-finish-load', async () => {
      try {
        const probe = await mainWindow.webContents.executeJavaScript(`
          (async () => {
            const status = await window.monetra.system.getStatus();
            const ping = await window.monetra.system.ping('phase2-smoke');
            return {
              hasProcess: typeof process !== 'undefined',
              hasRequire: typeof require !== 'undefined',
              hasIpcRenderer: typeof ipcRenderer !== 'undefined',
              hasMonetra: typeof window.monetra === 'object',
              status,
              ping,
            };
          })()
        `);

        let uiVerify = null;
        if (process.env.MONETRA_VERIFY_UI === '1') {
          uiVerify = await mainWindow.webContents.executeJavaScript(`
            (async () => {
              // 1. Keyboard focus across visible sidebar buttons
              const navBtns = [...document.querySelectorAll('#sidebarNav .nav-btn')];
              let navFocusedCount = 0;
              for (const b of navBtns) {
                b.focus();
                if (document.activeElement === b) navFocusedCount++;
              }

              // Navigate to Settings for modal trigger test
              document.querySelector('.nav-more-toggle')?.click();
              document.querySelector('#sidebarNav button[data-view="settings"]')?.click();
              await new Promise((r) => setTimeout(r, 150));

              // 2. Modal focus trap & focus restoration
              const trigger = document.getElementById('btnCreateBackup');
              trigger.focus();
              const modalPromise = window.MonetraComponents.confirmDialog({
                title: 'Focus Test',
                message: 'Testing focus restoration',
              });
              const modalOpen = document.getElementById('appModal').open;
              document.getElementById('appModalCancel').click();
              const modalResult = await modalPromise;
              const focusRestoredToTrigger = document.activeElement === trigger;

              // Return to Home cleanly
              document.querySelector('#sidebarNav button[data-view="home"]')?.click();
              await new Promise((r) => setTimeout(r, 120));

              // 3. Toast accessibility
              window.MonetraComponents.showToast('Accessibility check');
              const toastEl = document.getElementById('appToast');
              const toastRole = toastEl.getAttribute('role');
              const toastLive = toastEl.getAttribute('aria-live');
              const toastVisible = !toastEl.classList.contains('hidden');
              toastEl.classList.add('hidden');

              // 4. CSP & dev badge absence check
              const cspMeta = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') || '';
              const secStatusRemoved = document.getElementById('secStatus') === null;

              return {
                navCount: navBtns.length,
                navFocusedCount,
                modalOpen,
                modalResult,
                focusRestoredToTrigger,
                toastRole,
                toastLive,
                toastVisible,
                secStatusRemoved,
                hasStrictCsp: cspMeta.includes("connect-src 'none'") && cspMeta.includes("script-src 'self'"),
              };
            })()
          `);
        }

        console.log('MONETRA_SMOKE_RESULT:', JSON.stringify({ ...probe, externalRequests, uiVerify }));

        if (process.env.MONETRA_THEME_SHOTS_DIR) {
          let latestPng = null;
          mainWindow.webContents.on('paint', (_e, _dirty, image) => {
            latestPng = image.toPNG();
          });
          for (const themeId of ['arctic', 'sapphire', 'crimson']) {
            await mainWindow.webContents.executeJavaScript(`
              document.documentElement.dataset.theme = '${themeId}';
              document.querySelectorAll('.theme-card').forEach(b => b.classList.toggle('active', b.dataset.themeId === '${themeId}'));
            `);
            await new Promise((r) => setTimeout(r, 450));
            if (latestPng) {
              fs.writeFileSync(
                path.join(process.env.MONETRA_THEME_SHOTS_DIR, `theme-${themeId}.png`),
                latestPng
              );
            }
          }
          await mainWindow.webContents.executeJavaScript(`document.documentElement.dataset.theme = 'sapphire';`);
        }

        if (process.env.MONETRA_REDESIGN_SHOTS_DIR) {
          fs.mkdirSync(process.env.MONETRA_REDESIGN_SHOTS_DIR, { recursive: true });
          let latestPng = null;
          mainWindow.webContents.on('paint', (_e, _dirty, image) => {
            latestPng = image.toPNG();
          });

          // Seed fictional data if empty so Analytics charts, History, Goals, Budgets, Calendar render richly
          await mainWindow.webContents.executeJavaScript(`
            (async () => {
              const txs = await window.monetra.transactions.list({});
              if (!txs.length) {
                const locs = await window.monetra.storageLocations.list();
                const wallet = locs[0];
                await window.monetra.cashSavings.save({
                  denominations: { 500: 2, 200: 1, 50: 1 },
                  unclassifiedPaise: 0,
                  storageLocationId: wallet?.id,
                  note: 'Initial fictional test deposit',
                });
                let cats = await window.monetra.categories.list();
                let expCat = cats.find((c) => c.type === 'expense');
                if (!expCat) {
                  expCat = await window.monetra.categories.create({ name: 'Groceries', type: 'expense' });
                }
                const cashAcc = (await window.monetra.accounts.list()).find((a) => !a.is_archived);
                if (expCat && cashAcc) {
                  await window.monetra.transactions.create({
                    type: 'expense',
                    amount: '150',
                    accountId: cashAcc.id,
                    categoryId: expCat.id,
                    note: 'Fictional groceries',
                    occurredAt: Date.now(),
                  });
                }
                const createdGoal = await window.monetra.goals.create({
                  name: 'Emergency Reserve',
                  targetAmount: '5000',
                });
                if (createdGoal && cashAcc) {
                  await window.monetra.goals.allocate({
                    goalId: createdGoal.id,
                    accountId: cashAcc.id,
                    amount: '500',
                    note: 'Fictional goal allocation',
                  });
                }
                if (expCat) {
                  await window.monetra.budgets.upsert({
                    monthKey: new Date().toISOString().slice(0, 7),
                    categoryId: expCat.id,
                    limitAmount: '1000',
                  });
                }
              }
              document.querySelector('#sidebarNav button[data-view="home"]')?.click();
            })()
          `);
          await new Promise((r) => setTimeout(r, 450));

          // 1. Verify default theme, Home defaults to Savings, type 250, hidden scrollbars, expanded width
          const homeInit = await mainWindow.webContents.executeJavaScript(`
            (() => {
              const isSavDefault = document.getElementById('btnModeSavings')?.classList.contains('active');
              const inp = document.getElementById('smartAmountInput');
              if (inp) {
                inp.value = '250';
                inp.dispatchEvent(new Event('input', { bubbles: true }));
              }
              const sb = document.getElementById('appSidebar');
              const contentEl = document.getElementById('mainScroll');
              const navEl = document.getElementById('sidebarNav');
              // Test scrolling behavior on .content
              const beforeScroll = contentEl.scrollTop;
              contentEl.scrollTop = 120;
              const afterScroll = contentEl.scrollTop;
              contentEl.scrollTop = beforeScroll;
              return {
                defaultTheme: document.documentElement.dataset.theme,
                secStatusAbsent: document.getElementById('secStatus') === null,
                isSavDefault,
                sidebarExpandedWidth: Math.round(sb.getBoundingClientRect().width),
                sidebarScrollbarWidth: navEl.offsetWidth - navEl.clientWidth,
                contentScrollbarWidth: contentEl.offsetWidth - contentEl.clientWidth,
                canScrollContent: contentEl.scrollHeight <= contentEl.clientHeight || afterScroll > beforeScroll,
                noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
              };
            })()
          `);
          await new Promise((r) => setTimeout(r, 400));
          if (latestPng) fs.writeFileSync(path.join(process.env.MONETRA_REDESIGN_SHOTS_DIR, 'home-expanded.png'), latestPng);

          // 2. Test Sidebar Collapse, capture home-collapsed.png, verify persisted setting
          await mainWindow.webContents.executeJavaScript(`document.getElementById('btnToggleSidebar')?.click();`);
          await new Promise((r) => setTimeout(r, 400));
          const collapseCheck = await mainWindow.webContents.executeJavaScript(`
            (async () => {
              const shell = document.getElementById('appLayout');
              const sb = document.getElementById('appSidebar');
              const settings = await window.monetra.settings.getAll();
              const labelDisplay = getComputedStyle(document.querySelector('#sidebarNav .nav-label')).display;
              return {
                hasCollapsedClass: shell.classList.contains('sidebar--collapsed'),
                collapsedWidth: Math.round(sb.getBoundingClientRect().width),
                labelDisplay,
                persistedCollapsed: settings.sidebarCollapsed === true,
                noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
              };
            })()
          `);
          if (latestPng) fs.writeFileSync(path.join(process.env.MONETRA_REDESIGN_SHOTS_DIR, 'home-collapsed.png'), latestPng);

          // Expand back before page screenshots
          await mainWindow.webContents.executeJavaScript(`document.getElementById('btnToggleSidebar')?.click();`);
          await new Promise((r) => setTimeout(r, 350));

          // 3. Switch to Expense mode, wait for render, verify amount '250' preserved & label updated
          await mainWindow.webContents.executeJavaScript(`
            document.getElementById('btnModeExpense')?.click();
          `);
          await new Promise((r) => setTimeout(r, 400));
          const expToggle = await mainWindow.webContents.executeJavaScript(`
            (() => ({
              label: document.querySelector('label[for="smartAmountInput"]')?.textContent,
              preservedVal: document.getElementById('smartAmountInput')?.value,
              noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
            }))()
          `);
          if (latestPng) fs.writeFileSync(path.join(process.env.MONETRA_REDESIGN_SHOTS_DIR, 'home-expense.png'), latestPng);

          // Expand More menu only if not already open, so all secondary nav buttons are in DOM
          await mainWindow.webContents.executeJavaScript(`
            if (!document.querySelector('.nav-sublist')) {
              document.querySelector('.nav-more-toggle')?.click();
            }
          `);
          await new Promise((r) => setTimeout(r, 200));

          const pageAudits = {};
          const pagesToAudit = [
            ['my-savings', 'my-savings.png'],
            ['transactions', 'history.png'],
            ['goals', 'goals.png'],
            ['analytics', 'analytics.png'],
            ['income', null],
            ['expenses', null],
            ['transfers', null],
            ['budgets', 'budgets.png'],
            ['dashboard', 'accounts.png'],
            ['categories', null],
            ['sources', null],
            ['tags', null],
            ['calendar', 'calendar.png'],
            ['reports', 'reports.png'],
            ['settings', 'settings.png'],
            ['security', 'security.png'],
          ];
          for (const [viewId, fname] of pagesToAudit) {
            const clicked = await mainWindow.webContents.executeJavaScript(`
              (() => {
                const btn = document.querySelector('#sidebarNav button[data-view="${viewId}"]');
                if (!btn) return false;
                btn.click();
                return true;
              })()
            `);
            if (!clicked) throw new Error('Missing sidebar button for view: ${viewId}');
            await new Promise((r) => setTimeout(r, viewId === 'analytics' ? 650 : 450));
            const audit = await mainWindow.webContents.executeJavaScript(`
              (() => {
                const isSettings = '${viewId}' === 'settings' || '${viewId}' === 'security';
                const container = isSettings
                  ? document.getElementById('settingsView')
                  : document.getElementById('pageContainer');
                const sections = [...container.children].filter((el) => getComputedStyle(el).display !== 'none');
                let minGap = null;
                let hasOverlap = false;
                for (let i = 1; i < sections.length; i++) {
                  const prev = sections[i - 1].getBoundingClientRect();
                  const curr = sections[i].getBoundingClientRect();
                  const gap = Math.round(curr.top - prev.bottom);
                  if (gap < -1) hasOverlap = true;
                  if (minGap === null || gap < minGap) minGap = gap;
                }
                const canvasesOk = [...container.querySelectorAll('canvas')].every((c) => {
                  const card = c.closest('.card');
                  if (!card) return true;
                  return c.getBoundingClientRect().right <= card.getBoundingClientRect().right + 2;
                });
                const secVisible = document.getElementById('secStatus') === null;
                const noOverflow = document.documentElement.scrollWidth <= window.innerWidth;
                return { noOverflow, hasOverlap, minGap, canvasesOk, secStatusAbsent: secVisible };
              })()
            `);
            pageAudits[viewId] = audit;
            if (fname && latestPng) {
              fs.writeFileSync(path.join(process.env.MONETRA_REDESIGN_SHOTS_DIR, fname), latestPng);
            }
            // Close any dynamic modal (like TransactionsPage's Manage Categories/Sources/Tags dialog)
            if (viewId === 'categories' || viewId === 'sources' || viewId === 'tags') {
              await mainWindow.webContents.executeJavaScript(`
                (() => {
                  document.querySelectorAll('dialog[open]').forEach((dlg) => {
                    if (typeof dlg.close === 'function') dlg.close();
                    if (dlg.id !== 'appModal') dlg.remove();
                  });
                })()
              `);
              await new Promise((r) => setTimeout(r, 150));
            }
          }

          // 4. Capture Arctic Light theme screenshot on Home
          await mainWindow.webContents.executeJavaScript(`
            document.documentElement.dataset.theme = 'arctic';
            document.querySelector('#sidebarNav button[data-view="home"]')?.click();
          `);
          await new Promise((r) => setTimeout(r, 450));
          if (latestPng) fs.writeFileSync(path.join(process.env.MONETRA_REDESIGN_SHOTS_DIR, 'home-arctic-light.png'), latestPng);
          await mainWindow.webContents.executeJavaScript(`document.documentElement.dataset.theme = 'sapphire';`);

          // 5. Window resize matrix across desktop & small restored sizes
          const resizeResults = {};
          const sizes = [
            [1920, 1080],
            [1600, 900],
            [1440, 900],
            [1366, 768],
            [1280, 720],
            [920, 680],
          ];
          for (const [w, h] of sizes) {
            mainWindow.setSize(w, h);
            await new Promise((r) => setTimeout(r, 250));
            const res = await mainWindow.webContents.executeJavaScript(`
              (() => {
                const sb = document.getElementById('appSidebar').getBoundingClientRect();
                const mc = document.getElementById('mainScroll').getBoundingClientRect();
                return {
                  innerWidth: window.innerWidth,
                  noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
                  sidebarRight: Math.round(sb.right),
                  mainLeft: Math.round(mc.left),
                  noMainOverlap: mc.left >= sb.right - 1,
                };
              })()
            `);
            resizeResults[`${w}x${h}`] = res;
          }

          console.log('HOME_INIT_AUDIT:', JSON.stringify(homeInit));
          console.log('COLLAPSE_AUDIT:', JSON.stringify(collapseCheck));
          console.log('HOME_QUICK_TOGGLE:', JSON.stringify(expToggle));
          console.log('PAGE_LAYOUT_AUDIT:', JSON.stringify(pageAudits));
          console.log('RESIZE_AUDIT:', JSON.stringify(resizeResults));
        }
        app.exit(0);
      } catch (err) {
        console.error('MONETRA_SMOKE_ERROR:', err);
        app.exit(1);
      }
    });
  }
});

app.on('window-all-closed', () => {
  if (dbManager) dbManager.close();
  app.quit();
});
