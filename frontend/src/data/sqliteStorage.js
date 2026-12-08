// Native SQLite adapter for See My Money.
// It implements the same { loadAppState, saveAppState, onExternalChange, close }
// contract as storage.js so React components and domain logic remain unchanged.

import {
  SCHEMA_VERSION,
  SECTIONS,
  ENTITY_STORES,
  assertValidAppState,
  stableStringify,
  createEmptyState,
} from './schema.js'
import { createStorage, StorageError } from './storage.js'
import { PAGE_OWNER_IDS } from '../domain/folderChecklist.js'
import {
  SQLITE_DATABASE_NAME,
  SQLITE_SCHEMA_STATEMENTS,
  SQLITE_SCHEMA_VERSION,
} from './sqliteSchema.js'

const PAGE_USAGE_BY_ID = Object.freeze({
  'page:daily': 'daily',
  'page:monthly': 'monthly',
  'page:yearly': 'yearly',
  'page:occasional': 'occasional',
})
const ENTITY_TABLES = Object.freeze({
  folders: 'folders',
  checklists: 'checklists',
  transactions: 'transactions',
  savingAreaEntries: 'saving_area_entries',
})
const BROADCAST_NAME = 'see-my-money-data'
const KNOWN = Object.freeze({
  folders: new Set([
    'id', 'sectionId', 'parentFolderId', 'name', 'usage', 'frequency', 'othersEnabled', 'hidden',
    'periodKey', 'recordCount', 'savingCopy', 'copiedFrom', 'createdAt', 'updatedAt',
  ]),
  checklists: new Set([
    'id', 'sectionId', 'folderId', 'title', 'defaultAmount', 'transactionType', 'frequency',
    'recordCount', 'baseRecord', 'createdAt', 'updatedAt',
  ]),
  transactions: new Set([
    'id', 'sectionId', 'folderId', 'folderNameSnapshot', 'checklistId', 'checklistTitleSnapshot',
    'description', 'amount', 'transactionType', 'recordedAt', 'transactionDate', 'source', 'updatedAt',
  ]),
  savingAreaEntries: new Set([
    'id', 'sectionId', 'ownerFolderId', 'sourceType', 'sourceId', 'titleSnapshot', 'addedAt',
    'amount', 'transactionType', 'hash', 'quick',
  ]),
})

const asNull = (value) => value === undefined ? null : value
const asInt = (value) => value === undefined || value === null ? null : (value ? 1 : 0)
const parseExtra = (value) => {
  if (!value) return {}
  try { return JSON.parse(value) } catch { return {} }
}
const extraOf = (kind, record) => Object.fromEntries(
  Object.entries(record).filter(([key]) => !KNOWN[kind].has(key)),
)
const rowKey = (record, position) => stableStringify({ record, position })

export function foldersParentFirst(folders) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const depthMemo = new Map()
  const depthOf = (folder, visiting = new Set()) => {
    if (depthMemo.has(folder.id)) return depthMemo.get(folder.id)
    if (visiting.has(folder.id)) throw new StorageError('INVALID_FOLDER_TREE', 'Folder hierarchy contains a loop.')
    visiting.add(folder.id)
    const parent = folder.parentFolderId ? byId.get(folder.parentFolderId) : null
    const depth = parent ? depthOf(parent, visiting) + 1 : 0
    visiting.delete(folder.id)
    depthMemo.set(folder.id, depth)
    return depth
  }
  return [...folders].sort((a, b) => depthOf(a) - depthOf(b) || folders.indexOf(a) - folders.indexOf(b))
}

