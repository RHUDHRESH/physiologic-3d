import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const source = readFileSync(new URL('./workspace-db.js', import.meta.url), 'utf8')
const factory = new Function('indexedDB', '"use strict";\n' + source + '\nreturn createWorkspaceDB')
const entry = (id, created, parent = null) => ({
  id, created, name: 'Batch ' + id, parent, spec: {seed: '001'},
  run: {rows: [{answer: 'yes'}, {answer: 'no'}]},
  quality: {total: 2, verified: 1, eligible: false}, notes: ['review']
})

// Node has no IndexedDB. Model the transaction boundary separately from
// request success so a failure at commit can be tested deterministically.
function storage() {
  const stores = new Map()
  const db = {
    createObjectStore(name) { stores.set(name, new Map()) },
    transaction(names, mode) {
      const selected = new Map([names].flat().map(name => [name, new Map(stores.get(name))]))
      const write = mode === 'readwrite'
      const tx = {
        abort() { tx.aborted = true },
        objectStore(name) {
          const store = selected.get(name)
          return {
            get(key) { return {result: structuredClone(store.get(key))} },
            getAll() {
              backend.scans.push(name)
              return {result: structuredClone([...store.values()])}
            },
            put(value, key) { store.set(key, structuredClone(value)) },
            delete(key) { store.delete(key) }
          }
        }
      }
      queueMicrotask(() => {
        if (tx.aborted || (write && backend.full)) return tx.onabort()
        if (write) for (const [name, data] of selected) stores.set(name, data)
        tx.oncomplete()
      })
      return tx
    }
  }
  const backend = {
    scans: [],
    open() {
      const request = {result: db}
      queueMicrotask(() => {
        if (!stores.size) request.onupgradeneeded()
        request.onsuccess()
      })
      return request
    }
  }
  return backend
}

test('reopens complete runs and a separate draft, scanning summaries only', async () => {
  const backend = storage(), create = factory(backend)
  const db = create(), newer = entry('b', 50, 'a'), older = entry('a', 20)
  assert.deepEqual(await db.list(), [])
  assert.equal(await db.readDraft(), null)
  await db.save(newer)
  await db.save(older)
  await db.saveDraft({name: 'next'})
  const reopened = create()
  const rows = await reopened.list()
  assert.deepEqual(rows.map(row => row.id), ['b', 'a'])
  assert.deepEqual(rows[0], {id: 'b', name: 'Batch b', created: 50, parent: 'a',
    spec: {seed: '001'}, total: 2, verified: 1, eligible: false})
  assert.deepEqual(backend.scans, ['summaries', 'summaries'])
  assert.deepEqual(await reopened.get('b'), newer)
  assert.deepEqual(await reopened.readDraft(), {name: 'next'})
  await reopened.save({...older, name: 'renamed'})
  await reopened.remove('b')
  await reopened.saveDraft(null)
  assert.equal(await db.get('b'), null)
  assert.equal(await db.readDraft(), null)
  assert.deepEqual((await db.list()).map(row => row.name), ['renamed'])
})

test('missing IndexedDB keeps independent snapshots in order and warns once', async () => {
  const warnings = [], db = factory(undefined)(message => warnings.push(message))
  const a = entry('a', 5)
  await Promise.all([db.save(a), db.saveDraft(a.spec), db.save(entry('b', 6))])
  a.spec.seed = 'edited'
  const rows = await db.list()
  assert.deepEqual(rows.map(row => row.id), ['b', 'a'])
  rows[1].spec.seed = 'edited'
  const copy = await db.get('a')
  copy.run.rows.length = 0
  assert.deepEqual(await db.get('a'), entry('a', 5))
  assert.deepEqual(await db.readDraft(), {seed: '001'})
  await Promise.all([db.saveDraft({seed: '123'}), db.saveDraft(null), db.remove('a')])
  assert.equal(await db.get('a'), null)
  assert.equal(await db.readDraft(), null)
  assert.deepEqual((await db.list()).map(row => row.id), ['b'])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /storage/i)
})

test('blocked and denied database opens fall back without leaving writes pending', async () => {
  for (const event of ['onblocked', 'onerror']) {
    const request = {}, warnings = []
    const db = factory({
      open() {
        queueMicrotask(() => request[event]())
        return request
      }
    })(message => warnings.push(message))
    await db.save(entry('a', 5))
    assert.deepEqual(await db.get('a'), entry('a', 5))
    assert.equal(warnings.length, 1)
    if (event === 'onblocked') {
      let closed = false
      request.result = {close() { closed = true }}
      request.onsuccess()
      assert.equal(closed, true)
    }
  }
})

test('failed commits overlay changes without hiding saved runs, then recover', async () => {
  const backend = storage(), create = factory(backend), warnings = []
  const db = create(message => warnings.push(message))
  await db.save(entry('a', 1))
  await db.save(entry('b', 2))
  await db.save(entry('c', 3))
  await db.saveDraft({seed: 'old'})
  backend.full = true
  await db.save(entry('a', 4))
  await db.remove('b')
  await db.saveDraft(null)
  assert.deepEqual((await db.list()).map(row => row.id), ['a', 'c'])
  assert.deepEqual(await db.get('a'), entry('a', 4))
  assert.equal(await db.get('b'), null)
  assert.equal(await db.readDraft(), null)
  assert.equal(warnings.length, 1)
  const reopened = create()
  assert.deepEqual(await reopened.get('a'), entry('a', 1))
  assert.deepEqual((await reopened.list()).map(row => row.id), ['c', 'b', 'a'])
  assert.deepEqual(await reopened.readDraft(), {seed: 'old'})
  backend.full = false
  await db.save(entry('a', 5))
  await db.remove('b')
  await db.saveDraft({seed: 'new'})
  assert.deepEqual(await reopened.list(), await db.list())
  assert.deepEqual(await reopened.get('a'), entry('a', 5))
  assert.deepEqual(await db.readDraft(), {seed: 'new'})
})
