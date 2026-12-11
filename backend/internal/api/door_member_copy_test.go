package api

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

func doorCopyUSN(suffix, offset int64) string {
	return fmt.Sprintf("CPY%012d", (suffix+offset)%1000000000000)
}

func doorCopyEmail(suffix, offset int64) string {
	return fmt.Sprintf("door-copy-%d-%d@gmail.com", suffix, offset)
}

func registerDoorCopyCleanup(t *testing.T, env *doorTestEnv, doorMemberIDs []int64, emails []string) {
	t.Helper()
	t.Cleanup(func() {
		var memberIDs []int64
		if len(doorMemberIDs) > 0 || len(emails) > 0 {
			env.db.DB.Model(&models.Member{}).
				Where("door_member_id IN ? OR email IN ?", doorMemberIDs, emails).
				Pluck("id", &memberIDs)
		}
		if len(memberIDs) > 0 {
			env.db.DB.Where("member_id IN ?", memberIDs).Delete(&models.MemberEnrollmentSession{})
			env.db.DB.Where("id IN ?", memberIDs).Delete(&models.Member{})
		}
		if len(emails) > 0 {
			env.db.DB.Where("email IN ?", emails).Delete(&models.User{})
		}
		if len(doorMemberIDs) > 0 {
			env.db.DB.Where("member_id IN ?", doorMemberIDs).Delete(&models.DoorEnrollmentSession{})
			env.db.DB.Where("id IN ?", doorMemberIDs).Delete(&models.DoorMember{})
		}
	})
}

func (e *doorTestEnv) copyDoorMembersToAttendance(t *testing.T, body map[string]any) doorMemberCopyResponse {
	t.Helper()
	recorder := e.request(t, http.MethodPost, "/api/v1/door-access/members/copy-to-attendance", e.adminToken, "", body)
	if recorder.Code != http.StatusOK {
		t.Fatalf("copy door members: status %d body %s", recorder.Code, recorder.Body.String())
	}
	return authTestDecode[doorMemberCopyResponse](t, recorder)
}

func TestDoorMemberCopyToAttendanceSuccessIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 1)
	email := doorCopyEmail(suffix, 1)
	year := 2
	door := env.createMember(t, "Copy Success", usn, &year, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
		"dry_run":               false,
	})
	if response.Created != 1 || response.Skipped != 0 || response.WouldCreate != 0 {
		t.Fatalf("unexpected copy counts: %+v", response)
	}
	if len(response.Results) != 1 {
		t.Fatalf("copy results length = %d, want 1", len(response.Results))
	}
	result := response.Results[0]
	if result.Status != "created" || result.MemberID == 0 || result.LoginID != usn {
		t.Fatalf("unexpected copy result: %+v", result)
	}

	var copied models.Member
	if err := env.db.DB.Where("door_member_id = ?", door.ID).First(&copied).Error; err != nil {
		t.Fatalf("load copied member: %v", err)
	}
	if copied.ID != result.MemberID {
		t.Fatalf("copied member id = %d, result id = %d", copied.ID, result.MemberID)
	}
	if copied.Name != "Copy Success" || copied.LoginID != usn || copied.USN == nil || *copied.USN != usn {
		t.Fatalf("copied identity mismatch: %+v", copied)
	}
	if copied.Email != email || copied.AcademicYear != year || copied.Branch != "CSE" || copied.Section == nil || *copied.Section != "A" {
		t.Fatalf("copied academic fields mismatch: %+v", copied)
	}
	if copied.Status != memberStatusPendingEnrollment || copied.Phone != "" || !copied.MustChangePassword {
		t.Fatalf("copied member state mismatch: %+v", copied)
	}

	var user models.User
	if err := env.db.DB.First(&user, copied.UserID).Error; err != nil {
		t.Fatalf("load copied user: %v", err)
	}
	if user.Email != email || user.Role != "member" || user.Active {
		t.Fatalf("copied user state mismatch: %+v", user)
	}

	var session models.MemberEnrollmentSession
	if err := env.db.DB.Where("member_id = ?", copied.ID).First(&session).Error; err != nil {
		t.Fatalf("load copied enrollment session: %v", err)
	}
	if session.Status != enrollmentStatusPendingDetails || !session.IsActive || session.RequestedByID == 0 {
		t.Fatalf("copied enrollment session mismatch: %+v", session)
	}
}

func TestDoorMemberCopyToAttendanceDryRunIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 2)
	email := doorCopyEmail(suffix, 2)
	door := env.createMember(t, "Copy Dry Run", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
		"dry_run":               true,
	})
	if response.Created != 0 || response.Skipped != 0 || response.WouldCreate != 1 {
		t.Fatalf("unexpected dry run counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Status != "would_create" || response.Results[0].LoginID != usn {
		t.Fatalf("unexpected dry run result: %+v", response.Results)
	}

	var members int64
	if err := env.db.DB.Model(&models.Member{}).Where("door_member_id = ?", door.ID).Count(&members).Error; err != nil {
		t.Fatalf("count copied members: %v", err)
	}
	if members != 0 {
		t.Fatalf("dry run created %d members", members)
	}
	var users int64
	if err := env.db.DB.Model(&models.User{}).Where("email = ?", email).Count(&users).Error; err != nil {
		t.Fatalf("count copied users: %v", err)
	}
	if users != 0 {
		t.Fatalf("dry run created %d users", users)
	}
}

