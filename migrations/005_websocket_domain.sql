-- WebSocket model schema; historical 001-004 remain immutable.

-- A nonempty legacy domain requires an approved data/identity mapping. Never guess or silently reset.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM public.research) THEN
    RAISE EXCEPTION 'Legacy research data exists: approved data/identity migration required before 005';
  END IF;
  IF to_regclass('public.sequelize_meta') IS NOT NULL THEN
    RAISE EXCEPTION 'Unreconciled Sequelize migration history: DBA review required';
  END IF;
END $$;

CREATE SEQUENCE public.research_doc_key_seq;

ALTER TABLE public.research ALTER COLUMN topic DROP NOT NULL, ALTER COLUMN status SET DEFAULT 'draft';

ALTER TABLE public.research ADD COLUMN doc_key text NOT NULL DEFAULT ('D-' || nextval('public.research_doc_key_seq'));

ALTER TABLE public.research ADD COLUMN description text;

ALTER TABLE public.research ADD COLUMN citation_style text NOT NULL;

ALTER TABLE public.research ADD COLUMN pub_year_from integer NOT NULL;

ALTER TABLE public.research ADD COLUMN pub_year_to integer NOT NULL;

ALTER TABLE public.research ADD COLUMN min_sources integer NOT NULL;

ALTER TABLE public.research ADD COLUMN verified_source_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN related_links_generated_at timestamptz;

ALTER TABLE public.research ADD COLUMN created_by uuid NOT NULL;

ALTER TABLE public.research ADD COLUMN approved_by_user_id uuid;

ALTER TABLE public.research ADD COLUMN identified integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN duplicates integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN screened integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN excluded integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN full_text integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN included integer NOT NULL DEFAULT 0;

ALTER TABLE public.research ADD COLUMN clarification jsonb;

ALTER SEQUENCE public.research_doc_key_seq OWNED BY public.research.doc_key;

ALTER TABLE public.research ADD CONSTRAINT research_doc_key_unique UNIQUE(doc_key);

ALTER TABLE public.research ADD CONSTRAINT research_pub_year_order_check CHECK(pub_year_from <= pub_year_to);

ALTER TABLE public.research ADD CONSTRAINT research_min_sources_check CHECK(min_sources >= 1);

