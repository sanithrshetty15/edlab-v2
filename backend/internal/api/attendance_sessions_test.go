package api

import (
	"fmt"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

type attendanceSessionTestResponse struct {
	Success    bool             `json:"success"`
	Sessions   []map[string]any `json:"sessions"`
	TotalCount int64            `json:"total_count"`
	Total      int64            `json:"total"`
	Page       int              `json:"page"`
	PageSize   int              `json:"page_size"`
	Pagination paginationMeta   `json:"pagination"`
}

type attendanceSessionTestMember struct {
	Member models.Member
	User   models.User
	Token  string
}

func attendanceSessionCreateMember(t *testing.T, env *doorTestEnv, name, usn string, year int) attendanceSessionTestMember {
	t.Helper()
	suffix := time.Now().UnixNano()
	email := fmt.Sprintf("attendance-session-%d@example.com", suffix)
	user := models.User{Email: email, Role: "member", Active: true}
	if err := env.db.DB.Create(&user).Error; err != nil {
		t.Fatalf("create member user: %v", err)
	}
	member := models.Member{
		UserID:             user.ID,
		Name:               name,
		USN:                &usn,
		LoginID:            fmt.Sprintf("session-login-%d", suffix),
		AcademicYear:       year,
		Branch:             "CSE",
		Section:            labHourStrPtr("A"),
		Email:              email,
		Status:             "active",
		MustChangePassword: false,
	}
	if err := env.db.DB.Create(&member).Error; err != nil {
		t.Fatalf("create member: %v", err)
	}
	if err := env.db.DB.Model(&member).Update("must_change_password", false).Error; err != nil {
		t.Fatalf("clear must change password: %v", err)
	}
	member.MustChangePassword = false
	token := doorTestCreateSession(t, env.authTestEnv, user)
	t.Cleanup(func() {
		env.db.DB.Where("member_id = ?", member.ID).Delete(&models.AttendanceLog{})
		env.db.DB.Where("user_id = ?", user.ID).Delete(&models.Session{})
		env.db.DB.Delete(&member)
		env.db.DB.Delete(&user)
	})
	return attendanceSessionTestMember{Member: member, User: user, Token: token}
}

func attendanceSessionInsertLog(t *testing.T, env *doorTestEnv, memberID int64, entry, exit time.Time, source string, autoClosed bool) models.AttendanceLog {
	t.Helper()
	log := models.AttendanceLog{
		MemberID:   memberID,
		EntryDate:  entry,
		EntryTime:  entry,
		Source:     source,
		AutoClosed: autoClosed,
	}
	if !exit.IsZero() {
		log.ExitTime = &exit
	}
	if err := env.db.DB.Create(&log).Error; err != nil {
		t.Fatalf("create attendance log: %v", err)
	}
	return log
}

func TestAttendanceSessionRoutesRegistered(t *testing.T) {
	wanted := map[string]bool{
		"GET /api/v1/attendance/sessions":    false,
		"GET /api/v1/attendance/my-sessions": false,
	}
	for _, route := range (&Server{}).Router().Routes() {
		key := route.Method + " " + route.Path
		if _, ok := wanted[key]; ok {
			wanted[key] = true
		}
	}
	for route, found := range wanted {
		if !found {
			t.Fatalf("expected route %s to be registered", route)
		}
	}
}

func TestAttendanceSessionsPairOpenAutoClosedAndOrderIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	alpha := attendanceSessionCreateMember(t, env, "Session Test Alpha", "4AL25SESSIONA1", 2)
	autoMember := attendanceSessionCreateMember(t, env, "Session Test Auto", "4AL25SESSIONA2", 2)

	closedOne := time.Date(2026, 11, 1, 10, 0, 0, 0, loc)
	attendanceSessionInsertLog(t, env, alpha.Member.ID, closedOne, time.Date(2026, 11, 1, 11, 0, 0, 0, loc), "manual", false)
	openEntry := time.Date(2026, 11, 1, 12, 0, 0, 0, loc)
	attendanceSessionInsertLog(t, env, alpha.Member.ID, openEntry, time.Time{}, "biometric", false)
	attendanceSessionInsertLog(t, env, alpha.Member.ID, time.Date(2026, 11, 2, 9, 15, 30, 0, loc), time.Date(2026, 11, 2, 10, 30, 45, 0, loc), "manual", false)

	attendanceSessionInsertLog(t, env, autoMember.Member.ID, time.Date(2026, 11, 3, 22, 0, 0, 0, loc), time.Time{}, "biometric", false)
	autoExit := time.Date(2026, 11, 4, 2, 0, 0, 0, loc)
	attendanceSessionInsertLog(t, env, autoMember.Member.ID, autoExit, autoExit, "biometric", true)

	recorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d&page_size=10&sort=entered_at&direction=desc", alpha.Member.ID), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("admin sessions status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[attendanceSessionTestResponse](t, recorder)
	if !result.Success || result.TotalCount != 3 || result.Pagination.TotalCount != 3 || result.PageSize != 10 {
		t.Fatalf("unexpected session envelope: %s", recorder.Body.String())
	}
	if len(result.Sessions) != 3 {
		t.Fatalf("expected 3 sessions, got %d", len(result.Sessions))
	}
	first := result.Sessions[0]
	if first["member_name"] != "Session Test Alpha" || first["usn"] != "4AL25SESSIONA1" {
		t.Fatalf("unexpected member fields: %v", first)
	}
	if first["date"] != "2026-11-02" || first["entered_at"] != "09:15:30" || first["exited_at"] != "10:30:45" {
		t.Fatalf("unexpected paired session fields: %v", first)
	}
	if first["seconds_spent"] != float64(4515) || first["auto_closed"] != false {
		t.Fatalf("unexpected closed duration: %v", first)
	}
	second := result.Sessions[1]
	if exited, exists := second["exited_at"]; !exists || exited != nil {
		t.Fatalf("open session exited_at = %#v, want null", exited)
	}
	if spent, exists := second["seconds_spent"]; !exists || spent != nil {
		t.Fatalf("open session seconds_spent = %#v, want null", spent)
	}
	third := result.Sessions[2]
	if third["entered_at"] != "10:00:00" || third["exited_at"] != "11:00:00" || third["seconds_spent"] != float64(3600) {
		t.Fatalf("unexpected oldest session: %v", third)
	}

	ascRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d&sort=entered_at&direction=asc", alpha.Member.ID), env.adminToken, "", nil)
	if ascRecorder.Code != http.StatusOK {
		t.Fatalf("ascending sessions status = %d body = %s", ascRecorder.Code, ascRecorder.Body.String())
	}
	ascResult := authTestDecode[attendanceSessionTestResponse](t, ascRecorder)
	if len(ascResult.Sessions) != 3 || ascResult.Sessions[0]["entered_at"] != "10:00:00" || ascResult.Sessions[2]["entered_at"] != "09:15:30" {
		t.Fatalf("unexpected ascending order: %s", ascRecorder.Body.String())
	}

	autoRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d", autoMember.Member.ID), env.adminToken, "", nil)
	if autoRecorder.Code != http.StatusOK {
		t.Fatalf("auto closed sessions status = %d body = %s", autoRecorder.Code, autoRecorder.Body.String())
	}
	autoResult := authTestDecode[attendanceSessionTestResponse](t, autoRecorder)
	if autoResult.TotalCount != 1 || len(autoResult.Sessions) != 1 {
		t.Fatalf("auto closed marker must pair into one session: %s", autoRecorder.Body.String())
	}
	autoRow := autoResult.Sessions[0]
	if autoRow["date"] != "2026-11-03" || autoRow["entered_at"] != "22:00:00" || autoRow["exited_at"] != "02:00:00" {
		t.Fatalf("unexpected auto closed timing: %v", autoRow)
	}
	if autoRow["auto_closed"] != true || autoRow["seconds_spent"] != float64(0) {
		t.Fatalf("auto closed session must have zero duration: %v", autoRow)
	}
}

