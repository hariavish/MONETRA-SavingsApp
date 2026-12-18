<div align="center">
  <img src="src/renderer/assets/monetra-logo.png" alt="Monetra Logo" width="96" />
  <h1>Monetra — Personal Savings &amp; Finance Desktop App</h1>
  <p>
    <strong>Offline-first Windows desktop personal finance manager in Indian Rupees (&#8377;)</strong><br />
    Categorized by standard Git versions: browse <a href="https://github.com/hariavish/MONETRA-SavingsApp/tree/v1.0.0"><code>v1.0.0</code></a> (branch <a href="https://github.com/hariavish/MONETRA-SavingsApp/tree/v1.0"><code>v1.0</code></a>) for the original <em>My Savings</em> tracker, and <a href="https://github.com/hariavish/MONETRA-SavingsApp/tree/v2.0.0"><code>v2.0.0</code></a> (<code>main</code>) for Monetra 2.0.
  </p>
</div>

---

## Versions & Releases

| Version | Branch / Tag | Name | Core Stack | Installer Asset |
|---|---|---|---|---|
| **v2.0.0** (Latest) | [`main`](https://github.com/hariavish/MONETRA-SavingsApp/tree/main) / [`v2.0.0`](https://github.com/hariavish/MONETRA-SavingsApp/tree/v2.0.0) | **Monetra 2.0** | Electron `45.8.1`, `sql.js` `1.17.0` (SQLite), Zod `4.6.7`, Chart.js `4.6.3` | `Monetra Setup 2.0.0.exe` (GitHub Release [`v2.0.0`](https://github.com/hariavish/MONETRA-SavingsApp/releases/tag/v2.0.0)) |
| **v1.0.0** (Legacy) | [`v1.0`](https://github.com/hariavish/MONETRA-SavingsApp/tree/v1.0) / [`v1.0.0`](https://github.com/hariavish/MONETRA-SavingsApp/tree/v1.0.0) | **My Savings** | Electron `^33.0.0`, single-file HTML/CSS/JS + `localStorage`, PWA assets | `My Savings Setup 1.0.0.exe` (GitHub Release [`v1.0.0`](https://github.com/hariavish/MONETRA-SavingsApp/releases/tag/v1.0.0)) |

> To inspect or run **Version 1.0** locally:
> ```powershell
> git checkout v1.0.0
> npm install
> npm start
> ```

---

## Repository Structure (`main` / `v2.0.0`)

```text
.
├── package.json                 # Electron 45.8.1, sql.js, Zod, Chart.js & electron-builder NSIS config
├── package-lock.json
├── icon.ico / icon.png          # 7-resolution Windows icon (16px to 256px) & PNG app assets
├── docs/
│   └── screenshots/             # Curated UI showcase screenshots
└── src/
    ├── main/
    │   ├── main.js              # BrowserWindow security, explicit %APPDATA%/Monetra userData
    │   ├── db/
    │   │   ├── database.js      # Serialized atomic writes (.tmp -> verify -> replace) & recovery
    │   │   ├── schema.js        # Versioned SQLite schema & recoverable migrations
    │   │   └── repositories/    # accounts, budgets, categories, goals, sources, storageLocations, tags, transactions
    │   ├── ipc/
    │   │   ├── channels.js
    │   │   └── registerIpc.js   # Main-frame URL check + strict Zod payload validation
    │   └── services/            # analytics, auth (scrypt PIN), backup, balance, budget, cashSavings, goals, migrationV1, money, reports, settings
    ├── preload/
    │   └── preload.js           # Restricted contextBridge API (window.monetra)
    └── renderer/
        ├── index.html           # Strict CSP & collapsible desktop shell
        ├── main.js              # Routing, sidebar state, lock & theme controller
        ├── assets/              # monetra-logo.png
        ├── components/          # Sidebar, Modal, FormModal, DataTable, Toast, LockScreen, TransactionFormModal
        ├── pages/               # Home, MySavings, Dashboard, Transactions, Goals, Budgets, Analytics, Calendar, Reports
        ├── styles/              # tokens.css (8 themes) & app.css (grid shell, hidden scrollbars)
        ├── utils/               # Currency, date & theme helpers
        └── vendor/              # Bundled offline chart.umd.min.js
```

---

## Version Comparison

| Aspect | `v1.0.0` (*My Savings*) | `v2.0.0` (*Monetra 2.0*) |
|---|---|---|
| **Storage** | Browser `localStorage` | Local SQLite via `sql.js` in `%APPDATA%/Monetra/monetra.db` |
| **Arithmetic** | JavaScript floating-point | **Integer paise** with exact decimal validation (`<= 2` decimal places) |
| **Security** | Single-file prototype | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP, Zod IPC validation |
| **Transactions** | Single savings list | `income`, `expense`, `transfer` ledger with **non-destructive reversals** & optimistic concurrency (`version`) |
| **Cash Entry** | Manual rupee entry | **Smart Cash Entry** (greedy &#8377;500 &#8594; &#8377;1 breakdown, bidirectional manual edits, storage locations & Quick Expense toggle) |
| **Analytics & Planning** | Basic weekly summary + goal bar | Virtual goal allocations & deficit alerts, monthly/category budgets, Chart.js analytics, calendar, reports (`CSV`, `JSON`, `PDF`, `TXT`) |
| **Resilience** | JSON export/import | Atomic `.tmp` DB persistence, SHA-256 validated backup/restore, previewed v1 JSON migration, optional scrypt PIN lock |

---

## Monetra 2.0 UI Showcase

| Expanded Home (Midnight Sapphire Default) | Quick Expense Toggle |
|---|---|
| ![Home Expanded](docs/screenshots/home-expanded.png) | ![Home Expense](docs/screenshots/home-expense.png) |

| Collapsed Navigation Rail (`72px`) | Arctic Light Theme |
|---|---|
| ![Home Collapsed](docs/screenshots/home-collapsed.png) | ![Home Arctic Light](docs/screenshots/home-arctic-light.png) |

| My Savings & Storage Locations | Accounts Overview |
|---|---|
| ![My Savings](docs/screenshots/my-savings.png) | ![Accounts Overview](docs/screenshots/accounts.png) |

| Interactive Analytics | Financial Calendar |
|---|---|
| ![Analytics](docs/screenshots/analytics.png) | ![Calendar](docs/screenshots/calendar.png) |

| Monthly Reports | Settings & Eight Themes |
|---|---|
| ![Reports](docs/screenshots/reports.png) | ![Settings](docs/screenshots/settings.png) |

---

## Building From Source

### Prerequisites
- Windows 10 / 11 (x64)
- Node.js 24 LTS or 26+

### Development & Windows Installer Build

```powershell
git clone https://github.com/hariavish/MONETRA-SavingsApp.git
cd MONETRA-SavingsApp
npm ci
npm start        # Launch Electron desktop app
npm run dist     # Build NSIS installer in dist/
```

---

## Financial Invariants & Privacy

- All calculations run in integer paise in the Electron Main process; transfers never alter total net worth, and goal allocations remain virtual earmarks without creating money.
- Real financial databases (`*.db`), automatic backups, and installer binaries (`dist/`) are excluded via `.gitignore`.
- All showcase screenshots and test suites use fictional data exclusively.