func TestDoorMemberCopyToAttendanceSecondRunIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 3)
	email := doorCopyEmail(suffix, 3)
	door := env.createMember(t, "Copy Twice", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})
	body := map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	}

	first := env.copyDoorMembersToAttendance(t, body)
	if first.Created != 1 {
		t.Fatalf("first copy created = %d, want 1; response %+v", first.Created, first)
	}
	second := env.copyDoorMembersToAttendance(t, body)
	if second.Created != 0 || second.Skipped != 1 || second.WouldCreate != 0 {
		t.Fatalf("unexpected second copy counts: %+v", second)
	}
	if len(second.Results) != 1 || second.Results[0].Status != "skipped" || second.Results[0].Reason != "already_imported" {
		t.Fatalf("unexpected second copy result: %+v", second.Results)
	}
	var members int64
	if err := env.db.DB.Model(&models.Member{}).Where("door_member_id = ?", door.ID).Count(&members).Error; err != nil {
		t.Fatalf("count copied members: %v", err)
	}
	if members != 1 {
		t.Fatalf("second copy produced %d members, want 1", members)
	}
}

func TestDoorMemberCopyToAttendanceUnnamedSlotIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 4)
	email := doorCopyEmail(suffix, 4)
	door := env.createMember(t, fmt.Sprintf("Unnamed slot %d", suffix%1000), usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 0 || response.Skipped != 1 {
		t.Fatalf("unexpected unnamed slot counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Reason != "unnamed_slot" {
		t.Fatalf("unexpected unnamed slot result: %+v", response.Results)
	}
}

func TestDoorMemberCopyToAttendanceInvalidUSNIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := fmt.Sprintf("B%d", suffix%10000)
	email := doorCopyEmail(suffix, 5)
	door := env.createMember(t, "Copy Invalid USN", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 0 || response.Skipped != 1 {
		t.Fatalf("unexpected invalid USN counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Reason != "invalid_usn" {
		t.Fatalf("unexpected invalid USN result: %+v", response.Results)
	}
}

func TestDoorMemberCopyToAttendanceEmailInUseIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	email := doorCopyEmail(suffix, 6)
	user := models.User{Email: email, Role: "member", Active: true}
	if err := env.db.DB.Create(&user).Error; err != nil {
		t.Fatalf("create email owner: %v", err)
	}
	usn := doorCopyUSN(suffix, 6)
	door := env.createMember(t, "Copy Email In Use", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 0 || response.Skipped != 1 {
		t.Fatalf("unexpected email in use counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Reason != "email_in_use" {
		t.Fatalf("unexpected email in use result: %+v", response.Results)
	}
}

func TestDoorMemberCopyToAttendanceDisabledMemberIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 7)
	email := doorCopyEmail(suffix, 7)
	door := env.createMember(t, "Copy Disabled", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})
	if err := env.db.DB.Model(&models.DoorMember{}).Where("id = ?", door.ID).Update("is_active", false).Error; err != nil {
		t.Fatalf("disable door member: %v", err)
	}

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 0 || response.Skipped != 1 {
		t.Fatalf("unexpected disabled member counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Reason != "inactive" {
		t.Fatalf("unexpected disabled member result: %+v", response.Results)
	}

	included := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
		"include_inactive":      true,
	})
	if included.Created != 1 || included.Skipped != 0 {
		t.Fatalf("unexpected include inactive counts: %+v", included)
	}
}

func TestDoorMemberCopyToAttendanceBadRowDoesNotBlockIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	invalidUSN := fmt.Sprintf("C%d", suffix%10000)
	invalidEmail := doorCopyEmail(suffix, 8)
	invalidDoor := env.createMember(t, "Copy Bad Row", invalidUSN, nil, invalidEmail)

	validUSN := doorCopyUSN(suffix, 9)
	validEmail := doorCopyEmail(suffix, 9)
	validDoor := env.createMember(t, "Copy Good Row", validUSN, nil, validEmail)
	registerDoorCopyCleanup(t, env, []int64{invalidDoor.ID, validDoor.ID}, []string{invalidEmail, validEmail})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{invalidDoor.ID, validDoor.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 1 || response.Skipped != 1 {
		t.Fatalf("unexpected mixed row counts: %+v", response)
	}
	reasons := make(map[int64]string, len(response.Results))
	for _, result := range response.Results {
		reasons[result.DoorMemberID] = result.Reason
	}
	if reasons[invalidDoor.ID] != "invalid_usn" || reasons[validDoor.ID] != "" {
		t.Fatalf("unexpected mixed row results: %+v", response.Results)
	}
	var copied int64
	if err := env.db.DB.Model(&models.Member{}).Where("door_member_id = ?", validDoor.ID).Count(&copied).Error; err != nil {
		t.Fatalf("count valid copied member: %v", err)
	}
	if copied != 1 {
		t.Fatalf("valid door member copied %d times, want 1", copied)
	}
}

