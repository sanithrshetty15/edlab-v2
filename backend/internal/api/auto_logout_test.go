package api

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

func autoLogoutCreateOpenLog(t *testing.T, env *doorTestEnv, memberID int64, entry time.Time) models.AttendanceLog {
	t.Helper()
	log := models.AttendanceLog{
		MemberID:  memberID,
		EntryDate: entry,
		EntryTime: entry,
		Source:    "biometric",
	}
	if err := env.db.DB.Create(&log).Error; err != nil {
		t.Fatalf("create open attendance log: %v", err)
	}
	return log
}

func autoLogoutRows(t *testing.T, env *doorTestEnv, memberID int64) []models.AttendanceLog {
	t.Helper()
	var rows []models.AttendanceLog
	if err := env.db.DB.Where("member_id = ? AND auto_closed = ?", memberID, true).Order("id ASC").Find(&rows).Error; err != nil {
		t.Fatalf("load auto closed logs: %v", err)
	}
	return rows
}

func TestLastCutoff(t *testing.T) {
	loc := labHourLoc(t)
	cases := []struct {
		name string
		now  time.Time
		want time.Time
	}{
		{
			name: "after cutoff same day",
			now:  time.Date(2026, 11, 2, 3, 0, 0, 0, loc),
			want: time.Date(2026, 11, 2, 2, 0, 0, 0, loc),
		},
		{
			name: "before cutoff previous day",
			now:  time.Date(2026, 11, 2, 1, 30, 0, 0, loc),
			want: time.Date(2026, 11, 1, 2, 0, 0, 0, loc),
		},
		{
			name: "exactly at cutoff",
			now:  time.Date(2026, 11, 2, 2, 0, 0, 0, loc),
			want: time.Date(2026, 11, 2, 2, 0, 0, 0, loc),
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := lastCutoff(tc.now)
			if !got.Equal(tc.want) {
				t.Fatalf("lastCutoff(%s) = %s, want %s", tc.now, got, tc.want)
			}
		})
	}
}

