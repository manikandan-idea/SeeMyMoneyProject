# See My Money

See My Money is an offline-first personal money tracker for Android and browser development. It organises data into pages and nested folders, reusable checklists, and Saving Area records. Its three totals are Spend, Received, and Savings.

## Run locally

```bash
npm install
npm run dev
npm test
npm run build
```

## Architecture

- **Frontend:** React 19 + Vite.
- **Business logic:** pure JavaScript under `src/domain/`.
- **Browser / PWA persistence:** IndexedDB.
- **Native Android persistence:** SQLite through Capacitor and `@capacitor-community/sqlite`.
- **State contract:** `src/data/useAppStore.jsx` calls the same storage contract on either platform.

The project selects IndexedDB when running in a normal browser and SQLite when running inside a Capacitor native platform. Domain logic and React components do not access either database directly.

## Critical data rules

- The three financial totals are calculated only from each owner's Saving Area. Checklists and folder catalogues are not counted as transactions.
- Adding a checklist or folder to a Saving Area creates an independent snapshot according to the existing domain rules.
- Equal content fingerprints group as the same item; different content remains separate.
- A folder hierarchy is stored as rows in one `folders` table with a self-reference through `parent_folder_id`.
- Transaction history retains historical folder/checklist identifiers even when a template is deleted.
- Checklist template record counts, starting records, recorded transactions, and amount-bearing Saving Area rows remain distinct concepts.

## Android setup

The Capacitor configuration is in `capacitor.config.js`. After installing packages, create and sync the native project:

```bash
npx cap add android       # run once
npm run build
npx cap sync android
npx cap open android
```

The APK still needs to be built and tested with Android Studio / Android SDK. See `src/data/README.md` for the SQLite table structure, migration behaviour, and data-preservation notes. The Capacitor package entries are added to `package.json`; run `npm install` once with registry access to refresh `package-lock.json` before using `npm ci`.
