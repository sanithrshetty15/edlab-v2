package api

import (
	"fmt"
	"net/http"
	"net/url"
	"sync/atomic"
	"testing"
	"time"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

var labHourTestSeq int64

func labHourLoc(t *testing.T) *time.Location {
	t.Helper()
	loc, err := time.LoadLocation("Asia/Kolkata")
	if err != nil {
		t.Fatalf("load timezone: %v", err)
	}
	return loc
}

func labHourStrPtr(s string) *string {
	return &s
}

func labHourUnique(prefix string) string {
	return fmt.Sprintf("%s-%d-%d", prefix, time.Now().UnixNano(), atomic.AddInt64(&labHourTestSeq, 1))
}

func labHourCreateMember(t *testing.T, env *doorTestEnv, name, usn string, year int) int64 {
	t.Helper()
	unique := labHourUnique("lab-hour")
	user := models.User{
		Email:  unique + "@example.com",
		Role:   "member",
		Active: true,
	}
	if err := env.db.DB.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	member := models.Member{
		UserID:       user.ID,
		Name:         name,
		USN:          labHourStrPtr(usn),
		LoginID:      unique,
		AcademicYear: year,
		Branch:       "CSE",
		Section:      labHourStrPtr("A"),
		Email:        user.Email,
		Status:       "active",
	}
	if err := env.db.DB.Create(&member).Error; err != nil {
		t.Fatalf("create member: %v", err)
	}
	t.Cleanup(func() {
		env.db.DB.Where("member_id = ?", member.ID).Delete(&models.AttendanceLog{})
		env.db.DB.Where("member_id = ?", member.ID).Delete(&models.LabHourReset{})
		env.db.DB.Where("id = ?", member.ID).Delete(&models.Member{})
		env.db.DB.Where("id = ?", user.ID).Delete(&models.User{})
	})
	return member.ID
}

func labHourCreateAttendanceLog(t *testing.T, env *doorTestEnv, memberID int64, entry, exit time.Time) {
	t.Helper()
	log := models.AttendanceLog{
		MemberID:  memberID,
		EntryDate: entry,
		EntryTime: entry,
		ExitTime:  &exit,
		Source:    "manual",
	}
	if err := env.db.DB.Create(&log).Error; err != nil {
		t.Fatalf("create attendance log: %v", err)
	}
}

func labHourInsertReset(t *testing.T, env *doorTestEnv, memberID int64, resetAt time.Time, prevSeconds int64) {
	t.Helper()
	resetBy := int64(1)
	reset := models.LabHourReset{
		MemberID:             memberID,
		ResetAt:              resetAt,
		ResetByID:            &resetBy,
		PreviousTotalSeconds: prevSeconds,
		Note:                 labHourStrPtr("test reset"),
	}
	if err := env.db.DB.Create(&reset).Error; err != nil {
		t.Fatalf("create reset: %v", err)
	}
}

func labHourResetCountForMembers(t *testing.T, env *doorTestEnv, memberIDs []int64) int64 {
	t.Helper()
	var count int64
	if err := env.db.DB.Model(&models.LabHourReset{}).Where("member_id IN ?", memberIDs).Count(&count).Error; err != nil {
		t.Fatalf("count resets: %v", err)
	}
	return count
}

func labHourAttendanceCountForMembers(t *testing.T, env *doorTestEnv, memberIDs []int64) int64 {
	t.Helper()
	var count int64
	if err := env.db.DB.Model(&models.AttendanceLog{}).Where("member_id IN ?", memberIDs).Count(&count).Error; err != nil {
		t.Fatalf("count attendance logs: %v", err)
	}
	return count
}

func TestLabHourResetCreatesOneRowPerMember(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	m1 := labHourCreateMember(t, env, "Reset Member One", labHourUnique("LABH"), 2)
	m2 := labHourCreateMember(t, env, "Reset Member Two", labHourUnique("LABH"), 2)
	labHourCreateAttendanceLog(t, env, m1, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 12, 0, 0, 0, loc))
	labHourCreateAttendanceLog(t, env, m2, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 11, 0, 0, 0, loc))

	memberIDs := []int64{m1, m2}
	beforeLogs := labHourAttendanceCountForMembers(t, env, memberIDs)
	if got := labHourResetCountForMembers(t, env, memberIDs); got != 0 {
		t.Fatalf("expected no resets before reset, got %d", got)
	}

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.adminToken, "", map[string]any{
		"academic_year": 2,
		"member_ids":    memberIDs,
		"confirm_text":  "RESET",
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	if result["affected"] != float64(2) {
		t.Fatalf("expected affected 2, got %v", result["affected"])
	}
	if got := labHourResetCountForMembers(t, env, memberIDs); got != 2 {
		t.Fatalf("expected one reset row per member, got %d", got)
	}
	if got := labHourAttendanceCountForMembers(t, env, memberIDs); got != beforeLogs {
		t.Fatalf("attendance_logs must not change, got %d", got)
	}
}

