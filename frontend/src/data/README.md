# src/data — persistence layer

Local-only, offline-first storage for See My Money. The application uses one canonical `AppState` and two storage adapters selected at runtime:

- **Browser / PWA:** IndexedDB (`see-my-money`) through `storage.js`.
- **Capacitor native Android:** SQLite (`see-my-money`) through `sqliteStorage.js` and `@capacitor-community/sqlite`.

React components and domain functions use the same `loadAppState` / `saveAppState` contract. They do not know which database is active.

| File | Purpose |
| --- | --- |
| `schema.js` | Canonical AppState, validation, IDs, date helpers |
| `migrations.js` | Old nested sample data → canonical AppState; AppState upgrades |
| `storage.js` | IndexedDB adapter, store controller, lazy browser/native adapter selection |
| `sqliteSchema.js` | Native SQLite v1 relational DDL, constraints and indexes |
| `sqliteStorage.js` | SQLite adapter, row mapping, initial IndexedDB migration, atomic saves |
| `useAppStore.jsx` | React hook over one shared store |
| `sampleData.js` | Legacy sample data, imported once by the first-run migration |

## SQLite table map

| Table | Purpose / relationship |
| --- | --- |
| `sections` | Fixed Income / Expense / Saving lookup rows |
| `page_owners` | The four virtual page owners used by period-page Saving Areas |
| `folders` | Actual folders and copied folders; `parent_folder_id` references another row in the same table |
| `checklists` | Reusable checklist templates; `folder_id` may be null for a page-level checklist |
| `transactions` | Historical transaction records |
| `saving_area_entries` | Actual Saving Area records; owner points to either a page owner or a folder |
| `app_meta` | Schema and one-time migration markers |

The folder tree is represented with a self-referencing `folders.parent_folder_id` relationship. It does not create a SQL table per folder. Folder snapshots use independent copied rows in `folders`, `checklists`, and `saving_area_entries`, matching the existing AppState model; there is no duplicate snapshot-items table.

### Relationship and integrity decisions

- Folder parents must exist and belong to the same section.
- Checklist `folder_id` references its owning folder when non-null.
- Saving Area `owner_folder_id` references an actual folder; page-owned records use `owner_page_id` and the `page_owners` lookup.
- `transactions.folder_id` and `transactions.checklist_id` intentionally have no foreign keys. They are historical references and must survive deletion of their source templates.
- Saving Area `source_id` is also a soft reference: checklist snapshots survive template deletion, and older folder records may still refer to the live original folder.
- Amounts remain rupee-valued numbers (SQLite `REAL`); there is no paise conversion.
- Checklist `record_count`, checklist `base_record`, and individual amount-bearing Saving Area entries remain separate. Saving Area rows are not collapsed into a quantity field.
- `position` columns preserve the original AppState array order. `extra_json` preserves any additive fields not yet promoted to first-class SQL columns.

## Migration behaviour

On the first native SQLite launch, if SQLite has no application records or migration marker, the adapter reads the existing IndexedDB `AppState`, writes it to SQLite in one transaction, and leaves IndexedDB untouched as a safety copy. If SQLite already contains records, it marks the database as existing and does not overwrite them. The browser/PWA build continues to use IndexedDB.

**Important origin limitation:** Android WebView IndexedDB is isolated from Chrome's website storage. This automatic migration can read IndexedDB available to the same Capacitor WebView origin; it cannot silently access records stored under a different browser origin. Moving data from a separately installed PWA/website into the APK requires an explicit export/import step.

## Capacitor setup

The project uses Capacitor 8 and `@capacitor-community/sqlite` 8.1.1. After dependencies are installed:

```bash
npm install
npx cap add android       # once, creates the native Android project
npm run build
npx cap sync android
npx cap open android
```

The APK has not been built by this integration step. Android SDK / JDK build validation is still required on the machine that will produce the APK.

**Dependency-lock note:** the package registry was unreachable in the implementation environment, so `package.json` contains the Capacitor dependencies but `package-lock.json` could not be regenerated here. Run `npm install` (not `npm ci`) once registry access is available; commit the updated lockfile before using reproducible CI installs.

## Existing browser adapter contract

```js
import { useAppStore } from './useAppStore.jsx'
const { state, status, error, commit, reload } = useAppStore()
await commit((current) => createTransaction(current, { ... }))
```

- Commits are queued and state is published only after the database confirms the write.
- Every save is validated before touching storage.
- SQLite writes use one transaction and the same AppState contract.
- Browser IndexedDB retains its existing transaction, bootstrap, diff, and BroadcastChannel behaviour.

## Tests

```bash
npm test
```

The SQLite mapping and schema contract has Node unit tests. The native plugin must still be exercised on a real Android emulator/device; the current container has no installed Android SDK and could not fetch npm packages during this run.
