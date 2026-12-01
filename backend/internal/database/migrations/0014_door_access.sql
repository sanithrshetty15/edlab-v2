-- Door access control tables.
--

CREATE TABLE IF NOT EXISTS public.door_members (
    id bigserial PRIMARY KEY,
    slot integer NOT NULL UNIQUE,
    name character varying NOT NULL,
    usn character varying NOT NULL UNIQUE,
    year integer,
    email character varying NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    status character varying NOT NULL DEFAULT 'pending_enrollment',
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS index_door_members_on_usn_lower
    ON public.door_members USING btree (LOWER(usn));

CREATE INDEX IF NOT EXISTS index_door_members_on_status
    ON public.door_members USING btree (status);

CREATE INDEX IF NOT EXISTS index_door_members_on_is_active
    ON public.door_members USING btree (is_active);

CREATE TABLE IF NOT EXISTS public.door_access_logs (
    id bigserial PRIMARY KEY,
    member_id bigint REFERENCES public.door_members(id) ON DELETE SET NULL,
    slot integer NOT NULL,
    name_snapshot character varying NOT NULL,
    usn_snapshot character varying NOT NULL,
    occurred_at timestamp with time zone NOT NULL,
    received_at timestamp with time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    idempotency_key character varying NOT NULL UNIQUE,
    device_id bigint NOT NULL,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS index_door_access_logs_on_occurred_at_desc
    ON public.door_access_logs USING btree (occurred_at DESC);

CREATE TABLE IF NOT EXISTS public.door_enrollment_sessions (
    id bigserial PRIMARY KEY,
    session_uid character varying(64) NOT NULL UNIQUE,
    member_id bigint NOT NULL,
    device_registration_id bigint NOT NULL,
    operation character varying(24) NOT NULL DEFAULT 'enroll',
    status character varying(32) NOT NULL DEFAULT 'pending',
    fingerprint_slot integer,
    reader_key character varying(32),
    device_user_id character varying,
    attempts integer NOT NULL DEFAULT 0,
    error_code character varying,
    error_message text,
    cleanup_required boolean NOT NULL DEFAULT false,
    cleanup_completed_at timestamp without time zone,
    is_active boolean NOT NULL DEFAULT true,
    claimed_at timestamp without time zone,
    claimed_by_device_id bigint,
    expires_at timestamp without time zone,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS index_door_enrollment_sessions_on_session_uid
    ON public.door_enrollment_sessions USING btree (session_uid);

CREATE INDEX IF NOT EXISTS index_door_enrollment_sessions_on_member_id
    ON public.door_enrollment_sessions USING btree (member_id);

CREATE INDEX IF NOT EXISTS index_door_enrollment_sessions_on_device_status
    ON public.door_enrollment_sessions USING btree (device_registration_id, status);

CREATE UNIQUE INDEX IF NOT EXISTS index_door_enrollment_sessions_active_member
    ON public.door_enrollment_sessions USING btree (device_registration_id, member_id)
    WHERE is_active = true;

CREATE UNIQUE INDEX IF NOT EXISTS index_door_enrollment_sessions_pending_cleanup
    ON public.door_enrollment_sessions USING btree (device_registration_id)
    WHERE cleanup_required = true AND cleanup_completed_at IS NULL;

CREATE TABLE IF NOT EXISTS public.door_blocked_slots (
    slot integer NOT NULL UNIQUE
);

CREATE UNIQUE INDEX IF NOT exists index_door_blocked_slots_on_slot
    on public.door_blocked_slots USING btree (slot);