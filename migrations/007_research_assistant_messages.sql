CREATE TABLE public.research_assistant_messages (
  id uuid PRIMARY KEY,
  research_id uuid NOT NULL REFERENCES public.research(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('person', 'assistant')),
  type text NOT NULL CHECK (type IN ('text', 'tool_call', 'question', 'answer', 'results', 'error')),
  text text NOT NULL DEFAULT '',
  tool_id text CHECK (tool_id IN ('find_sources')),
  tool_call_id uuid REFERENCES public.research_assistant_messages(id) ON DELETE CASCADE,
  status text CHECK (status IN ('awaiting_user', 'running', 'done', 'failed')),
  data jsonb,
  llm_run_id uuid,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.research_assistant_messages TO gaia_app;