export function encodeEntity(kind, record, position) {
  const extra = JSON.stringify(extraOf(kind, record))
  if (kind === 'folders') return {
    values: [record.id, record.sectionId, asNull(record.parentFolderId), record.name, asNull(record.usage), asNull(record.frequency),
      asInt(record.othersEnabled), asInt(record.hidden), asNull(record.periodKey), asNull(record.recordCount), asInt(record.savingCopy),
      asNull(record.copiedFrom), record.createdAt, record.updatedAt, position, extra],
    columns: 'id, section_id, parent_folder_id, name, usage, frequency, others_enabled, hidden, period_key, record_count, saving_copy, copied_from, created_at, updated_at, position, extra_json',
    placeholders: 16,
  }
  if (kind === 'checklists') return {
    values: [record.id, record.sectionId, asNull(record.folderId), record.title, record.defaultAmount, record.transactionType,
      asNull(record.frequency), asNull(record.recordCount), asNull(record.baseRecord), record.createdAt, record.updatedAt, position, extra],
    columns: 'id, section_id, folder_id, title, default_amount, transaction_type, frequency, record_count, base_record, created_at, updated_at, position, extra_json',
    placeholders: 13,
  }
  if (kind === 'transactions') return {
    values: [record.id, record.sectionId, asNull(record.folderId), asNull(record.folderNameSnapshot), asNull(record.checklistId),
      asNull(record.checklistTitleSnapshot), record.description, record.amount, record.transactionType, record.recordedAt,
      record.transactionDate, record.source, asNull(record.updatedAt), position, extra],
    columns: 'id, section_id, folder_id, folder_name_snapshot, checklist_id, checklist_title_snapshot, description, amount, transaction_type, recorded_at, transaction_date, source, updated_at, position, extra_json',
    placeholders: 15,
  }
  if (kind === 'savingAreaEntries') {
    const isPage = PAGE_OWNER_IDS.includes(record.ownerFolderId)
    return {
      values: [record.id, record.sectionId, isPage ? record.ownerFolderId : null, isPage ? null : record.ownerFolderId,
        record.sourceType, record.sourceId, record.titleSnapshot, record.addedAt, asNull(record.amount),
        asNull(record.transactionType), asNull(record.hash), asInt(record.quick), position, extra],
      columns: 'id, section_id, owner_page_id, owner_folder_id, source_type, source_id, title_snapshot, added_at, amount, transaction_type, hash, quick, position, extra_json',
      placeholders: 14,
    }
  }
  throw new Error(`Unknown AppState collection: ${kind}`)
}

export function decodeEntityRows(kind, rows) {
  return rows.map((row) => {
    const extra = parseExtra(row.extra_json)
    if (kind === 'folders') return {
      ...extra,
      id: row.id, sectionId: row.section_id, parentFolderId: row.parent_folder_id, name: row.name,
      usage: row.usage, frequency: row.frequency, othersEnabled: Boolean(row.others_enabled), hidden: Boolean(row.hidden),
      periodKey: row.period_key,
      ...(row.record_count !== null ? { recordCount: row.record_count } : {}),
      ...(row.saving_copy !== null ? { savingCopy: Boolean(row.saving_copy) } : {}),
      ...(row.copied_from !== null ? { copiedFrom: row.copied_from } : {}),
      createdAt: row.created_at, updatedAt: row.updated_at,
    }
    if (kind === 'checklists') return {
      ...extra,
      id: row.id, sectionId: row.section_id, folderId: row.folder_id, title: row.title,
      defaultAmount: row.default_amount, transactionType: row.transaction_type, frequency: row.frequency,
      ...(row.record_count !== null ? { recordCount: row.record_count } : {}),
      ...(row.base_record !== null ? { baseRecord: row.base_record } : {}),
      createdAt: row.created_at, updatedAt: row.updated_at,
    }
    if (kind === 'transactions') return {
      ...extra,
      id: row.id, sectionId: row.section_id, folderId: row.folder_id,
      folderNameSnapshot: row.folder_name_snapshot, checklistId: row.checklist_id,
      checklistTitleSnapshot: row.checklist_title_snapshot, description: row.description,
      amount: row.amount, transactionType: row.transaction_type, recordedAt: row.recorded_at,
      transactionDate: row.transaction_date, source: row.source,
      ...(row.updated_at !== null ? { updatedAt: row.updated_at } : {}),
    }
    const ownerFolderId = row.owner_page_id ?? row.owner_folder_id
    return {
      ...extra,
      id: row.id, sectionId: row.section_id, ownerFolderId, sourceType: row.source_type,
      sourceId: row.source_id, titleSnapshot: row.title_snapshot, addedAt: row.added_at,
      ...(row.amount !== null ? { amount: row.amount } : {}),
      ...(row.transaction_type !== null ? { transactionType: row.transaction_type } : {}),
      ...(row.hash !== null ? { hash: row.hash } : {}),
      ...(row.quick !== null ? { quick: Boolean(row.quick) } : {}),
    }
  })
}

