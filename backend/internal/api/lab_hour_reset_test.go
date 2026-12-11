package api

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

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

func labHourCreateMember(t *testing.T, env *doorTestEnv, name, usn string, year int) int64 {
	t.Helper()
	suffix := time.Now().UnixNano()
	user := models.User{
		Email: fmt.Sprintf("lab-hour-%d-%d@example.com", suffix, time.Now().UnixNano()),
		Role:  "member",
		Active: true,
	}
	if err := env.db.DB.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	member := models.Member{
		UserID:       user.ID,
		Name:         name,
		USN:          labHourStrPtr(usn),
		LoginID:      fmt.Sprintf("lab-hour-%d", suffix),
		AcademicYear: year,
		Branch:       "CSE",
		Section:      labHourStrPtr("A"),
		Email:        user.Email,
		Status:       "active",
	}
	if err := env.db.DB.Create(&member).Error; err != nil {
		t.Fatalf("create member: %v", err)
	}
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

func labHourResetCount(t *testing.T, env *doorTestEnv) int64 {
	t.Helper()
	var count int64
	if err := env.db.DB.Model(&models.LabHourReset{}).Count(&count).Error; err != nil {
		t.Fatalf("count resets: %v", err)
	}
	return count
}

func labHourAttendanceCount(t *testing.T, env *doorTestEnv) int64 {
	t.Helper()
	var count int64
	if err := env.db.DB.Model(&models.AttendanceLog{}).Count(&count).Error; err != nil {
		t.Fatalf("count attendance logs: %v", err)
	}
	return count
}

func TestLabHourResetCreatesOneRowPerMember(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	m1 := labHourCreateMember(t, env, "Reset Member One", usn, 2)
	m2Suffix := time.Now().UnixNano()
	m2Usn := fmt.Sprintf("LABH%03d", m2Suffix%1000)
	m2 := labHourCreateMember(t, env, "Reset Member Two", m2Usn, 2)
	labHourCreateAttendanceLog(t, env, m1, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 12, 0, 0, 0, loc))
	labHourCreateAttendanceLog(t, env, m2, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 11, 0, 0, 0, loc))

	beforeLogs := labHourAttendanceCount(t, env)
	beforeResets := labHourResetCount(t, env)

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.adminToken, "", map[string]any{
		"academic_year": 2,
		"confirm_text":  "RESET",
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	if result["affected"] != float64(2) {
		t.Fatalf("expected affected 2, got %v", result["affected"])
	}
	if got := labHourResetCount(t, env); got != beforeResets+2 {
		t.Fatalf("expected one reset row per member, got %d", got)
	}
	if got := labHourAttendanceCount(t, env); got != beforeLogs {
		t.Fatalf("attendance_logs must not change, got %d", got)
	}
}

func TestLabHourResetRejectsWrongConfirm(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	labHourCreateMember(t, env, "Confirm Member", usn, 2)

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.adminToken, "", map[string]any{
		"academic_year": 2,
		"confirm_text":  "WRONG",
	})
	if recorder.Code != http.StatusUnprocessableEntity {
		t.Fatalf("wrong confirm status = %d body = %s", recorder.Code, recorder.Body.String())
	}
}

func TestLabHourResetRejectsNonAdmin(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	labHourCreateMember(t, env, "Non Admin Member", usn, 2)

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.memberToken, "", map[string]any{
		"academic_year": 2,
		"confirm_text":  "RESET",
	})
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("non-admin reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}

	exportRecorder := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2", env.memberToken, "", nil)
	if exportRecorder.Code != http.StatusForbidden {
		t.Fatalf("non-admin export status = %d body = %s", exportRecorder.Code, exportRecorder.Body.String())
	}
}

func TestLabHourResetDryRunReturnsCountOnly(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	m1 := labHourCreateMember(t, env, "Dry Run Member", usn, 2)
	labHourCreateAttendanceLog(t, env, m1, time.Date(2026, 11, 1, 10, 0, 0, 0, labHourLoc(t)), time.Date(2026, 11, 1, 11, 0, 0, 0, labHourLoc(t)))

	recorder := env.request(t, http.MethodPost, "/api/v1/members-management/reset-lab-hours", env.adminToken, "", map[string]any{
		"academic_year": 2,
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
	if got := labHourResetCount(t, env); got != 0 {
		t.Fatalf("dry run must not insert reset rows, got %d", got)
	}
}

func TestLabHourSummaryCountsOnlyAfterReset(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	m := labHourCreateMember(t, env, "Spanning Member", usn, 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 14, 0, 0, 0, loc))

	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 12, 0, 0, 0, loc), 14400)

	recorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("summary status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	summary := result["summary"].(map[string]any)
	if summary["all_time_seconds"] != float64(7200) {
		t.Fatalf("expected only post-reset hours 7200, got %v", summary["all_time_seconds"])
	}
	if result["reset_at"] == nil {
		t.Fatal("reset_at should be present in response")
	}
}

