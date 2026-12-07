import { createPool } from './db'
import { DOMAIN_SCHEMA } from './domain-schema'
import { loadMigrations, validatePlan } from './migration-utils'
import { readMigrationState } from './migration-db'
async function main() {
  const role=process.env.DB_VERIFICATION_ROLE, stage=process.env.DB_VERIFICATION_STAGE||'pre'
  if (!['app','migrator'].includes(role||'') || !['pre','post'].includes(stage)) throw Error('Invalid verification mode')
  const pool=createPool()
  try {
    const {rows:[v]}=await pool.query(`SELECT current_user AS username,current_database() AS db,
      has_schema_privilege(current_user,'public','USAGE') AS can_use,
      has_schema_privilege(current_user,'public','CREATE') AS can_create,
      (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS ssl,
      EXISTS(SELECT 1 FROM pg_extension WHERE extname='pgcrypto') AS pgcrypto`)
    if(v.username!==(role==='app'?'gaia_app':'gaia_migrator')||v.db!=='gaia'||!v.can_use||v.can_create!==(role==='migrator')||!v.pgcrypto) throw Error('Database role/privilege mismatch')
    if(process.env.NODE_ENV==='production'&&!v.ssl) throw Error('TLS required')
    if(stage==='post') {
      const state=await readMigrationState(pool)
      if(validatePlan(await loadMigrations(),state.applied,state.ledger,state.tables).pending.length) throw Error('Pending migrations')
      for(const [table,columns] of Object.entries({...DOMAIN_SCHEMA,gaia_message_outbox:['id','task_id','payload','attempts','available_at','published_at','created_at']})) {
        const {rows}=await pool.query('SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2',['public',table])
        for(const col of columns) if(!rows.some(r=>r.column_name===col)) throw Error(`Missing ${table}.${col}`)
        if(role==='app') {
          const {rows:[rights]}=await pool.query(`SELECT (has_table_privilege(current_user,$1,'SELECT') AND has_table_privilege(current_user,$1,'INSERT') AND has_table_privilege(current_user,$1,'UPDATE') AND has_table_privilege(current_user,$1,'DELETE')) AS dml`,['public.'+table])
          if(!rights.dml) throw Error(`Missing DML rights: ${table}`)
        }
      }
      if(role==='app') {
        const {rows:[rights]}=await pool.query(`SELECT has_table_privilege(current_user,'public.schema_migrations','INSERT,UPDATE,DELETE,TRUNCATE') AS can_write`)
        if(rights.can_write) throw Error('Runtime may not modify ledger')
      }
    }
    console.log(JSON.stringify({status:'pass',role,stage}))
  } finally {await pool.end()}
}
main().catch(e=>{console.error('GAIA_DB_VERIFY_FAILED:',e.message);process.exitCode=1})