func TestAutoLogoutClosesStaleSessionAt2AMWithZeroHours(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	name := labHourUnique("Auto Logout Member")
	memberID := labHourCreateMember(t, env, name, labHourUnique("AUTO"), 2)
	entry := time.Date(2026, 11, 1, 22, 0, 0, 0, loc)
	autoLogoutCreateOpenLog(t, env, memberID, entry)

	now := time.Date(2026, 11, 2, 3, 0, 0, 0, loc)
	if err := env.server.closeStaleSessions(context.Background(), now); err != nil {
		t.Fatalf("close stale sessions: %v", err)
	}

	rows := autoLogoutRows(t, env, memberID)
	if len(rows) != 1 {
		t.Fatalf("expected one auto close row, got %d", len(rows))
	}
	if rows[0].ExitTime == nil {
		t.Fatal("auto close row has no exit time")
	}
	if got := rows[0].ExitTime.Format("2006-01-02 15:04"); got != "2026-11-02 02:00" {
		t.Fatalf("auto close exit = %s, want 2026-11-02 02:00", got)
	}
	if !rows[0].AutoClosed {
		t.Fatal("auto close row must be marked auto_closed")
	}
	if rows[0].EntryTime != *rows[0].ExitTime {
		t.Fatalf("auto close row duration must be zero, entry=%s exit=%s", rows[0].EntryTime, *rows[0].ExitTime)
	}

	summaryRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", memberID), env.adminToken, "", nil)
	if summaryRecorder.Code != http.StatusOK {
		t.Fatalf("summary status = %d body = %s", summaryRecorder.Code, summaryRecorder.Body.String())
	}
	summaryResult := authTestDecode[map[string]any](t, summaryRecorder)
	sum := summaryResult["summary"].(map[string]any)
	if sum["AllTimeSeconds"] != float64(0) {
		t.Fatalf("auto closed session must credit 0 seconds, got %v", sum["AllTimeSeconds"])
	}

	listRecorder := env.request(t, http.MethodGet, "/api/v1/members-management?academic_year=2&search="+url.QueryEscape(name), env.adminToken, "", nil)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("list status = %d body = %s", listRecorder.Code, listRecorder.Body.String())
	}
	listResult := authTestDecode[map[string]any](t, listRecorder)
	members := listResult["members"].([]any)
	if len(members) != 1 {
		t.Fatalf("expected one member, got %d", len(members))
	}
	if listed := members[0].(map[string]any); listed["total_seconds"] != float64(0) {
		t.Fatalf("members total_seconds must be 0, got %v", listed["total_seconds"])
	}

	exportRecorder := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2", env.adminToken, "", nil)
	if exportRecorder.Code != http.StatusOK {
		t.Fatalf("export status = %d body = %s", exportRecorder.Code, exportRecorder.Body.String())
	}
	exportResult := authTestDecode[map[string]any](t, exportRecorder)
	rowsExport := exportResult["rows"].([]any)
	found := false
	for _, item := range rowsExport {
		row := item.(map[string]any)
		if row["name"] == name {
			found = true
			if row["total_seconds"] != float64(0) {
				t.Fatalf("export total_seconds must be 0, got %v", row["total_seconds"])
			}
		}
	}
	if !found {
		t.Fatalf("export row for %q not found", name)
	}

	liveRecorder := env.request(t, http.MethodGet, "/api/v1/attendance-terminals/live?limit=50", env.adminToken, "", nil)
	if liveRecorder.Code != http.StatusOK {
		t.Fatalf("live feed status = %d body = %s", liveRecorder.Code, liveRecorder.Body.String())
	}
	liveResult := authTestDecode[map[string]any](t, liveRecorder)
	foundAuto := false
	for _, item := range liveResult["events"].([]any) {
		event := item.(map[string]any)
		if event["outcome"] != attendanceOutcomeAutoLogout {
			continue
		}
		memberData, _ := event["member"].(map[string]any)
		if memberData == nil || memberData["name"] != name {
			continue
		}
		foundAuto = true
		occurred, ok := event["occurred_at"].(string)
		if !ok || len(occurred) < 16 || occurred[11:16] != "02:00" {
			t.Fatalf("auto logout occurred_at = %v, want 02:00", event["occurred_at"])
		}
	}
	if !foundAuto {
		t.Fatal("live feed must include the auto logout row")
	}
}

func TestAutoLogoutLeavesRecentSessionOpen(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	memberID := labHourCreateMember(t, env, labHourUnique("Recent Member"), labHourUnique("AUTO"), 2)
	entry := time.Date(2026, 11, 2, 1, 0, 0, 0, loc)
	autoLogoutCreateOpenLog(t, env, memberID, entry)

	now := time.Date(2026, 11, 2, 1, 30, 0, 0, loc)
	if err := env.server.closeStaleSessions(context.Background(), now); err != nil {
		t.Fatalf("close stale sessions: %v", err)
	}
	if rows := autoLogoutRows(t, env, memberID); len(rows) != 0 {
		t.Fatalf("expected no auto close rows, got %d", len(rows))
	}
}

func TestAutoLogoutIsIdempotent(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	memberID := labHourCreateMember(t, env, labHourUnique("Idempotent Member"), labHourUnique("AUTO"), 2)
	autoLogoutCreateOpenLog(t, env, memberID, time.Date(2026, 11, 1, 22, 0, 0, 0, loc))
	now := time.Date(2026, 11, 2, 3, 0, 0, 0, loc)

	if err := env.server.closeStaleSessions(context.Background(), now); err != nil {
		t.Fatalf("first close stale sessions: %v", err)
	}
	if err := env.server.closeStaleSessions(context.Background(), now); err != nil {
		t.Fatalf("second close stale sessions: %v", err)
	}
	if rows := autoLogoutRows(t, env, memberID); len(rows) != 1 {
		t.Fatalf("expected one auto close row after two runs, got %d", len(rows))
	}
}

