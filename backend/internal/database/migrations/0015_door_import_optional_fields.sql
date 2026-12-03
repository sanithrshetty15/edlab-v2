-- Door member imports may contain unnamed slots with no USN, year, or email.
-- Allow multiple blank USNs and keep the USN unique rule for named members only.

ALTER TABLE public.door_members DROP CONSTRAINT IF EXISTS door_members_usn_key;

DROP INDEX IF EXISTS public.index_door_members_on_usn_lower;

CREATE UNIQUE INDEX IF NOT EXISTS index_door_members_on_usn_lower
    ON public.door_members USING btree (LOWER(usn))
    WHERE usn <> '';