func TestLabHourResetRejectsWrongConfirm(t *testing.T) {
	env := newDoorTestEnv(t)
	m := labHourCreateMember(t, env, "Confirm Member", labHourUnique("LABH"), 2)
	memberIDs := []int64{m}

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.adminToken, "", map[string]any{
		"academic_year": 2,
		"member_ids":    memberIDs,
		"confirm_text":  "WRONG",
	})
	if recorder.Code != http.StatusUnprocessableEntity {
		t.Fatalf("wrong confirm status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	if got := labHourResetCountForMembers(t, env, memberIDs); got != 0 {
		t.Fatalf("wrong confirm must not insert reset rows, got %d", got)
	}
}

func TestLabHourResetRejectsNonAdmin(t *testing.T) {
	env := newDoorTestEnv(t)
	m := labHourCreateMember(t, env, "Non Admin Member", labHourUnique("LABH"), 2)
	memberIDs := []int64{m}

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.memberToken, "", map[string]any{
		"academic_year": 2,
		"member_ids":    memberIDs,
		"confirm_text":  "RESET",
	})
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("non-admin reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	if got := labHourResetCountForMembers(t, env, memberIDs); got != 0 {
		t.Fatalf("non-admin reset must not insert reset rows, got %d", got)
	}
}

func TestLabHourResetDryRunReturnsCountOnly(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	m := labHourCreateMember(t, env, "Dry Run Member", labHourUnique("LABH"), 2)
	memberIDs := []int64{m}
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 11, 0, 0, 0, loc))

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.adminToken, "", map[string]any{
		"academic_year": 2,
		"member_ids":    memberIDs,
		"confirm_text":  "RESET",
		"dry_run":       true,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("dry run status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	if result["affected"] != float64(1) {
		t.Fatalf("expected dry run affected 1, got %v", result["affected"])
	}
	if result["dry_run"] != true {
		t.Fatalf("expected dry_run true, got %v", result["dry_run"])
	}
	if got := labHourResetCountForMembers(t, env, memberIDs); got != 0 {
		t.Fatalf("dry run must not insert reset rows, got %d", got)
	}
}

func TestLabHourSummaryClipsAtReset(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	m := labHourCreateMember(t, env, labHourUnique("Spanning Member"), labHourUnique("LABH"), 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 14, 0, 0, 0, loc))
	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 12, 0, 0, 0, loc), 14400)

	recorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("summary status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	summary := result["summary"].(map[string]any)
	if summary["AllTimeSeconds"] != float64(7200) {
		t.Fatalf("expected only post-reset hours 7200, got %v", summary["AllTimeSeconds"])
	}
	if result["reset_at"] == nil {
		t.Fatal("reset_at should be present in response")
	}
}

func TestLabHourSummaryUsesLatestReset(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	m := labHourCreateMember(t, env, labHourUnique("Latest Reset Member"), labHourUnique("LABH"), 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 14, 0, 0, 0, loc))

	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 11, 0, 0, 0, loc), 14400)
	recorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("first reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	first := authTestDecode[map[string]any](t, recorder)
	if first["summary"].(map[string]any)["AllTimeSeconds"] != float64(10800) {
		t.Fatalf("first reset expected 10800, got %v", first["summary"].(map[string]any)["AllTimeSeconds"])
	}

	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 13, 0, 0, 0, loc), 10800)
	recorder = env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("second reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	second := authTestDecode[map[string]any](t, recorder)
	if second["summary"].(map[string]any)["AllTimeSeconds"] != float64(3600) {
		t.Fatalf("latest reset expected 3600, got %v", second["summary"].(map[string]any)["AllTimeSeconds"])
	}
}