func TestLabHourSummaryUsesLatestReset(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	m := labHourCreateMember(t, env, "Latest Reset Member", usn, 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 14, 0, 0, 0, loc))

	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 11, 0, 0, 0, loc), 14400)
	recorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("first reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	var first map[string]any
	first = authTestDecode[map[string]any](t, recorder)
	if first["summary"].(map[string]any)["all_time_seconds"] != float64(10800) {
		t.Fatalf("first reset expected 10800, got %v", first["summary"].(map[string]any)["all_time_seconds"])
	}

	labHourInsertReset(t, env, m, time.Date(2026, 11, 1, 13, 0, 0, 0, loc), 10800)
	recorder = env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("second reset status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	var second map[string]any
	second = authTestDecode[map[string]any](t, recorder)
	if second["summary"].(map[string]any)["all_time_seconds"] != float64(3600) {
		t.Fatalf("latest reset expected 3600, got %v", second["summary"].(map[string]any)["all_time_seconds"])
	}
}

func TestLabHourListTotalSecondsMatchesSummary(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	m := labHourCreateMember(t, env, "List Match Member", usn, 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 12, 30, 0, 0, loc))

	listRecorder := env.request(t, http.MethodGet, "/api/v1/members-management?academic_year=2", env.adminToken, "", nil)
	if listRecorder.Code != http.StatusOK {
		t.Fatalf("list status = %d body = %s", listRecorder.Code, listRecorder.Body.String())
	}
	var listResult map[string]any
	listResult = authTestDecode[map[string]any](t, listRecorder)
	members := listResult["members"].([]any)
	if len(members) != 1 {
		t.Fatalf("expected 1 member, got %d", len(members))
	}
	listTotal := members[0].(map[string]any)["total_seconds"]

	summaryRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/members-management/%d/attendance-summary", m), env.adminToken, "", nil)
	if summaryRecorder.Code != http.StatusOK {
		t.Fatalf("summary status = %d body = %s", summaryRecorder.Code, summaryRecorder.Body.String())
	}
	var summaryResult map[string]any
	summaryResult = authTestDecode[map[string]any](t, summaryRecorder)
	summaryTotal := summaryResult["summary"].(map[string]any)["all_time_seconds"]

	if listTotal != summaryTotal {
		t.Fatalf("list total_seconds %v must equal summary all-time %v", listTotal, summaryTotal)
	}
}

func TestLabHourExportIncludesZeroHourAndIgnoresReset(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	suffix1 := time.Now().UnixNano()
	usn1 := fmt.Sprintf("LABH%03d", suffix1%1000)
	mWithHours := labHourCreateMember(t, env, "Export With Hours", usn1, 2)
	labHourCreateAttendanceLog(t, env, mWithHours, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 12, 0, 0, 0, loc))
	labHourInsertReset(t, env, mWithHours, time.Date(2026, 11, 1, 11, 0, 0, 0, loc), 7200)

	suffix2 := time.Now().UnixNano()
	usn2 := fmt.Sprintf("LABH%03d", suffix2%1000)
	_ = labHourCreateMember(t, env, "Export Zero Hours", usn2, 2)

	recorder := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2", env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("export status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[map[string]any](t, recorder)
	rows := result["rows"].([]any)
	if len(rows) != 2 {
		t.Fatalf("expected 2 rows including zero-hour member, got %d", len(rows))
	}
	// Find row by name for "Export With Hours"
	withHoursRow := map[string]any{}
	foundWithHours := false
	for _, rowAny := range rows {
		row := rowAny.(map[string]any)
		if row["name"].(string) == "Export With Hours" {
			withHoursRow = row
			foundWithHours = true
		}
	}
	if !foundWithHours {
		t.Fatalf("row with name Export With Hours not found")
	}
	if withHoursRow["total_seconds"] != float64(7200) {
		t.Fatalf("export ignores reset and reports raw hours, got %v", withHoursRow["total_seconds"])
	}
	// Find row by name for "Export Zero Hours"
	zeroHoursRow := map[string]any{}
	foundZeroHours := false
	for _, rowAny := range rows {
		row := rowAny.(map[string]any)
		if row["name"].(string) == "Export Zero Hours" {
			zeroHoursRow = row
			foundZeroHours = true
		}
	}
	if !foundZeroHours {
		t.Fatalf("row with name Export Zero Hours not found")
	}
	if zeroHoursRow["total_seconds"] != float64(0) {
		t.Fatalf("export includes zero-hour member, got %v", zeroHoursRow["total_seconds"])
	}
}

func TestLabHourExportClipsToDateRange(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("LABH%03d", suffix%1000)
	m := labHourCreateMember(t, env, "Export Range Member", usn, 2)
	labHourCreateAttendanceLog(t, env, m, time.Date(2026, 11, 1, 10, 0, 0, 0, loc), time.Date(2026, 11, 1, 14, 0, 0, 0, loc))

	full := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2&date_from=2026-11-01&date_to=2026-11-01", env.adminToken, "", nil)
	if full.Code != http.StatusOK {
		t.Fatalf("full range status = %d body = %s", full.Code, full.Body.String())
	}
	fullResult := authTestDecode[map[string]any](t, full)
	fullRows := fullResult["rows"].([]any)
	if len(fullRows) != 1 {
		t.Fatalf("expected 1 row, got %d", len(fullRows))
	}
	if fullRows[0].(map[string]any)["total_seconds"] != float64(14400) {
		t.Fatalf("date_to inclusive of whole day expected 14400, got %v", fullRows[0].(map[string]any)["total_seconds"])
	}

	none := env.request(t, http.MethodGet, "/api/v1/settings/attendance-export?academic_year=2&date_from=2026-11-02&date_to=2026-11-02", env.adminToken, "", nil)
	if none.Code != http.StatusOK {
		t.Fatalf("none range status = %d body = %s", none.Code, none.Body.String())
	}
	noneResult := authTestDecode[map[string]any](t, none)
	noneRows := noneResult["rows"].([]any)
	if len(noneRows) != 1 {
		t.Fatalf("expected 1 row, got %d", len(noneRows))
	}
	if noneRows[0].(map[string]any)["total_seconds"] != float64(0) {
		t.Fatalf("range excluding session expected 0, got %v", noneRows[0].(map[string]any)["total_seconds"])
	}
}