func TestDoorMemberCopyToAttendanceNonGmailEmailIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 10)
	email := fmt.Sprintf("door-copy-%d-%d@zoho.com", suffix, 10)
	year := 2
	door := env.createMember(t, "Copy Zoho", usn, &year, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
		"dry_run":               false,
	})
	if response.Created != 1 || response.Skipped != 0 || response.WouldCreate != 0 {
		t.Fatalf("unexpected zoho copy counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Status != "created" {
		t.Fatalf("unexpected zoho copy result: %+v", response.Results)
	}
	if response.Results[0].Warning != "Email is not a Gmail address" {
		t.Fatalf("unexpected zoho warning = %q", response.Results[0].Warning)
	}

	var copied models.Member
	if err := env.db.DB.Where("door_member_id = ?", door.ID).First(&copied).Error; err != nil {
		t.Fatalf("load copied member: %v", err)
	}
	if copied.Email != email {
		t.Fatalf("copied email = %q, want %q", copied.Email, email)
	}
}

func TestDoorMemberCopyToAttendanceDryRunNonGmailEmailIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 11)
	email := fmt.Sprintf("door-copy-%d-%d@zoho.com", suffix, 11)
	door := env.createMember(t, "Copy Zoho Dry Run", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
		"dry_run":               true,
	})
	if response.Created != 0 || response.Skipped != 0 || response.WouldCreate != 1 {
		t.Fatalf("unexpected zoho dry run counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Status != "would_create" {
		t.Fatalf("unexpected zoho dry run result: %+v", response.Results)
	}
	if response.Results[0].Warning != "Email is not a Gmail address" {
		t.Fatalf("unexpected zoho dry run warning = %q", response.Results[0].Warning)
	}

	var members int64
	if err := env.db.DB.Model(&models.Member{}).Where("door_member_id = ?", door.ID).Count(&members).Error; err != nil {
		t.Fatalf("count copied members: %v", err)
	}
	if members != 0 {
		t.Fatalf("dry run created %d members", members)
	}
}

func TestDoorMemberCopyToAttendanceInvalidEmailSyntaxIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	usn := doorCopyUSN(suffix, 12)
	slot := int(suffix % 100000)
	door := models.DoorMember{
		Slot:     slot,
		Name:     "Copy Invalid Email",
		USN:      usn,
		Email:    "not-an-email",
		IsActive: true,
	}
	if err := env.db.DB.Create(&door).Error; err != nil {
		t.Fatalf("create door member: %v", err)
	}
	registerDoorCopyCleanup(t, env, []int64{door.ID}, nil)

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 0 || response.Skipped != 1 {
		t.Fatalf("unexpected invalid email syntax counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Reason != "invalid_email" {
		t.Fatalf("unexpected invalid email syntax result: %+v", response.Results)
	}
}

func TestDoorMemberCopyToAttendanceDuplicateNonGmailEmailIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	email := fmt.Sprintf("door-copy-%d-%d@zoho.com", suffix, 13)
	existing := models.User{Email: email, Role: "member", Active: true}
	if err := env.db.DB.Create(&existing).Error; err != nil {
		t.Fatalf("create existing user: %v", err)
	}
	usn := doorCopyUSN(suffix, 13)
	door := env.createMember(t, "Copy Duplicate Email", usn, nil, email)
	registerDoorCopyCleanup(t, env, []int64{door.ID}, []string{email})

	response := env.copyDoorMembersToAttendance(t, map[string]any{
		"door_member_ids":       []int64{door.ID},
		"branch":                "CSE",
		"section":               "A",
		"default_academic_year": 1,
	})
	if response.Created != 0 || response.Skipped != 1 {
		t.Fatalf("unexpected duplicate email counts: %+v", response)
	}
	if len(response.Results) != 1 || response.Results[0].Reason != "email_in_use" {
		t.Fatalf("unexpected duplicate email result: %+v", response.Results)
	}
}

func TestNormalCreateRejectsNonGmailEmailIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	value := time.Now().UnixNano() % 1000000000
	usn := fmt.Sprintf("NORM%d", value)
	recorder := env.request(t, http.MethodPost, "/api/v1/members-management", env.adminToken, "", map[string]any{
		"name":          "Non Gmail Member",
		"academic_year": 2,
		"usn":           usn,
		"branch":        "Computer Science",
		"section":       "A",
		"email":         "member@zoho.com",
	})
	if recorder.Code != http.StatusUnprocessableEntity {
		t.Fatalf("normal create non-gmail: status %d body %s, want 422", recorder.Code, recorder.Body.String())
	}
}
