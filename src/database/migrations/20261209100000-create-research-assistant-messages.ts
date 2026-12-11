import type { QueryInterface } from 'sequelize'
import type { MigrationFn } from 'umzug'

// One row per line of the research assistant conversation (text, a tool call, a question, an answer, results, an error).
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `create table research_assistant_messages (
        id uuid primary key,
        research_id uuid not null references research (id) on delete cascade,
        role text not null check (role in ('person', 'assistant')),
        type text not null check (type in ('text', 'tool_call', 'question', 'answer', 'results', 'error')),
        text text not null default '',
        tool_id text check (tool_id in ('find_sources')),
        tool_call_id uuid references research_assistant_messages (id) on delete cascade,
        status text check (status in ('awaiting_user', 'running', 'done', 'failed')),
        data jsonb,
        llm_run_id uuid,
        created_by uuid,
        created_at timestamptz not null default now()
      )`,
      { transaction },
    )
  })
}

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query('drop table research_assistant_messages', { transaction })
  })
}
