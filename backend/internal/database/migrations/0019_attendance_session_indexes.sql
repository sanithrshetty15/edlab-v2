CREATE INDEX IF NOT EXISTS index_attendance_logs_member_entry_time_id
    ON public.attendance_logs (member_id, entry_time, id);

CREATE INDEX IF NOT EXISTS index_attendance_logs_member_exit_time
    ON public.attendance_logs (member_id, exit_time)
    WHERE exit_time IS NOT NULL;
