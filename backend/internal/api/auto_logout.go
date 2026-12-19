package api

import (
	"context"
	"time"

	"gorm.io/gorm"
)

const latestOpenAttendanceCondition = `attendance_logs.exit_time IS NULL AND attendance_logs.auto_closed = false AND NOT EXISTS (
	SELECT 1 FROM attendance_logs later
	WHERE later.member_id = attendance_logs.member_id
		AND (
			later.entry_time > attendance_logs.entry_time
			OR (later.entry_time = attendance_logs.entry_time AND later.id > attendance_logs.id)
		)
)`

func lastCutoff(now time.Time) time.Time {
	loc := appLocation()
	local := now.In(loc)
	cutoff := time.Date(local.Year(), local.Month(), local.Day(), 2, 0, 0, 0, loc)
	if cutoff.After(local) {
		cutoff = cutoff.AddDate(0, 0, -1)
	}
	return cutoff
}

func closeStaleSessionsForMemberDB(ctx context.Context, db *gorm.DB, now time.Time, memberID *int64) error {
	cutoff := lastCutoff(now)
	loc := appLocation()
	localCutoff := cutoff.In(loc)
	cutoffDate := time.Date(localCutoff.Year(), localCutoff.Month(), localCutoff.Day(), 0, 0, 0, 0, loc)

	statement := `
		INSERT INTO attendance_logs (
			member_id, entry_date, entry_time, exit_time, source, device_reference, created_by_id,
			created_at, updated_at, auto_closed
		)
		SELECT
			latest.member_id,
			?,
			?,
			?,
			latest.source,
			latest.device_reference,
			latest.created_by_id,
			?,
			?,
			true
		FROM (
			SELECT DISTINCT ON (member_id)
				id, member_id, entry_time, exit_time, source, device_reference, created_by_id
			FROM attendance_logs
			ORDER BY member_id, entry_time DESC, id DESC
		) latest
		WHERE latest.exit_time IS NULL
			AND latest.entry_time < ?
			AND NOT EXISTS (
				SELECT 1 FROM attendance_logs later
				WHERE later.member_id = latest.member_id
					AND (
						later.entry_time > latest.entry_time
						OR (later.entry_time = latest.entry_time AND later.id > latest.id)
					)
			)`
	args := []any{cutoffDate, cutoff, cutoff, now, now, cutoff}
	if memberID != nil {
		statement += "\n\t\t\tAND latest.member_id = ?"
		args = append(args, *memberID)
	}
	statement += "\n\t\tON CONFLICT DO NOTHING"
	return db.WithContext(ctx).Exec(statement, args...).Error
}

func (s *Server) closeStaleSessions(ctx context.Context, now time.Time) error {
	return closeStaleSessionsForMemberDB(ctx, s.DB, now, nil)
}

func (s *Server) closeStaleSessionsForMember(ctx context.Context, db *gorm.DB, now time.Time, memberID int64) error {
	return closeStaleSessionsForMemberDB(ctx, db, now, &memberID)
}

func (s *Server) autoCloseBeforeQueries(ctx context.Context) {
	if s == nil || s.DB == nil {
		return
	}
	s.runCloseStaleSessions(ctx, time.Now())
}

func (s *Server) runCloseStaleSessions(ctx context.Context, now time.Time) {
	if err := s.closeStaleSessions(ctx, now); err != nil && s.Log != nil {
		s.Log.Error("auto logout sweep failed", "error", err)
	}
}

func (s *Server) StartAutoCloseSessions(ctx context.Context) {
	s.runCloseStaleSessions(ctx, time.Now())
	go func() {
		ticker := time.NewTicker(5 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				s.runCloseStaleSessions(ctx, now)
			}
		}
	}()
}
