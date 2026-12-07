CREATE TABLE public.gaia_message_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gaia_message_outbox_pending_idx ON public.gaia_message_outbox(available_at,created_at) WHERE published_at IS NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gaia_message_outbox TO gaia_app;
