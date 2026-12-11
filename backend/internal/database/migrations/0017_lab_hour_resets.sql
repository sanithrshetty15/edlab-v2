CREATE TABLE IF NOT EXISTS public.lab_hour_resets (
    id bigserial PRIMARY KEY,
    member_id bigint NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    reset_at timestamptz NOT NULL,
    reset_by_id bigint NULL REFERENCES public.users(id) ON DELETE SET NULL,
    previous_total_seconds bigint NOT NULL DEFAULT 0,
    note text NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS index_lab_hour_resets_on_member_id_reset_at
    ON public.lab_hour_resets (member_id, reset_at DESC);