CREATE TABLE public.llm_runs (
  id uuid PRIMARY KEY NOT NULL,
  research_id uuid NOT NULL,
  tool text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  error jsonb,
  output jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE public.activity_events (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  tool text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  target_label text,
  actor_type text NOT NULL,
  actor_user_id uuid,
  run_id uuid,
  result text NOT NULL,
  reason text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.audit_findings (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  type text NOT NULL,
  detail text NOT NULL,
  severity text NOT NULL,
  run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_clarifications (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  status text NOT NULL,
  brief jsonb NOT NULL,
  suggested_question jsonb,
  questions jsonb,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.evidence_consensus_syntheses (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL UNIQUE,
  run_id uuid,
  verdict text NOT NULL,
  supporting integer NOT NULL DEFAULT 0,
  mixed integer NOT NULL DEFAULT 0,
  contradicting integer NOT NULL DEFAULT 0,
  generated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.evidence_rows (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  source_id uuid,
  run_id uuid,
  study text NOT NULL,
  locator text,
  method text,
  sample text,
  reported_effect text,
  origin text NOT NULL,
  review text NOT NULL,
  status text NOT NULL,
  failure_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.exports (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  format text NOT NULL,
  style text NOT NULL,
  scope text NOT NULL,
  status text NOT NULL,
  blockers jsonb,
  file_key text,
  expires_at timestamptz,
  requested_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_note_ai_proposals (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  note_id uuid NOT NULL,
  run_id uuid,
  content_json jsonb NOT NULL,
  status text NOT NULL,
  resolved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_note_chats (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  note_id uuid NOT NULL,
  role text NOT NULL,
  message text NOT NULL,
  attachments jsonb,
  metadata jsonb,
  llm_run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_note (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  version integer NOT NULL,
  content jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_reading_list (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  source_id uuid NOT NULL,
  rank integer NOT NULL,
  reason text NOT NULL,
  title text NOT NULL,
  authors jsonb NOT NULL DEFAULT '[]'::jsonb,
  year integer,
  venue text,
  doi text,
  paper_url text,
  cited_by_count integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.source_links (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  from_source_id uuid NOT NULL,
  to_source_id uuid NOT NULL,
  kind text NOT NULL,
  weight numeric NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_supervisors (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.research_links (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  target_type text NOT NULL,
  target_id uuid NOT NULL,
  label text NOT NULL,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.source_chats (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  source_id uuid NOT NULL,
  role text NOT NULL,
  message text NOT NULL,
  attachments jsonb,
  metadata jsonb,
  user_id uuid,
  llm_run_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.source_classification_history (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  source_id uuid NOT NULL,
  from_class text,
  to_class text NOT NULL,
  reason text,
  changed_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.source_screening (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  source_id uuid NOT NULL,
  stage text NOT NULL,
  exclusion_reason text,
  decided_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.source (
  id uuid PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL,
  marker integer NOT NULL,
  title text NOT NULL,
  authors jsonb NOT NULL DEFAULT '[]'::jsonb,
  venue text,
  publication_year integer,
  doi text,
  url text,
  tier text,
  cited_by_count integer NOT NULL DEFAULT 0,
  content_summarization text,
  classification_type text,
  classified_by uuid,
  is_verified boolean NOT NULL DEFAULT false,
  verified_by uuid,
  verified_at timestamptz,
  resolution text NOT NULL DEFAULT 'pending',
  included_in_research boolean NOT NULL DEFAULT true,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.llm_runs ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.activity_events ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.audit_findings ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.evidence_consensus_syntheses ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.evidence_rows ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.evidence_rows ADD FOREIGN KEY (source_id) REFERENCES public.source(id) ON DELETE CASCADE;

ALTER TABLE public.exports ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.research_note_ai_proposals ADD FOREIGN KEY (note_id) REFERENCES public.research_note(id) ON DELETE CASCADE;

ALTER TABLE public.research_note_chats ADD FOREIGN KEY (note_id) REFERENCES public.research_note(id) ON DELETE CASCADE;

ALTER TABLE public.research_note ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.research_reading_list ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.source_links ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.source_links ADD FOREIGN KEY (from_source_id) REFERENCES public.source(id) ON DELETE CASCADE;

ALTER TABLE public.source_links ADD FOREIGN KEY (to_source_id) REFERENCES public.source(id) ON DELETE CASCADE;

ALTER TABLE public.research_supervisors ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.research_links ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.source_chats ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.source_chats ADD FOREIGN KEY (source_id) REFERENCES public.source(id) ON DELETE CASCADE;

ALTER TABLE public.source_classification_history ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.source_classification_history ADD FOREIGN KEY (source_id) REFERENCES public.source(id) ON DELETE CASCADE;

ALTER TABLE public.source_screening ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

ALTER TABLE public.source_screening ADD FOREIGN KEY (source_id) REFERENCES public.source(id) ON DELETE CASCADE;

ALTER TABLE public.source ADD FOREIGN KEY (research_id) REFERENCES public.research(id) ON DELETE CASCADE;

CREATE INDEX llm_runs_research_id_idx ON public.llm_runs(research_id);

CREATE INDEX activity_events_research_id_idx ON public.activity_events(research_id);

CREATE INDEX audit_findings_research_id_idx ON public.audit_findings(research_id);

CREATE INDEX evidence_consensus_syntheses_research_id_idx ON public.evidence_consensus_syntheses(research_id);

CREATE INDEX evidence_rows_research_id_idx ON public.evidence_rows(research_id);

CREATE INDEX exports_research_id_idx ON public.exports(research_id);

CREATE INDEX research_note_research_id_idx ON public.research_note(research_id);

CREATE INDEX research_reading_list_research_id_idx ON public.research_reading_list(research_id);

CREATE INDEX source_links_research_id_idx ON public.source_links(research_id);

CREATE INDEX research_supervisors_research_id_idx ON public.research_supervisors(research_id);

CREATE INDEX research_links_research_id_idx ON public.research_links(research_id);

CREATE INDEX source_chats_research_id_idx ON public.source_chats(research_id);

CREATE INDEX source_classification_history_research_id_idx ON public.source_classification_history(research_id);

CREATE INDEX source_screening_research_id_idx ON public.source_screening(research_id);

CREATE INDEX source_research_id_idx ON public.source(research_id);

CREATE UNIQUE INDEX research_supervisors_membership_uq ON public.research_supervisors(research_id,user_id);

CREATE UNIQUE INDEX source_research_marker_uq ON public.source(research_id,marker);

CREATE UNIQUE INDEX reading_list_membership_uq ON public.research_reading_list(research_id,source_id);

CREATE UNIQUE INDEX research_note_version_uq ON public.research_note(research_id,version);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.llm_runs, public.activity_events, public.audit_findings, public.research_clarifications, public.evidence_consensus_syntheses, public.evidence_rows, public.exports, public.research_note_ai_proposals, public.research_note_chats, public.research_note, public.research_reading_list, public.source_links, public.research_supervisors, public.research, public.research_links, public.source_chats, public.source_classification_history, public.source_screening, public.source TO gaia_app;

GRANT USAGE, SELECT ON SEQUENCE public.research_doc_key_seq TO gaia_app;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.schema_migrations FROM gaia_app;