func TestAutoLogoutNormalPairUnaffected(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	name := labHourUnique("Normal Pair Member")
	memberID := labHourCreateMember(t, env, name, labHourUnique("AUTO"), 2)
	labHourCreateAttendanceLog(t, env, memberID, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 11, 0, 0, 0, loc))

	now := time.Date(2026, 11, 2, 3, 0, 0, 0, loc)
	if err := env.server.closeStaleSessions(context.Background(), now); err != nil {
		t.Fatalf("close stale sessions: %v", err)
	}
	if rows := autoLogoutRows(t, env, memberID); len(rows) != 0 {
		t.Fatalf("normal pair must not be auto closed, got %d rows", len(rows))
	}

	summaryRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", memberID), env.adminToken, "", nil)
	if summaryRecorder.Code != http.StatusOK {
		t.Fatalf("summary status = %d body = %s", summaryRecorder.Code, summaryRecorder.Body.String())
	}
	summaryResult := authTestDecode[map[string]any](t, summaryRecorder)
	if got := summaryResult["summary"].(map[string]any)["AllTimeSeconds"]; got != float64(3600) {
		t.Fatalf("normal pair must credit 3600 seconds, got %v", got)
	}

	listRecorder := env.request(t, http.MethodGet, "/api/v1/members-management?academic_year=2&search="+url.QueryEscape(name), env.adminToken, "", nil)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("list status = %d body = %s", listRecorder.Code, listRecorder.Body.String())
	}
	listResult := authTestDecode[map[string]any](t, listRecorder)
	if listed := listResult["members"].([]any)[0].(map[string]any); listed["total_seconds"] != float64(3600) {
		t.Fatalf("normal pair total_seconds must be 3600, got %v", listed["total_seconds"])
	}
}

func TestAutoLogoutScanAfterCloseCreatesEntry(t *testing.T) {
	env := newDoorTestEnv(t)
	memberID := labHourCreateMember(t, env, labHourUnique("Scan After Close"), labHourUnique("AUTO"), 2)
	now := time.Now()
	cutoff := lastCutoff(now)
	staleEntry := cutoff.Add(-24 * time.Hour)
	autoLogoutCreateOpenLog(t, env, memberID, staleEntry)

	suffix := time.Now().UnixNano()
	terminalKey := fmt.Sprintf("auto-logout-terminal-key-%d", suffix)
	device := models.DeviceRegistration{
		DeviceUID:    fmt.Sprintf("auto-logout-terminal-%d", suffix),
		Name:         "Auto logout test terminal",
		DeviceType:   attendanceDeviceType,
		APIKeyDigest: hashDeviceAPIKey(terminalKey),
		Status:       deviceStatusActive,
	}
	if err := env.db.DB.Create(&device).Error; err != nil {
		t.Fatalf("create attendance device: %v", err)
	}
	t.Cleanup(func() {
		env.db.DB.Where("device_registration_id = ?", device.ID).Delete(&models.DeviceEvent{})
		env.db.DB.Where("device_registration_id = ?", device.ID).Delete(&models.BiometricEnrollment{})
		env.db.DB.Delete(&models.DeviceRegistration{}, device.ID)
	})
	var member models.Member
	if err := env.db.DB.First(&member, memberID).Error; err != nil {
		t.Fatalf("load member: %v", err)
	}
	slot := 7
	readerKey := attendanceReaderKey
	enrollment := models.BiometricEnrollment{
		MemberID:             memberID,
		DeviceRegistrationID: device.ID,
		DeviceUserID:         member.LoginID,
		FingerprintSlot:      &slot,
		ReaderKey:            &readerKey,
		Status:               "enrolled",
	}
	if err := env.db.DB.Create(&enrollment).Error; err != nil {
		t.Fatalf("create enrollment: %v", err)
	}

	recorder := env.request(t, http.MethodPost, "/api/v1/attendance-terminal/attendance", "", terminalKey, map[string]any{
		"idempotency_key":  fmt.Sprintf("auto-logout-scan-%d", suffix),
		"fingerprint_slot": slot,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("scan status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[attendanceScanResponse](t, recorder)
	if result.Outcome != attendanceOutcomeEntry {
		t.Fatalf("scan after auto close outcome = %q, want entry", result.Outcome)
	}
	if rows := autoLogoutRows(t, env, memberID); len(rows) != 1 {
		t.Fatalf("expected one auto close row before the scan entry, got %d", len(rows))
	}
}
