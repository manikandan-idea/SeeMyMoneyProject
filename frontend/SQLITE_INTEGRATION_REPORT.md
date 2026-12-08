# See My Money — SQLite Integration Report

**Result:** SQLite v1 schema and a native Capacitor storage adapter have been added. The existing browser IndexedDB adapter remains available. The Android project and APK have not been generated or built in this environment.

## 1. Existing architecture discovered

- React 19 + Vite frontend; no backend module or server API was present in the supplied project.
- IndexedDB was the only active persistence implementation in the supplied ZIP.
- IndexedDB stores: `folders`, `checklists`, `transactions`, `savingAreaEntries`, and internal `meta`.
- The shared state contract is `loadAppState()` / `saveAppState()`; `useAppStore.jsx` and the domain functions rely on that contract.
- The supplied ZIP contained no SQLite implementation, SQL schema, Capacitor config, or Capacitor package dependency before this change.

## 2. Tree-level investigation

### Root level

Reviewed project documentation, package scripts/dependencies, Vite entry points, source tree, and the existing integration report.

### Branch level

Traced `src/data/` (`schema.js`, `storage.js`, `migrations.js`, `useAppStore.jsx`, `sampleData.js`), `src/domain/`, component consumers, and current Node tests.

### Deep level

Verified the AppState shape and validation rules, IndexedDB object-store indexes, transaction history semantics, folder parent links, checklist ownership, Saving Area owner identifiers, and snapshot/hash behaviour. The implementation keeps the shared AppState contract rather than moving SQL queries into React components.

## 3. Implemented SQLite tables

| Table | Responsibility |
| --- | --- |
| `sections` | Fixed Income / Expense / Saving lookup rows |
| `page_owners` | The four page Saving Area owners (`page:daily`, `page:monthly`, `page:yearly`, `page:occasional`) |
| `folders` | Original folders and independent copied folders |
| `checklists` | Reusable checklist templates, including page-level templates |
| `transactions` | Financial transaction history |
| `saving_area_entries` | Actual Saving Area records |
| `app_meta` | Schema and one-time migration metadata |

### Main relationships

- `folders.parent_folder_id` is a self-referencing relationship to `folders(id, section_id)`, so folder nesting is represented as rows in one table—not a table per folder.
- `checklists.folder_id` references its parent folder when non-null; `NULL` supports page-level checklists.
- A Saving Area entry belongs to exactly one page owner or one folder owner.
- Transaction `folder_id` and `checklist_id` are intentionally soft/historical references; deleting a template must not delete its transaction history.
- Saving Area `source_id` is intentionally a soft reference because a saved checklist snapshot must survive deletion of its source template.
- `record_count` and `base_record` remain separate checklist columns. Amount-specific Saving Area records remain individual rows and are not collapsed into a count column.
- `position` preserves existing array ordering. `extra_json` retains additive state fields not yet mapped to dedicated SQL columns.

## 4. Files changed or added

- Added `src/data/sqliteSchema.js` — SQLite v1 DDL, constraints, and indexes.
- Added `src/data/sqliteStorage.js` — Capacitor SQLite adapter, state/row mapping, atomic saves, and initial migration.
- Added `src/data/__tests__/sqliteStorage.test.js` — schema and row-mapping tests.
- Updated `src/data/storage.js` — selects SQLite on Capacitor native platforms and preserves IndexedDB in ordinary browsers.
- Added `capacitor.config.js` — Capacitor app configuration.
- Updated `package.json` — Capacitor core, Android, CLI, community SQLite dependencies and helper scripts.
- Updated `README.md` and `src/data/README.md` — architecture, schema, migration, and setup documentation.

## 5. Migration approach

On first native launch, if the SQLite database has no app records or bootstrap marker, the adapter loads the prior IndexedDB AppState and writes it to SQLite in one transaction. The IndexedDB database is not deleted or cleared. If SQLite already contains data, the adapter marks it as initialized and does not overwrite it.

**Origin limitation:** Android WebView storage is isolated from Chrome's normal browser/PWA storage. Automatic import can only read IndexedDB visible to the same Capacitor WebView origin. Bringing data from a separately installed website/PWA into the Android APK requires an explicit export/import workflow.

## 6. Verification performed

- `node --check` passed for `storage.js`, `sqliteSchema.js`, and `sqliteStorage.js`.
- Added SQLite unit tests: **5 passed**.
- Direct SQLite adapter smoke test using Node's built-in SQLite test harness: **passed**. It covered first-launch import, nested folders, checklist counter fields, page/folder Saving Area owners, soft historical references, data update/add/remove, reload, and `PRAGMA foreign_key_check`.
- Existing project test command: **123 passed; 12 reported failed** (135 total in the runner). The reported failures originate from two existing test files that fail during module loading because they import exports that are absent from the supplied source: `formatPeriodTitle` from `src/utils/format.js`, and `groupByPeriod` from `src/domain/analytics.js`. The five new SQLite tests passed. These missing exports are unrelated to SQLite and were not changed.
- Lint and Vite production build could not be completed: the uploaded `node_modules` lacks platform-native bindings for Oxlint and Rolldown/Vite.
- Installing the Capacitor packages / refreshing the lockfile was blocked by npm registry network errors (`EAI_AGAIN`; offline cache miss `ENOTCACHED`).
- No Android SDK/device build was available. Therefore a real Capacitor plugin runtime, Android APK, and device-level migration have **not** been verified.

## 7. Known follow-up work

1. Run `npm install` with npm registry access to refresh `package-lock.json` (the package entries are in `package.json`; the uploaded lockfile could not be regenerated here). Run `npm ci` only after committing the refreshed lockfile.
2. Run `npx cap add android` once, `npm run build`, `npx cap sync android`, then build and test on an Android emulator/device.
3. Test migration against a real existing IndexedDB database in the target WebView origin and add an explicit export/import path for data stored under another origin.
4. Add versioned SQLite schema migrations before changing the v1 tables in a future release.
5. Decide whether future financial precision requirements warrant storing integer minor units instead of rupee-valued SQLite `REAL` values. The current implementation preserves the existing JavaScript amount semantics and does not silently change values to paise.
6. Add a real two-app-instance/native concurrency test when the device runtime is available.

## 8. Execution pass count

**11 meaningful passes completed:** root scan; branch scan; deep data-flow trace; business-rule review; relational design; DDL implementation; SQLite adapter implementation; native/browser adapter integration; migration and failure-path implementation; automated/unit verification; direct SQLite smoke test and independent review/documentation.

No artificial repetitions were counted. Android runtime verification remains incomplete for the reasons listed above.
