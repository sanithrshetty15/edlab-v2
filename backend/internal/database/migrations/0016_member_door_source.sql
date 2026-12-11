ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS door_member_id bigint NULL UNIQUE REFERENCES public.door_members(id) ON DELETE SET NULL;