func TestAttendanceSessionsFiltersSearchSortAndPaginationIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	first := attendanceSessionCreateMember(t, env, "Filter Target", "4AL25FILTER1", 3)
	second := attendanceSessionCreateMember(t, env, "Other Person", "4AL25OTHER2", 4)
	paged := attendanceSessionCreateMember(t, env, "Paged Person", "4AL25PAGED3", 2)

	attendanceSessionInsertLog(t, env, first.Member.ID, time.Date(2026, 11, 5, 8, 0, 0, 0, loc), time.Date(2026, 11, 5, 9, 0, 0, 0, loc), "manual", false)
	attendanceSessionInsertLog(t, env, first.Member.ID, time.Date(2026, 11, 6, 8, 0, 0, 0, loc), time.Date(2026, 11, 6, 9, 30, 0, 0, loc), "biometric", false)
	attendanceSessionInsertLog(t, env, second.Member.ID, time.Date(2026, 11, 5, 10, 0, 0, 0, loc), time.Date(2026, 11, 5, 11, 0, 0, 0, loc), "biometric", false)
	for i := 0; i < 11; i++ {
		entry := time.Date(2026, 11, 10+i, 9, 0, 0, 0, loc)
		attendanceSessionInsertLog(t, env, paged.Member.ID, entry, entry.Add(time.Hour), "manual", false)
	}

	dateRecorder := env.request(t, http.MethodGet, "/api/v1/attendance/sessions?date=2026-11-05", env.adminToken, "", nil)
	if dateRecorder.Code != http.StatusOK {
		t.Fatalf("date filter status = %d body = %s", dateRecorder.Code, dateRecorder.Body.String())
	}
	dateResult := authTestDecode[attendanceSessionTestResponse](t, dateRecorder)
	if dateResult.TotalCount != 2 || len(dateResult.Sessions) != 2 {
		t.Fatalf("date filter expected 2 sessions: %s", dateRecorder.Body.String())
	}
	for _, row := range dateResult.Sessions {
		if row["date"] != "2026-11-05" {
			t.Fatalf("date filter leaked another date: %v", row)
		}
	}

	yearRecorder := env.request(t, http.MethodGet, "/api/v1/attendance/sessions?academic_year=3&search="+url.QueryEscape("Filter Target"), env.adminToken, "", nil)
	if yearRecorder.Code != http.StatusOK {
		t.Fatalf("year filter status = %d body = %s", yearRecorder.Code, yearRecorder.Body.String())
	}
	yearResult := authTestDecode[attendanceSessionTestResponse](t, yearRecorder)
	if yearResult.TotalCount != 2 || len(yearResult.Sessions) != 2 {
		t.Fatalf("year filter expected 2 sessions: %s", yearRecorder.Body.String())
	}

	searchName := env.request(t, http.MethodGet, "/api/v1/attendance/sessions?search="+url.QueryEscape("filter target"), env.adminToken, "", nil)
	if searchName.Code != http.StatusOK {
		t.Fatalf("name search status = %d body = %s", searchName.Code, searchName.Body.String())
	}
	nameResult := authTestDecode[attendanceSessionTestResponse](t, searchName)
	if nameResult.TotalCount != 2 {
		t.Fatalf("name search expected 2 sessions: %s", searchName.Body.String())
	}
	searchUSN := env.request(t, http.MethodGet, "/api/v1/attendance/sessions?search=4al25other2", env.adminToken, "", nil)
	if searchUSN.Code != http.StatusOK {
		t.Fatalf("usn search status = %d body = %s", searchUSN.Code, searchUSN.Body.String())
	}
	usnResult := authTestDecode[attendanceSessionTestResponse](t, searchUSN)
	if usnResult.TotalCount != 1 || len(usnResult.Sessions) != 1 || usnResult.Sessions[0]["member_name"] != "Other Person" {
		t.Fatalf("usn search expected Other Person: %s", searchUSN.Body.String())
	}

	sourceRecorder := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d&source=biometric", first.Member.ID), env.adminToken, "", nil)
	if sourceRecorder.Code != http.StatusOK {
		t.Fatalf("source filter status = %d body = %s", sourceRecorder.Code, sourceRecorder.Body.String())
	}
	sourceResult := authTestDecode[attendanceSessionTestResponse](t, sourceRecorder)
	if sourceResult.TotalCount != 1 || sourceResult.Sessions[0]["entered_at"] != "08:00:00" || sourceResult.Sessions[0]["date"] != "2026-11-06" {
		t.Fatalf("source filter expected biometric session: %s", sourceRecorder.Body.String())
	}

	durationSort := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d&sort=seconds_spent&direction=desc", first.Member.ID), env.adminToken, "", nil)
	if durationSort.Code != http.StatusOK {
		t.Fatalf("duration sort status = %d body = %s", durationSort.Code, durationSort.Body.String())
	}
	durationResult := authTestDecode[attendanceSessionTestResponse](t, durationSort)
	if len(durationResult.Sessions) != 2 || durationResult.Sessions[0]["seconds_spent"] != float64(5400) {
		t.Fatalf("duration sort unexpected order: %s", durationSort.Body.String())
	}

	pageOne := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d&page=1&page_size=10", paged.Member.ID), env.adminToken, "", nil)
	pageTwo := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/sessions?member_id=%d&page=2&page_size=10", paged.Member.ID), env.adminToken, "", nil)
	if pageOne.Code != http.StatusOK || pageTwo.Code != http.StatusOK {
		t.Fatalf("paged responses = %d/%d", pageOne.Code, pageTwo.Code)
	}
	firstPage := authTestDecode[attendanceSessionTestResponse](t, pageOne)
	secondPage := authTestDecode[attendanceSessionTestResponse](t, pageTwo)
	if firstPage.TotalCount != 11 || len(firstPage.Sessions) != 10 || firstPage.Pagination.TotalPages != 2 {
		t.Fatalf("unexpected first page: %s", pageOne.Body.String())
	}
	if secondPage.TotalCount != 11 || len(secondPage.Sessions) != 1 || secondPage.Pagination.Page != 2 {
		t.Fatalf("unexpected second page: %s", pageTwo.Body.String())
	}

	invalidSize := env.request(t, http.MethodGet, "/api/v1/attendance/sessions?page_size=20", env.adminToken, "", nil)
	if invalidSize.Code != http.StatusUnprocessableEntity {
		t.Fatalf("invalid page size status = %d body = %s", invalidSize.Code, invalidSize.Body.String())
	}
}

func TestAttendanceMySessionsMemberIsolationIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	loc := labHourLoc(t)
	first := attendanceSessionCreateMember(t, env, "Member Isolation One", "4AL25ISOLATE1", 2)
	second := attendanceSessionCreateMember(t, env, "Member Isolation Two", "4AL25ISOLATE2", 2)

	attendanceSessionInsertLog(t, env, first.Member.ID, time.Date(2026, 11, 7, 10, 0, 0, 0, loc), time.Date(2026, 11, 7, 11, 0, 0, 0, loc), "manual", false)
	attendanceSessionInsertLog(t, env, first.Member.ID, time.Date(2026, 11, 8, 9, 0, 0, 0, loc), time.Date(2026, 11, 8, 9, 30, 0, 0, loc), "manual", false)
	attendanceSessionInsertLog(t, env, second.Member.ID, time.Date(2026, 11, 7, 12, 0, 0, 0, loc), time.Date(2026, 11, 7, 13, 0, 0, 0, loc), "biometric", false)

	isolation := env.request(t, http.MethodGet, fmt.Sprintf("/api/v1/attendance/my-sessions?member_id=%d&sort=entered_at&direction=asc", second.Member.ID), first.Token, "", nil)
	if isolation.Code != http.StatusOK {
		t.Fatalf("member sessions status = %d body = %s", isolation.Code, isolation.Body.String())
	}
	result := authTestDecode[attendanceSessionTestResponse](t, isolation)
	if result.TotalCount != 2 || len(result.Sessions) != 2 {
		t.Fatalf("member must only see own sessions: %s", isolation.Body.String())
	}
	if result.Sessions[0]["date"] != "2026-11-07" || result.Sessions[0]["entered_at"] != "10:00:00" {
		t.Fatalf("unexpected member ordering: %s", isolation.Body.String())
	}
	if result.Sessions[1]["date"] != "2026-11-08" || result.Sessions[0]["member_id"] != float64(first.Member.ID) {
		t.Fatalf("member saw another member row: %s", isolation.Body.String())
	}

	search := env.request(t, http.MethodGet, "/api/v1/attendance/my-sessions?search=2026-11-08", first.Token, "", nil)
	if search.Code != http.StatusOK {
		t.Fatalf("member search status = %d body = %s", search.Code, search.Body.String())
	}
	searchResult := authTestDecode[attendanceSessionTestResponse](t, search)
	if searchResult.TotalCount != 1 || len(searchResult.Sessions) != 1 || searchResult.Sessions[0]["entered_at"] != "09:00:00" {
		t.Fatalf("member search expected only own matching row: %s", search.Body.String())
	}

	secondView := env.request(t, http.MethodGet, "/api/v1/attendance/my-sessions", second.Token, "", nil)
	if secondView.Code != http.StatusOK {
		t.Fatalf("second member sessions status = %d body = %s", secondView.Code, secondView.Body.String())
	}
	secondResult := authTestDecode[attendanceSessionTestResponse](t, secondView)
	if secondResult.TotalCount != 1 || len(secondResult.Sessions) != 1 || secondResult.Sessions[0]["member_id"] != float64(second.Member.ID) {
		t.Fatalf("second member expected own single session: %s", secondView.Body.String())
	}

	unauthenticated := env.request(t, http.MethodGet, "/api/v1/attendance/my-sessions", "", "", nil)
	if unauthenticated.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated my-sessions status = %d body = %s", unauthenticated.Code, unauthenticated.Body.String())
	}
	admin := env.request(t, http.MethodGet, "/api/v1/attendance/my-sessions", env.adminToken, "", nil)
	if admin.Code != http.StatusForbidden {
		t.Fatalf("admin my-sessions status = %d body = %s", admin.Code, admin.Body.String())
	}
}
