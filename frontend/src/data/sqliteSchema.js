// See My Money — native SQLite schema (version 1).
// The schema mirrors the canonical AppState instead of inventing a second domain model.
// Amounts remain rupee-valued REALs; no conversion to paise is performed.

export const SQLITE_DATABASE_NAME = 'see-my-money'
export const SQLITE_SCHEMA_VERSION = 1

export const SQLITE_SCHEMA_STATEMENTS = Object.freeze([
  `CREATE TABLE IF NOT EXISTS sections (
    id TEXT PRIMARY KEY NOT NULL CHECK (id IN ('income', 'expense', 'saving')),
    title TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS page_owners (
    id TEXT PRIMARY KEY NOT NULL CHECK (id IN ('page:daily', 'page:monthly', 'page:yearly', 'page:occasional')),
    usage TEXT NOT NULL UNIQUE CHECK (usage IN ('daily', 'monthly', 'yearly', 'occasional'))
  )`,
  `CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY NOT NULL,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS folders (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL,
    parent_folder_id TEXT,
    name TEXT NOT NULL,
    usage TEXT CHECK (usage IS NULL OR usage IN ('daily', 'monthly', 'yearly', 'occasional')),
    frequency TEXT CHECK (frequency IS NULL OR frequency IN ('once', 'multiple')),
    others_enabled INTEGER NOT NULL CHECK (others_enabled IN (0, 1)),
    hidden INTEGER NOT NULL CHECK (hidden IN (0, 1)),
    period_key TEXT,
    record_count INTEGER,
    saving_copy INTEGER CHECK (saving_copy IS NULL OR saving_copy IN (0, 1)),
    copied_from TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    position INTEGER NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE (id, section_id),
    FOREIGN KEY (section_id) REFERENCES sections(id),
    FOREIGN KEY (parent_folder_id, section_id)
      REFERENCES folders(id, section_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    CHECK (parent_folder_id IS NULL OR parent_folder_id <> id)
  )`,
  `CREATE TABLE IF NOT EXISTS checklists (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL,
    folder_id TEXT,
    title TEXT NOT NULL,
    default_amount REAL NOT NULL CHECK (default_amount > 0),
    transaction_type TEXT NOT NULL CHECK (transaction_type IN ('income', 'expense', 'saving')),
    frequency TEXT,
    record_count INTEGER,
    base_record INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    position INTEGER NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE (id, section_id),
    FOREIGN KEY (section_id) REFERENCES sections(id),
    FOREIGN KEY (folder_id, section_id)
      REFERENCES folders(id, section_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL,
    folder_id TEXT,
    folder_name_snapshot TEXT,
    checklist_id TEXT,
    checklist_title_snapshot TEXT,
    description TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    transaction_type TEXT NOT NULL CHECK (transaction_type IN ('income', 'expense', 'saving')),
    recorded_at TEXT NOT NULL,
    transaction_date TEXT NOT NULL CHECK (length(transaction_date) = 10),
    source TEXT NOT NULL CHECK (source IN ('checklist', 'checklist-other', 'other', 'manual', 'folder-one-time')),
    updated_at TEXT,
    position INTEGER NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (section_id) REFERENCES sections(id)
    -- folder_id/checklist_id intentionally have NO foreign keys: transaction history
    -- survives deletion of its source folder or checklist template.
  )`,
  `CREATE TABLE IF NOT EXISTS saving_area_entries (
    id TEXT PRIMARY KEY NOT NULL,
    section_id TEXT NOT NULL,
    owner_page_id TEXT,
    owner_folder_id TEXT,
    source_type TEXT NOT NULL CHECK (source_type IN ('checklist', 'folder')),
    source_id TEXT NOT NULL,
    title_snapshot TEXT NOT NULL,
    added_at TEXT NOT NULL,
    amount REAL CHECK (amount IS NULL OR amount > 0),
    transaction_type TEXT CHECK (transaction_type IS NULL OR transaction_type IN ('income', 'expense', 'saving')),
    hash TEXT,
    quick INTEGER CHECK (quick IS NULL OR quick IN (0, 1)),
    position INTEGER NOT NULL,
    extra_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (section_id) REFERENCES sections(id),
    FOREIGN KEY (owner_page_id) REFERENCES page_owners(id),
    FOREIGN KEY (owner_folder_id, section_id)
      REFERENCES folders(id, section_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
    CHECK ((owner_page_id IS NOT NULL AND owner_folder_id IS NULL)
        OR (owner_page_id IS NULL AND owner_folder_id IS NOT NULL))
    -- source_id is intentionally a soft reference. Checklist snapshots must survive
    -- template deletion, and older folder entries can still point to their live source.
  )`,
  'CREATE INDEX IF NOT EXISTS idx_folders_section_parent_position ON folders(section_id, parent_folder_id, position)',
  'CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_folder_id)',
  'CREATE INDEX IF NOT EXISTS idx_checklists_section_folder_position ON checklists(section_id, folder_id, position)',
  'CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(transaction_date, recorded_at)',
  'CREATE INDEX IF NOT EXISTS idx_transactions_folder ON transactions(folder_id)',
  'CREATE INDEX IF NOT EXISTS idx_transactions_checklist ON transactions(checklist_id)',
  'CREATE INDEX IF NOT EXISTS idx_saving_area_owner_folder ON saving_area_entries(owner_folder_id, position)',
  'CREATE INDEX IF NOT EXISTS idx_saving_area_owner_page ON saving_area_entries(owner_page_id, position)',
  'CREATE INDEX IF NOT EXISTS idx_saving_area_source ON saving_area_entries(source_type, source_id)',
  'CREATE INDEX IF NOT EXISTS idx_saving_area_hash ON saving_area_entries(hash)',
])
