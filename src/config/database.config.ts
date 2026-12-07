import { registerAs } from '@nestjs/config'
import { databaseOptions } from './database-options'
export const DATABASE_CONFIG_KEY = 'database'
export const databaseConfig = registerAs(DATABASE_CONFIG_KEY, () => databaseOptions())
export type DatabaseConfig = ReturnType<typeof databaseConfig>
