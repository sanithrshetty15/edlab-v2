ALTER TABLE public.attendance_logs
    ADD COLUMN IF NOT EXISTS auto_closed boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS index_attendance_logs_auto_closed_member_cutoff
    ON public.attendance_logs (member_id, exit_time)
    WHERE auto_closed = true;
