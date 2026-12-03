-- Additive migration: leave 001-003 and the existing research API intact.
create table gaia_ai_tasks (
  id uuid primary key,
  research_id uuid not null references research(id) on delete cascade,
  kind text not null,
  input jsonb not null,
  status text not null default 'queued' check (status in ('queued','submitted','succeeded','failed')),
  result jsonb,
  error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table gaia_ai_outbox (
  task_id uuid primary key references gaia_ai_tasks(id) on delete cascade,
  envelope jsonb not null,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz
);
-- One logical response per taskId, NOT messageId (AI replays use new messageIds).
create table gaia_ai_results (
  task_id uuid primary key,
  research_id uuid not null references research(id) on delete cascade,
  kind text not null,
  status text not null check (status in ('succeeded','failed')),
  payload jsonb not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now()
);
-- Early document/classification/evidence events can be stored before paper metadata.
create table gaia_ai_sources (
  research_id uuid not null references research(id) on delete cascade,
  paper_id uuid not null,
  metadata jsonb not null default '{}'::jsonb,
  document jsonb,
  classification jsonb,
  document_at timestamptz,
  classification_at timestamptz,
  primary key (research_id,paper_id)
);
create table gaia_ai_evidence (
  research_id uuid not null references research(id) on delete cascade,
  row_id uuid not null,
  paper_id uuid not null,
  data jsonb not null,
  accepted boolean not null default false,
  updated_at timestamptz not null,
  primary key (research_id,row_id)
);
create table gaia_ai_related_links (
  research_id uuid primary key references research(id) on delete cascade,
  generated_at timestamptz not null,
  data jsonb not null
);
create table gaia_ai_idempotency (
  user_id uuid not null references app_users(id) on delete cascade,
  request_key uuid not null,
  request_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key(user_id,request_key)
);
-- New tables use the existing migrator ownership/default privileges.
grant select, insert, update, delete on gaia_ai_tasks,gaia_ai_outbox,gaia_ai_results,gaia_ai_sources,gaia_ai_evidence,gaia_ai_related_links,gaia_ai_idempotency to gaia_app;
