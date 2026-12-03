import { readFileSync } from 'node:fs'
import { z } from 'zod'

/** Independent of application-only config; used by runtime and one-off migration processes. */
export function databaseOptions(raw: NodeJS.ProcessEnv = process.env) {
  const env = z.object({
    NODE_ENV: z.enum(['production', 'development', 'test']).default('production'),
    DB_HOST: z.string().min(1), DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
    DB_USERNAME: z.string().min(1), DB_PASSWORD: z.string().min(1), DB_NAME: z.string().min(1),
    DB_POOL_MAX: z.coerce.number().int().min(2).max(20).default(10),
    DB_SSL_CA_PATH: z.string().optional(),
  }).parse(raw)
  if (env.NODE_ENV === 'production' && !env.DB_SSL_CA_PATH) throw Error('DB_SSL_CA_PATH is required in production')
  const ssl = env.DB_SSL_CA_PATH ? { ca: readFileSync(env.DB_SSL_CA_PATH, 'utf8'), rejectUnauthorized: true as const } : undefined
  return { dialect: 'postgres' as const, host: env.DB_HOST, port: env.DB_PORT, username: env.DB_USERNAME,
    password: env.DB_PASSWORD, database: env.DB_NAME, poolMax: env.DB_POOL_MAX, ssl }
}
