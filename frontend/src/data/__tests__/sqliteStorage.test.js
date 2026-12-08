import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeEntity, decodeEntityRows, foldersParentFirst } from '../sqliteStorage.js'
import { SQLITE_SCHEMA_STATEMENTS } from '../sqliteSchema.js'

const at = '2026-12-08T10:00:00.000Z'

test('SQLite schema creates relational parent/child tables and preserves historical soft references', () => {
  const sql = SQLITE_SCHEMA_STATEMENTS.join('\n').toLowerCase()
  assert.match(sql, /foreign key \(parent_folder_id, section_id\)\s+references folders\(id, section_id\)/)
  assert.match(sql, /foreign key \(folder_id, section_id\)\s+references folders\(id, section_id\)/)
  assert.match(sql, /foreign key \(owner_folder_id, section_id\)\s+references folders\(id, section_id\)/)
  assert.match(sql, /create table if not exists saving_area_entries/)
  const transactions = sql.slice(sql.indexOf('create table if not exists transactions'), sql.indexOf('create table if not exists saving_area_entries'))
  assert.doesNotMatch(transactions, /foreign key\s*\(folder_id\)/)
  assert.doesNotMatch(transactions, /foreign key\s*\(checklist_id\)/)
  assert.match(sql, /owner_page_id/)
})

test('nested folders are inserted parent-first without changing their saved positions', () => {
  const folders = [
    { id: 'grandchild', parentFolderId: 'child' },
    { id: 'root', parentFolderId: null },
    { id: 'child', parentFolderId: 'root' },
  ]
  assert.deepEqual(foldersParentFirst(folders).map((folder) => folder.id), ['root', 'child', 'grandchild'])
})

test('folder rows round-trip optional records, snapshots, and nested parent ids', () => {
  const folder = {
    id: 'copy-root', sectionId: 'expense', parentFolderId: null, name: 'Personal', usage: 'daily',
    frequency: null, othersEnabled: true, hidden: false, periodKey: '2026-12-08', recordCount: 3,
    savingCopy: true, copiedFrom: 'original-root', createdAt: at, updatedAt: at,
  }
  const encoded = encodeEntity('folders', folder, 4)
  const names = encoded.columns.split(', ')
  const row = Object.fromEntries(names.map((name, index) => [name, encoded.values[index]]))
  Object.assign(row, {
    id: row.id, section_id: row.section_id, parent_folder_id: row.parent_folder_id,
    others_enabled: row.others_enabled, hidden: row.hidden, period_key: row.period_key,
    record_count: row.record_count, saving_copy: row.saving_copy, copied_from: row.copied_from,
    created_at: row.created_at, updated_at: row.updated_at, extra_json: row.extra_json,
  })
  const [decoded] = decodeEntityRows('folders', [row])
  assert.deepEqual(decoded, folder)
})

test('checklist advanced record count and base record remain separate fields', () => {
  const checklist = {
    id: 'cl-1', sectionId: 'expense', folderId: 'f-1', title: 'Tea', defaultAmount: 15,
    transactionType: 'expense', frequency: 'daily', recordCount: 5, baseRecord: 2,
    createdAt: at, updatedAt: at,
  }
  const encoded = encodeEntity('checklists', checklist, 0)
  assert.equal(encoded.values[7], 5)
  assert.equal(encoded.values[8], 2)
})

test('page-owned Saving Area records map to page_owners while folder-owned records keep a folder FK', () => {
  const pageEntry = {
    id: 'e-page', sectionId: 'expense', ownerFolderId: 'page:daily', sourceType: 'checklist',
    sourceId: 'quick:q1', titleSnapshot: 'Tea', amount: 15, transactionType: 'expense',
    hash: 'hash-1', quick: true, addedAt: at,
  }
  const folderEntry = { ...pageEntry, id: 'e-folder', ownerFolderId: 'f-1', sourceId: 'cl-deleted' }
  const page = encodeEntity('savingAreaEntries', pageEntry, 0)
  const folder = encodeEntity('savingAreaEntries', folderEntry, 1)
  assert.deepEqual(page.values.slice(2, 4), ['page:daily', null])
  assert.deepEqual(folder.values.slice(2, 4), [null, 'f-1'])
  assert.equal(folder.values[5], 'cl-deleted') // source checklist id is a soft reference
})
