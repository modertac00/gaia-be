import { Pool } from 'pg'
import { databaseOptions } from '../src/config/database-options'
/** Separate process only. Never imported by the running Nest application. */
export function createPool() {
  const db = databaseOptions()
  return new Pool({ host: db.host, port: db.port, user: db.username, password: db.password,
    database: db.database, ssl: db.ssl, max: 2, connectionTimeoutMillis: 10000, statement_timeout: 120000 })
}