func TestLabHourListTotalSecondsMatchesSummary(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	name := labHourUnique("List Match Member")
	m := labHourCreateMember(t, env, name, labHourUnique("LABH"), 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 12, 30, 0, 0, loc))
	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 11, 0, 0, 0, loc), 9000)

	listRecorder := env.request(t, http.MethodGet, "/api/v1/members-management?academic_year=2&search="+url.QueryEscape(name), env.adminToken, "", nil)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("list status = %d body = %s", listRecorder.Code, listRecorder.Body.String())
	}
	listResult := authTestDecode[map[string]any](t, listRecorder)
	members := listResult["members"].([]any)
	if len(members) != 1 {
		t.Fatalf("expected 1 member for unique search, got %d", len(members))
	}
	listed := members[0].(map[string]any)
	if int64(listed["id"].(float64)) != m {
		t.Fatalf("expected member id %d, got %v", m, listed["id"])
	}
	if listed["total_seconds"] != float64(5400) {
		t.Fatalf("list total_seconds expected 5400 after reset, got %v", listed["total_seconds"])
	}

	summaryRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if summaryRecorder.Code != http.StatusOK {
		t.Fatalf("summary status = %d body = %s", summaryRecorder.Code, summaryRecorder.Body.String())
	}
	summaryResult := authTestDecode[map[string]any](t, summaryRecorder)
	summaryTotal := summaryResult["summary"].(map[string]any)["AllTimeSeconds"]
	if listed["total_seconds"] != summaryTotal {
		t.Fatalf("list total_seconds %v must equal summary all-time %v", listed["total_seconds"], summaryTotal)
	}
}

func labHourFindExportRow(t *testing.T, rows []any, name string) map[string]any {
	t.Helper()
	for _, item := range rows {
		row, ok := item.(map[string]any)
		if !ok {
			continue
		}
		if row["name"] == name {
			return row
		}
	}
	t.Fatalf("export row for %q not found", name)
	return nil
}

func TestLabHourExportIncludesZeroHourAndIgnoresReset(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	activeName := labHourUnique("Export Active Member")
	zeroName := labHourUnique("Export Zero Member")
	m1 := labHourCreateMember(t, env, activeName, labHourUnique("LABH"), 2)
	labHourCreateMember(t, env, zeroName, labHourUnique("LABH"), 2)
	labHourCreateAttendanceLog(t, env, m1, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 12, 0, 0, 0, loc))
	labHourInsertReset(t, env, m1, time.Date(2026, 11, 1, 11, 0, 0, 0, loc), 7200)

	recorder := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2", env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("export status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	rows := result["rows"].([]any)

	active := labHourFindExportRow(t, rows, activeName)
	if active["total_seconds"] != float64(7200) {
		t.Fatalf("export must ignore resets, expected 7200, got %v", active["total_seconds"])
	}
	zero := labHourFindExportRow(t, rows, zeroName)
	if zero["total_seconds"] != float64(0) {
		t.Fatalf("zero-hour member export expected 0, got %v", zero["total_seconds"])
	}
}

func TestLabHourExportClipsToDateRange(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	name := labHourUnique("Export Range Member")
	m := labHourCreateMember(t, env, name, labHourUnique("LABH"), 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 14, 0, 0, 0, loc))

	inRange := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2&date_from=2026-11-01&date_to=2026-11-01", env.adminToken, "", nil)
	if inRange.Code != http.StatusOK {
		t.Fatalf("export in range status = %d body = %s", inRange.Code, inRange.Body.String())
	}
	inRows := authTestDecode[map[string]any](t, inRange)["rows"].([]any)
	inRow := labHourFindExportRow(t, inRows, name)
	if inRow["total_seconds"] != float64(14400) {
		t.Fatalf("expected 14400 within date range, got %v", inRow["total_seconds"])
	}

	outRange := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2&date_from=2026-11-02&date_to=2026-11-02", env.adminToken, "", nil)
	if outRange.Code != http.StatusOK {
		t.Fatalf("export out of range status = %d body = %s", outRange.Code, outRange.Body.String())
	}
	outRows := authTestDecode[map[string]any](t, outRange)["rows"].([]any)
	outRow := labHourFindExportRow(t, outRows, name)
	if outRow["total_seconds"] != float64(0) {
		t.Fatalf("expected 0 outside date range, got %v", outRow["total_seconds"])
	}
}

func TestLabHourExportRejectsNonAdmin(t *testing.T) {
	env := newDoorTestEnv(t)
	recorder := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2", env.memberToken, "", nil)
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("non-admin export status = %d body = %s", recorder.Code, recorder.Body.String())
	}
}
