function createWorkspaceDB(onWarning) {
  const runs = ['entries', 'summaries']
  const changes = new Map()
  let draftChange, connection, warned = false

  function warn() {
    if (warned) return
    warned = true
    onWarning?.('Browser storage unavailable. Some changes will be lost when this tab closes.')
  }

  function open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('physiologic-factory-workspace', 1)
      let blocked = false
      request.onblocked = () => {
        blocked = true
        reject()
      }
      request.onerror = () => reject(request.error)
      request.onupgradeneeded = () => {
        if (blocked) return request.transaction.abort()
        for (const name of [...runs, 'settings']) request.result.createObjectStore(name)
      }
      request.onsuccess = () => {
        const db = request.result
        if (blocked) return db.close()
        db.onclose = db.onversionchange = () => {
          db.close()
          connection = undefined
        }
        resolve(db)
      }
    })
  }

  async function transact(stores, mode, request) {
    try {
      connection ??= open()
      const db = await connection
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode)
        tx.onabort = () => reject(tx.error)
        try {
          const operation = request(tx)
          tx.oncomplete = () => resolve(mode === 'readwrite' ? true : operation.result)
        } catch (error) {
          tx.abort()
          reject(error)
        }
      })
    } catch {
      warn()
      return undefined
    }
  }

  function summary({id, name, created, parent = null, spec, quality}) {
    const {total, eligible, verified} = quality
    return {id, name, created, parent, spec, total, eligible, verified}
  }

  // A quota failure can leave earlier runs readable. Only retain failed
  // writes in memory, with null marking a deletion for this session.
  async function update(id, entry) {
    const metadata = entry && summary(entry)
    const saved = await transact(runs, 'readwrite', tx => {
      const entries = tx.objectStore('entries'), summaries = tx.objectStore('summaries')
      if (entry) {
        entries.put(entry, id)
        summaries.put(metadata, id)
      } else {
        entries.delete(id)
        summaries.delete(id)
      }
    })
    if (saved) changes.delete(id)
    else changes.set(id, structuredClone(entry))
  }

  // Keep reads and writes ordered even when one of them falls back to memory.
  let pending = Promise.resolve()
  const ordered = operation => (...args) => {
    const result = pending.then(() => operation(...args))
    pending = result.catch(() => {})
    return result
  }

  return {
    list: ordered(async () => {
      const rows = await transact('summaries', 'readonly', tx => tx.objectStore('summaries').getAll())
      const result = (rows || []).filter(row => !changes.has(row.id))
      for (const entry of changes.values()) {
        if (entry) result.push(structuredClone(summary(entry)))
      }
      return result.sort((a, b) => b.created - a.created)
    }),
    get: ordered(async id => {
      if (changes.has(id)) return structuredClone(changes.get(id))
      return (await transact('entries', 'readonly', tx => tx.objectStore('entries').get(id))) ?? null
    }),
    save: ordered(entry => update(entry.id, entry)),
    remove: ordered(id => update(id, null)),
    readDraft: ordered(async () => {
      if (draftChange !== undefined) return structuredClone(draftChange)
      return (await transact('settings', 'readonly', tx => tx.objectStore('settings').get('draft'))) ?? null
    }),
    saveDraft: ordered(async draft => {
      const saved = await transact('settings', 'readwrite', tx => {
        const settings = tx.objectStore('settings')
        if (draft === null) settings.delete('draft')
        else settings.put(draft, 'draft')
      })
      draftChange = saved ? undefined : structuredClone(draft)
    })
  }
}
