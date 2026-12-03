import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { Inject, Injectable } from '@nestjs/common'
import { type ConfigType } from '@nestjs/config'
import { storageConfig } from '@/config'
import { type FileStorage, StorageFileNotFoundError } from './file-storage.interface'

@Injectable()
export class LocalFileStorage implements FileStorage {
  private readonly rootFolder: string

  constructor(@Inject(storageConfig.KEY) config: ConfigType<typeof storageConfig>) {
    this.rootFolder = resolve(config.localDir)
  }

  async save(key: string, content: Buffer): Promise<void> {
    const filePath = this.pathFor(key)
    await mkdir(dirname(filePath), { recursive: true })
    await writeFile(filePath, content)
  }

  async read(key: string): Promise<Buffer> {
    const filePath = this.pathFor(key)

    try {
      return await readFile(filePath)
    } catch (error) {
      if (isMissingFile(error)) throw new StorageFileNotFoundError(key)
      throw error
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true })
  }

  private pathFor(key: string): string {
    const filePath = resolve(this.rootFolder, key)

    if (!filePath.startsWith(this.rootFolder + sep)) {
      throw new Error(`Invalid storage key "${key}"`)
    }

    return filePath
  }
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}
