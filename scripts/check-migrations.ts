/** Read-only plan. The migrator rechecks this plan under an advisory lock. */
import { createPool } from './db'
import { loadMigrations, validatePlan } from './migration-utils'
import { readMigrationState } from './migration-db'

async function main(): Promise<void> {
  const pool = createPool()
  try {
    const manifest = await loadMigrations()
    const state = await readMigrationState(pool)
    const plan = validatePlan(manifest, state.applied, state.ledger, state.tables)
    if (plan.pending.some(m=>m.filename==='005_websocket_domain.sql') && state.tables.includes('research')) {
      const {rows}=await pool.query('SELECT EXISTS(SELECT 1 FROM public.research) AS has_data')
      if(rows[0].has_data) throw Error('Nonempty legacy research requires approved data migration before 005')
    }
    console.log(JSON.stringify({ status: 'pass', pending: plan.pending.length, applied: plan.applied, ledger: plan.ledger }))
    if (plan.pending.length) process.exitCode = 10
  } finally {
    await pool.end()
  }
}
main().catch(error => {
  console.error('GAIA_MIGRATION_PLAN_FAILED:', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
