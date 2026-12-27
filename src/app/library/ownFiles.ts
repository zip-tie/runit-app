/*
 * The package files the user added, as they came, in the browser's database: it takes more than the storage of the settings, and
 * bytes as they are. Everything the app knows of them is read from the files again at each start.
 */

const DATABASE = 'runit-library'
const STORE = 'packages'

const open = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const request = indexedDB.open(DATABASE, 1)
  request.onupgradeneeded = () => { request.result.createObjectStore(STORE) }
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error ?? new Error('The storage of this app cannot be opened.'))
})

const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const database = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode)
      const request = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? new Error('The package could not be stored.'))
    })
  } finally {
    database.close()
  }
}

/** Where the files are kept; a test gives its own. */
export interface OwnFiles {
  readonly all: () => Promise<readonly Uint8Array[]>
  readonly put: (name: string, file: Uint8Array) => Promise<void>
  readonly remove: (name: string) => Promise<void>
}

export const ownFiles: OwnFiles = {
  all: () => run<Uint8Array[]>('readonly', (store) => store.getAll() as IDBRequest<Uint8Array[]>),
  put: async (name, file) => { await run('readwrite', (store) => store.put(file, name)) },
  remove: async (name) => { await run('readwrite', (store) => store.delete(name)) },
}
