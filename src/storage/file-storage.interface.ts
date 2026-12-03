export const FILE_STORAGE = Symbol('FILE_STORAGE')

export interface FileStorage {
  save(key: string, content: Buffer): Promise<void>
  read(key: string): Promise<Buffer>
  remove(key: string): Promise<void>
}

export class StorageFileNotFoundError extends Error {
  constructor(key: string) {
    super(`No stored file for key "${key}"`)
    this.name = 'StorageFileNotFoundError'
  }
}