function sqlRowsForState(state) {
  const result = {}
  for (const kind of ENTITY_STORES) {
    result[kind] = state[kind].map((record, position) => ({ record, position, encoded: rowKey(record, position) }))
  }
  return result
}

function dbRowToRecord(kind, row) {
  return decodeEntityRows(kind, [row])[0]
}

function sqlForInsert(kind, row) {
  const encoded = encodeEntity(kind, row.record, row.position)
  const updates = encoded.columns.split(', ').filter((column) => column !== 'id').map((column) => `${column}=excluded.${column}`).join(', ')
  return {
    sql: `INSERT INTO ${ENTITY_TABLES[kind]} (${encoded.columns}) VALUES (${Array(encoded.placeholders).fill('?').join(', ')}) ON CONFLICT(id) DO UPDATE SET ${updates}`,
    values: encoded.values,
  }
}

export function createSQLiteStorage({
  connectionFactory = createCapacitorConnection,
  legacyStorage = createStorage({ broadcast: false }),
  now = () => new Date(),
  broadcast = true,
} = {}) {
  const instanceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  let connectionPromise = null
  let initializationPromise = null
  let baseline = null
  let queue = Promise.resolve()
  let postChannel = null
  const listenChannels = new Set()

  const serial = (task) => {
    const pending = queue.then(task)
    queue = pending.catch(() => {})
    return pending
  }

  async function getConnection() {
    if (!connectionPromise) {
      connectionPromise = Promise.resolve().then(connectionFactory).catch((error) => {
        connectionPromise = null
        throw asStorageError(error, 'SQLITE_OPEN_FAILED')
      })
    }
    return connectionPromise
  }

  async function query(db, sql, values = []) {
    const result = await db.query(sql, values)
    return result?.values ?? []
  }

  async function executeSchema(db) {
    await db.execute('PRAGMA foreign_keys = ON;')
    for (const statement of SQLITE_SCHEMA_STATEMENTS) await db.execute(statement)
    for (const section of SECTIONS) {
      await db.run('INSERT OR IGNORE INTO sections (id, title) VALUES (?, ?)', [section.id, section.title])
    }
    for (const [id, usage] of Object.entries(PAGE_USAGE_BY_ID)) {
      await db.run('INSERT OR IGNORE INTO page_owners (id, usage) VALUES (?, ?)', [id, usage])
    }
  }

  async function readMeta(db, key) {
    const rows = await query(db, 'SELECT value_json FROM app_meta WHERE key = ?', [key])
    return rows.length ? JSON.parse(rows[0].value_json) : null
  }

  async function writeMeta(db, key, value) {
    await db.run(
      'INSERT INTO app_meta (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at',
      [key, JSON.stringify(value), now().toISOString()],
    )
  }

  async function readRows(db, kind) {
    const orderColumn = 'position'
    const rows = await query(db, `SELECT * FROM ${ENTITY_TABLES[kind]} ORDER BY ${orderColumn} ASC, id ASC`)
    return rows
  }

  async function readStateAndBaseline(db) {
    const state = { ...createEmptyState(), sections: SECTIONS.map((section) => ({ ...section })) }
    const nextBaseline = Object.fromEntries(ENTITY_STORES.map((kind) => [kind, new Map()]))
    for (const kind of ENTITY_STORES) {
      const rows = await readRows(db, kind)
      state[kind] = decodeEntityRows(kind, rows)
      rows.forEach((row, index) => {
        const record = state[kind][index]
        nextBaseline[kind].set(record.id, rowKey(record, row.position))
      })
    }
    return { state, baseline: nextBaseline }
  }

  async function insertInitialState(db, state, source) {
    assertValidAppState(state)
    await db.beginTransaction()
    try {
      for (const folder of foldersParentFirst(state.folders)) {
        const row = { record: folder, position: state.folders.indexOf(folder) }
        const stmt = sqlForInsert('folders', row)
        await db.run(stmt.sql, stmt.values)
      }
      for (const kind of ['checklists', 'transactions', 'savingAreaEntries']) {
        for (const record of state[kind]) {
          const row = { record, position: state[kind].indexOf(record) }
          const stmt = sqlForInsert(kind, row)
          await db.run(stmt.sql, stmt.values)
        }
      }
      const at = now().toISOString()
      await writeMeta(db, 'schema', { schemaVersion: SCHEMA_VERSION, sqliteSchemaVersion: SQLITE_SCHEMA_VERSION, updatedAt: at })
      await writeMeta(db, 'bootstrap', { completedAt: at, source, schemaVersion: SCHEMA_VERSION })
      await db.commitTransaction()
    } catch (error) {
      await db.rollbackTransaction().catch(() => {})
      throw error
    }
  }

  async function ensureInitialized(db) {
    if (initializationPromise) return initializationPromise
    initializationPromise = (async () => {
      await executeSchema(db)
      const schema = await readMeta(db, 'schema')
      if (schema?.schemaVersion > SCHEMA_VERSION || schema?.sqliteSchemaVersion > SQLITE_SCHEMA_VERSION) {
        throw new StorageError('NEWER_SCHEMA', 'This database was created by a newer version of See My Money. Update the app; no data was changed.')
      }
      const bootstrap = await readMeta(db, 'bootstrap')
      if (bootstrap) return

      const counts = await Promise.all(ENTITY_STORES.map(async (kind) => {
        const rows = await query(db, `SELECT COUNT(*) AS count FROM ${ENTITY_TABLES[kind]}`)
        return Number(rows[0]?.count ?? 0)
      }))
      if (counts.some((count) => count > 0)) {
        const at = now().toISOString()
        await writeMeta(db, 'schema', { schemaVersion: SCHEMA_VERSION, sqliteSchemaVersion: SQLITE_SCHEMA_VERSION, updatedAt: at })
        await writeMeta(db, 'bootstrap', { completedAt: at, source: 'existing-sqlite-data', schemaVersion: SCHEMA_VERSION })
        return
      }

      // One-time migration from the previous IndexedDB storage contract. The IndexedDB
      // database is left untouched as a safety copy; it is never cleared or deleted.
      const legacyState = await legacyStorage.loadAppState()
      await insertInitialState(db, legacyState, 'indexeddb-migration-or-first-launch')
    })().catch((error) => {
      initializationPromise = null
      throw asStorageError(error, 'SQLITE_INITIALIZE_FAILED')
    })
    return initializationPromise
  }

  async function loadAppState() {
    return serial(async () => {
      const db = await getConnection()
      await ensureInitialized(db)
      await db.beginTransaction()
      try {
        const snapshot = await readStateAndBaseline(db)
        assertValidAppState(snapshot.state)
        await db.commitTransaction()
        baseline = snapshot.baseline
        return snapshot.state
      } catch (error) {
        await db.rollbackTransaction().catch(() => {})
        throw error
      }
    })
  }

  async function saveAppState(nextState) {
    return serial(async () => {
      assertValidAppState(nextState)
      const db = await getConnection()
      await ensureInitialized(db)
      const prepared = sqlRowsForState(nextState)
      await db.beginTransaction()
      try {
        // Read the current committed rows inside this write transaction. This keeps
        // the existing IndexedDB adapter's diff-based multi-instance semantics.
        let base = baseline
        const current = Object.fromEntries(ENTITY_STORES.map((kind) => [kind, new Map()]))
        for (const kind of ENTITY_STORES) {
          const rows = await readRows(db, kind)
          rows.forEach((row) => {
            const record = dbRowToRecord(kind, row)
            current[kind].set(record.id, rowKey(record, row.position))
          })
        }
        if (!base) base = current

        // Remove records only when this instance's baseline still matches the row in
        // SQLite. A row changed by another writer is not blindly deleted.
        for (const kind of ['savingAreaEntries', 'transactions', 'checklists', 'folders']) {
          const nextIds = new Set(prepared[kind].map((entry) => entry.record.id))
          for (const [id, oldJson] of base[kind]) {
            if (!nextIds.has(id) && current[kind].get(id) === oldJson) {
              await db.run(`DELETE FROM ${ENTITY_TABLES[kind]} WHERE id = ?`, [id])
            }
          }
        }

        // Parent folders are inserted before children. Their position columns retain
        // the original AppState array order, not the dependency insertion order.
        const foldersToWrite = prepared.folders.filter((entry) => base.folders.get(entry.record.id) !== entry.encoded)
        const sortedFolders = foldersParentFirst(foldersToWrite.map((entry) => entry.record))
        const folderRows = new Map(foldersToWrite.map((entry) => [entry.record.id, entry]))
        for (const folder of sortedFolders) {
          const entry = folderRows.get(folder.id)
          const stmt = sqlForInsert('folders', entry)
          await db.run(stmt.sql, stmt.values)
        }

        for (const kind of ['checklists', 'transactions', 'savingAreaEntries']) {
          for (const entry of prepared[kind]) {
            if (base[kind].get(entry.record.id) === entry.encoded) continue
            const stmt = sqlForInsert(kind, entry)
            await db.run(stmt.sql, stmt.values)
          }
        }

        const at = now().toISOString()
        await writeMeta(db, 'schema', { schemaVersion: SCHEMA_VERSION, sqliteSchemaVersion: SQLITE_SCHEMA_VERSION, updatedAt: at })
        if (!(await readMeta(db, 'bootstrap'))) {
          await writeMeta(db, 'bootstrap', { completedAt: at, source: 'saved-before-load', schemaVersion: SCHEMA_VERSION })
        }
        await db.commitTransaction()

        baseline = Object.fromEntries(ENTITY_STORES.map((kind) => [kind, new Map(prepared[kind].map((entry) => [entry.record.id, entry.encoded]))]))
        notifyOtherInstances()
      } catch (error) {
        await db.rollbackTransaction().catch(() => {})
        throw asStorageError(error, 'SQLITE_SAVE_FAILED')
      }
    })
  }

  function notifyOtherInstances() {
    if (!broadcast || typeof BroadcastChannel === 'undefined') return
    try {
      if (!postChannel) postChannel = new BroadcastChannel(BROADCAST_NAME)
      postChannel.postMessage({ type: 'saved', origin: instanceId })
    } catch { /* best-effort notification */ }
  }

  function onExternalChange(callback) {
    if (!broadcast || typeof BroadcastChannel === 'undefined') return () => {}
    const channel = new BroadcastChannel(BROADCAST_NAME)
    channel.onmessage = (event) => {
      if (event.data?.origin !== instanceId) callback()
    }
    listenChannels.add(channel)
    return () => {
      listenChannels.delete(channel)
      channel.close()
    }
  }

  async function close() {
    for (const channel of listenChannels) channel.close()
    listenChannels.clear()
    if (postChannel) postChannel.close()
    postChannel = null
    const db = await connectionPromise?.catch(() => null)
    if (db) {
      await db.close?.()
    }
    connectionPromise = null
    initializationPromise = null
    baseline = null
  }

  return { loadAppState, saveAppState, onExternalChange, close }
}

async function createCapacitorConnection() {
  const [{ CapacitorSQLite, SQLiteConnection }] = await Promise.all([
    import('@capacitor-community/sqlite'),
  ])
  const sqlite = new SQLiteConnection(CapacitorSQLite)
  await sqlite.checkConnectionsConsistency()
  const existing = await sqlite.isConnection(SQLITE_DATABASE_NAME, false)
  const connection = existing.result
    ? await sqlite.retrieveConnection(SQLITE_DATABASE_NAME, false)
    : await sqlite.createConnection(SQLITE_DATABASE_NAME, false, 'no-encryption', SQLITE_SCHEMA_VERSION, false)
  await connection.open()
  await connection.execute('PRAGMA foreign_keys = ON;')
  return connection
}

function asStorageError(error, code) {
  if (error instanceof StorageError || error?.name === 'AppStateValidationError') return error
  if (error?.code === 'SQLITE_CANTOPEN' || /disk is full|database or disk is full/i.test(error?.message ?? '')) {
    return new StorageError('QUOTA_EXCEEDED', 'The device does not have enough storage space. Nothing was saved.', error)
  }
  const detail = error?.message ? ` (${error.message})` : ''
  return new StorageError(code, `Could not access the local SQLite database${detail}.`, error)
}
