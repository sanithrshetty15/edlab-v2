package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

type doorTestEnrollment struct {
	ID              int64   `json:"id"`
	SessionUID      string  `json:"session_uid"`
	Status          string  `json:"status"`
	Operation       string  `json:"operation"`
	FingerprintSlot *int    `json:"fingerprint_slot"`
	ErrorCode       *string `json:"error_code"`
	ErrorMessage    *string `json:"error_message"`
}

type doorTestMember struct {
	ID         int64               `json:"id"`
	Name       string              `json:"name"`
	USN        string              `json:"usn"`
	Year       *int                `json:"year"`
	Email      string              `json:"email"`
	Slot       int                 `json:"slot"`
	IsActive   bool                `json:"is_active"`
	Status     string              `json:"status"`
	Enrollment *doorTestEnrollment `json:"enrollment"`
}

type doorTestMemberEnvelope struct {
	Success    bool                `json:"success"`
	Member     doorTestMember      `json:"member"`
	Enrollment *doorTestEnrollment `json:"enrollment"`
	Status     string              `json:"status"`
	Message    string              `json:"message"`
}

type doorTestDeviceEnvelope struct {
	Success         bool                `json:"success"`
	Action          string              `json:"action"`
	SessionUID      string              `json:"session_uid"`
	FingerprintSlot *int                `json:"fingerprint_slot"`
	ReaderKey       *string             `json:"reader_key"`
	Enrollment      *doorTestEnrollment `json:"enrollment"`
}

type doorTestSlotsEnvelope struct {
	Success bool  `json:"success"`
	Slots   []int `json:"slots"`
}

type doorTestAccessEnvelope struct {
	Success bool   `json:"success"`
	Outcome string `json:"outcome"`
}

type doorTestImportEnvelope struct {
	Success  bool `json:"success"`
	Imported int  `json:"imported"`
	Skipped  int  `json:"skipped"`
}

type doorTestLogItem struct {
	ID         int64     `json:"id"`
	Name       string    `json:"name"`
	USN        string    `json:"usn"`
	Slot       int       `json:"slot"`
	MemberID   *int64    `json:"member_id"`
	OccurredAt time.Time `json:"occurred_at"`
	Date       string    `json:"date"`
	Time       string    `json:"time"`
}

type doorTestLogEnvelope struct {
	Success  bool              `json:"success"`
	Items    []doorTestLogItem `json:"items"`
	Total    int64             `json:"total"`
	Page     int               `json:"page"`
	PageSize int               `json:"page_size"`
}

type doorTestEnv struct {
	*authTestEnv
	adminToken  string
	memberToken string
	deviceKey   string
	device      models.DeviceRegistration
}

func doorTestCreateSession(t *testing.T, env *authTestEnv, user models.User) string {
	t.Helper()
	token := fmt.Sprintf("door-test-session-%d-%d", user.ID, time.Now().UnixNano())
	expires := time.Now().UTC().Add(time.Hour)
	session := models.Session{
		UserID:       user.ID,
		TokenDigest:  env.security.TokenDigest(token),
		LastActiveAt: time.Now().UTC(),
		ExpiresAt:    &expires,
	}
	if err := env.db.DB.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}
	return token
}

func newDoorTestEnv(t *testing.T) *doorTestEnv {
	t.Helper()
	base := newAuthTestEnv(t)
	adminUser, _ := createAuthTestAdmin(t, base)
	adminToken := doorTestCreateSession(t, base, adminUser)
	suffix := time.Now().UnixNano()
	memberUser := models.User{
		Email:  fmt.Sprintf("door-member-%d@example.com", suffix),
		Role:   "member",
		Active: true,
	}
	if err := base.db.DB.Create(&memberUser).Error; err != nil {
		t.Fatalf("create member user: %v", err)
	}
	memberToken := doorTestCreateSession(t, base, memberUser)
	deviceKey := fmt.Sprintf("door-test-key-%d", suffix)
	device := models.DeviceRegistration{
		DeviceUID:    fmt.Sprintf("door-test-%d", suffix),
		Name:         "Door Test Terminal",
		DeviceType:   doorDeviceType,
		APIKeyDigest: hashDeviceAPIKey(deviceKey),
		Status:       deviceStatusActive,
	}
	if err := base.db.DB.Create(&device).Error; err != nil {
		t.Fatalf("create door device: %v", err)
	}
	if err := base.db.DB.Model(&models.DeviceRegistration{}).
		Where("device_type = ? AND id <> ?", doorDeviceType, device.ID).
		Update("status", "inactive").Error; err != nil {
		t.Fatalf("deactivate prior door devices: %v", err)
	}
	t.Cleanup(func() {
		base.db.DB.Delete(&models.DeviceRegistration{}, device.ID)
	})
	return &doorTestEnv{
		authTestEnv: base,
		adminToken:  adminToken,
		memberToken: memberToken,
		deviceKey:   deviceKey,
		device:      device,
	}
}

func (e *doorTestEnv) request(t *testing.T, method, path, bearer, deviceKey string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request: %v", err)
		}
		reader = bytes.NewReader(encoded)
	}
	request := httptest.NewRequest(method, path, reader)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if bearer != "" {
		request.Header.Set("Authorization", "Bearer "+bearer)
	}
	if deviceKey != "" {
		request.Header.Set("X-Device-Token", deviceKey)
	}
	recorder := httptest.NewRecorder()
	e.router.ServeHTTP(recorder, request)
	return recorder
}

func (e *doorTestEnv) createMember(t *testing.T, name, usn string, year *int, email string) doorTestMember {
	t.Helper()
	recorder := e.request(t, http.MethodPost, "/api/v1/door-access/members", e.adminToken, "", map[string]any{
		"name":  name,
		"usn":   usn,
		"year":  year,
		"email": email,
	})
	if recorder.Code != http.StatusCreated {
		t.Fatalf("create door member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	envelope := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if envelope.Member.ID == 0 {
		t.Fatalf("create door member: missing member in %s", recorder.Body.String())
	}
	return envelope.Member
}

func (e *doorTestEnv) createMemberWithExistingSlot(t *testing.T, name, usn string, slot int) doorTestMember {
	t.Helper()
	recorder := e.request(t, http.MethodPost, "/api/v1/door-access/members", e.adminToken, "", map[string]any{
		"name":                      name,
		"usn":                       usn,
		"existing_fingerprint_slot": slot,
	})
	if recorder.Code != http.StatusCreated {
		t.Fatalf("create linked door member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	envelope := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if envelope.Member.ID == 0 {
		t.Fatalf("create linked door member: missing member in %s", recorder.Body.String())
	}
	return envelope.Member
}

func (e *doorTestEnv) enrollMember(t *testing.T, member doorTestMember) doorTestEnrollment {
	t.Helper()
	recorder := e.request(t, http.MethodGet, "/api/v1/door-terminal/enrollment-session", "", e.deviceKey, nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("poll door enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	poll := authTestDecode[doorTestDeviceEnvelope](t, recorder)
	if poll.Action != "enroll" {
		t.Fatalf("poll door enrollment: action = %q body %s", poll.Action, recorder.Body.String())
	}
	sessionUID := poll.SessionUID
	if sessionUID == "" && poll.Enrollment != nil {
		sessionUID = poll.Enrollment.SessionUID
	}
	if sessionUID == "" {
		t.Fatalf("poll door enrollment: missing session uid")
	}
	recorder = e.request(t, http.MethodPost, "/api/v1/door-terminal/enrollment-sessions/"+sessionUID+"/claim", "", e.deviceKey, map[string]any{})
	if recorder.Code != http.StatusOK {
		t.Fatalf("claim door enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = e.request(t, http.MethodPost, "/api/v1/door-terminal/enrollment-sessions/"+sessionUID+"/complete", "", e.deviceKey, map[string]any{
		"fingerprint_slot": member.Slot,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("complete door enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	completed := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if completed.Enrollment == nil {
		t.Fatalf("complete door enrollment: missing enrollment")
	}
	return *completed.Enrollment
}

func (e *doorTestEnv) doorUsedSlots(t *testing.T) map[int]bool {
	t.Helper()
	used := map[int]bool{}
	var memberSlots []int
	if err := e.db.DB.Model(&models.DoorMember{}).Pluck("slot", &memberSlots).Error; err != nil {
		t.Fatalf("load member slots: %v", err)
	}
	for _, slot := range memberSlots {
		used[slot] = true
	}
	var blockedSlots []int
	if err := e.db.DB.Model(&models.DoorBlockedSlot{}).Pluck("slot", &blockedSlots).Error; err != nil {
		t.Fatalf("load blocked slots: %v", err)
	}
	for _, slot := range blockedSlots {
		used[slot] = true
	}
	return used
}

func (e *doorTestEnv) firstFreeEnrollSlot(t *testing.T) int {
	t.Helper()
	used := e.doorUsedSlots(t)
	for slot := DoorFirstEnrollSlot; slot <= doorSlotMax; slot++ {
		if !used[slot] {
			return slot
		}
	}
	t.Fatalf("expected a free enrollment slot from %d", DoorFirstEnrollSlot)
	return 0
}

func (e *doorTestEnv) freeManualSlots(t *testing.T, count int) []int {
	t.Helper()
	used := e.doorUsedSlots(t)
	free := make([]int, 0, count)
	for slot := doorExistingSlotMin; slot <= doorExistingSlotMax && len(free) < count; slot++ {
		if !used[slot] {
			free = append(free, slot)
		}
	}
	if len(free) < count {
		t.Fatalf("expected at least %d free manual door slots, got %d", count, len(free))
	}
	return free
}

func (e *doorTestEnv) freeSlots(t *testing.T, count int) []int {
	t.Helper()
	used := e.doorUsedSlots(t)
	free := make([]int, 0, count)
	for slot := doorSlotMin; slot <= doorSlotMax && len(free) < count; slot++ {
		if !used[slot] {
			free = append(free, slot)
		}
	}
	if len(free) < count {
		t.Fatalf("expected at least %d free door slots, got %d", count, len(free))
	}
	return free
}

func doorTestHasSlot(slots []int, slot int) bool {
	for _, value := range slots {
		if value == slot {
			return true
		}
	}
	return false
}

func TestDoorAccessMemberLifecycleIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	name := fmt.Sprintf("Door Lifecycle %d", suffix)
	usn := fmt.Sprintf("DOORLIFE%d", suffix)
	year := 2
	member := env.createMember(t, name, usn, &year, fmt.Sprintf("door-life-%d@example.com", suffix))
	t.Cleanup(func() {
		env.db.DB.Where("member_id = ?", member.ID).Delete(&models.DoorEnrollmentSession{})
		env.db.DB.Where("id = ?", member.ID).Delete(&models.DoorMember{})
	})
	if member.Slot < doorSlotMin || member.Slot > doorSlotMax {
		t.Fatalf("unexpected slot %d", member.Slot)
	}
	if member.Status != doorMemberStatusPending {
		t.Fatalf("expected pending member, got %q", member.Status)
	}
	if member.Enrollment == nil || member.Enrollment.SessionUID == "" {
		t.Fatalf("expected create to return an enrollment session")
	}

	recorder := env.request(t, http.MethodPost, "/api/v1/door-access/members", env.adminToken, "", map[string]any{
		"name": "Door Duplicate",
		"usn":  strings.ToLower(usn),
	})
	if recorder.Code != http.StatusConflict {
		t.Fatalf("duplicate USN: expected 409, got %d body %s", recorder.Code, recorder.Body.String())
	}

	recorder = env.request(t, http.MethodPatch, fmt.Sprintf("/api/v1/door-access/members/%d", member.ID), env.adminToken, "", map[string]any{
		"name":      name + " Renamed",
		"year":      3,
		"email":     fmt.Sprintf("door-life-renamed-%d@example.com", suffix),
		"is_active": true,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("patch door member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	updated := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if updated.Member.Name != name+" Renamed" {
		t.Fatalf("patch door member: name = %q", updated.Member.Name)
	}
	if updated.Member.Year == nil || *updated.Member.Year != 3 {
		t.Fatalf("patch door member: year = %v", updated.Member.Year)
	}

	enrollment := env.enrollMember(t, member)
	if enrollment.Status != doorSessionStatusCompleted {
		t.Fatalf("expected completed enrollment, got %q", enrollment.Status)
	}
	var stored models.DoorMember
	if err := env.db.DB.First(&stored, member.ID).Error; err != nil {
		t.Fatalf("load enrolled member: %v", err)
	}
	if stored.Status != doorMemberStatusEnrolled {
		t.Fatalf("expected enrolled member, got %q", stored.Status)
	}

	recorder = env.request(t, http.MethodGet, "/api/v1/door-terminal/authorized-slots", "", env.deviceKey, nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("authorized slots: status %d body %s", recorder.Code, recorder.Body.String())
	}
	slots := authTestDecode[doorTestSlotsEnvelope](t, recorder)
	if !doorTestHasSlot(slots.Slots, member.Slot) {
		t.Fatalf("authorized slots missing %d: %v", member.Slot, slots.Slots)
	}

	recorder = env.request(t, http.MethodPatch, fmt.Sprintf("/api/v1/door-access/members/%d", member.ID), env.adminToken, "", map[string]any{
		"is_active": false,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("disable door member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-terminal/authorized-slots", "", env.deviceKey, nil)
	slots = authTestDecode[doorTestSlotsEnvelope](t, recorder)
	if doorTestHasSlot(slots.Slots, member.Slot) {
		t.Fatalf("disabled member slot %d should not be authorized: %v", member.Slot, slots.Slots)
	}

	recorder = env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/door-access/members/%d", member.ID), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("delete door member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	deleted := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if deleted.Status != "deleting" {
		t.Fatalf("delete door member: status = %q", deleted.Status)
	}

	recorder = env.request(t, http.MethodGet, "/api/v1/door-terminal/enrollment-session", "", env.deviceKey, nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("poll delete enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	poll := authTestDecode[doorTestDeviceEnvelope](t, recorder)
	if poll.Action != "delete" {
		t.Fatalf("poll delete enrollment: action = %q body %s", poll.Action, recorder.Body.String())
	}
	sessionUID := poll.SessionUID
	if sessionUID == "" && poll.Enrollment != nil {
		sessionUID = poll.Enrollment.SessionUID
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/enrollment-sessions/"+sessionUID+"/claim", "", env.deviceKey, map[string]any{})
	if recorder.Code != http.StatusOK {
		t.Fatalf("claim delete enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/enrollment-sessions/"+sessionUID+"/complete", "", env.deviceKey, map[string]any{})
	if recorder.Code != http.StatusOK {
		t.Fatalf("complete delete enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	var count int64
	if err := env.db.DB.Model(&models.DoorMember{}).Where("id = ?", member.ID).Count(&count).Error; err != nil {
		t.Fatalf("count deleted member: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected member to be hard deleted, count = %d", count)
	}
}

func TestDoorAccessForceDeleteAndSlotAllocationIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	first := env.createMember(t, fmt.Sprintf("Door Force %d", suffix), fmt.Sprintf("DOORFORCE%d", suffix), nil, "")
	recorder := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/door-access/members/%d?force=true", first.ID), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("force delete: status %d body %s", recorder.Code, recorder.Body.String())
	}
	deleted := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if deleted.Status != "deleted" {
		t.Fatalf("force delete: status = %q", deleted.Status)
	}
	var blocked models.DoorBlockedSlot
	if err := env.db.DB.Where("slot = ?", first.Slot).First(&blocked).Error; err != nil {
		t.Fatalf("expected blocked slot %d: %v", first.Slot, err)
	}
	t.Cleanup(func() {
		env.db.DB.Where("slot = ?", first.Slot).Delete(&models.DoorBlockedSlot{})
	})
	second := env.createMember(t, fmt.Sprintf("Door Alloc B %d", suffix), fmt.Sprintf("DOORALLOCB%d", suffix), nil, "")
	if second.Slot == first.Slot {
		t.Fatalf("slot allocation reused force-deleted slot %d", first.Slot)
	}
	third := env.createMember(t, fmt.Sprintf("Door Alloc C %d", suffix), fmt.Sprintf("DOORALLOCC%d", suffix), nil, "")
	if third.Slot == first.Slot || third.Slot == second.Slot {
		t.Fatalf("slot allocation repeated a slot: first=%d second=%d third=%d", first.Slot, second.Slot, third.Slot)
	}
	t.Cleanup(func() {
		env.db.DB.Where("id IN ?", []int64{second.ID, third.ID}).Delete(&models.DoorMember{})
		env.db.DB.Where("member_id IN ?", []int64{second.ID, third.ID}).Delete(&models.DoorEnrollmentSession{})
	})
}

func TestDoorEnrollmentSlotAllocationStartsAt41Integration(t *testing.T) {
	env := newDoorTestEnv(t)
	clearDoorData := func() {
		t.Helper()
		for _, statement := range []string{
			"DELETE FROM door_enrollment_sessions",
			"DELETE FROM door_members",
			"DELETE FROM door_blocked_slots",
		} {
			if err := env.db.DB.Exec(statement).Error; err != nil {
				t.Fatalf("clear door data (%s): %v", statement, err)
			}
		}
	}
	clearDoorData()
	t.Cleanup(clearDoorData)

	suffix := time.Now().UnixNano()
	first := env.createMember(t, fmt.Sprintf("Door Start %d", suffix), fmt.Sprintf("DOORSTART%d", suffix), nil, "")
	if first.Slot != DoorFirstEnrollSlot {
		t.Fatalf("first enrollment slot = %d, want %d", first.Slot, DoorFirstEnrollSlot)
	}
	second := env.createMember(t, fmt.Sprintf("Door Start B %d", suffix), fmt.Sprintf("DOORSTARTB%d", suffix), nil, "")
	if second.Slot != DoorFirstEnrollSlot+1 {
		t.Fatalf("second enrollment slot = %d, want %d", second.Slot, DoorFirstEnrollSlot+1)
	}
	recorder := env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/door-access/members/%d?force=true", first.ID), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("force delete first member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	var blocked models.DoorBlockedSlot
	if err := env.db.DB.Where("slot = ?", first.Slot).First(&blocked).Error; err != nil {
		t.Fatalf("expected blocked slot %d: %v", first.Slot, err)
	}
	third := env.createMember(t, fmt.Sprintf("Door Start C %d", suffix), fmt.Sprintf("DOORSTARTC%d", suffix), nil, "")
	if third.Slot != DoorFirstEnrollSlot+2 {
		t.Fatalf("third enrollment slot = %d, want %d (blocked slot %d must be skipped)", third.Slot, DoorFirstEnrollSlot+2, first.Slot)
	}
}

func TestDoorAccessExistingSlotLinkIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	slots := env.freeManualSlots(t, 2)
	suffix := time.Now().UnixNano()
	linked := env.createMemberWithExistingSlot(t, fmt.Sprintf("Door Linked %d", suffix), fmt.Sprintf("DOORLINKED%d", suffix), slots[0])
	if linked.Slot != slots[0] {
		t.Fatalf("linked slot = %d, want %d", linked.Slot, slots[0])
	}
	if linked.Status != doorMemberStatusEnrolled {
		t.Fatalf("linked status = %q, want %q", linked.Status, doorMemberStatusEnrolled)
	}
	if linked.Enrollment != nil {
		t.Fatalf("linked member should not have an enrollment session, got %+v", linked.Enrollment)
	}
	var sessionCount int64
	if err := env.db.DB.Model(&models.DoorEnrollmentSession{}).
		Where("member_id = ?", linked.ID).Count(&sessionCount).Error; err != nil {
		t.Fatalf("count linked sessions: %v", err)
	}
	if sessionCount != 0 {
		t.Fatalf("linked member has %d enrollment sessions, want 0", sessionCount)
	}
	recorder := env.request(t, http.MethodGet, "/api/v1/door-terminal/authorized-slots", "", env.deviceKey, nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("authorized slots after link: status %d body %s", recorder.Code, recorder.Body.String())
	}
	authorized := authTestDecode[doorTestSlotsEnvelope](t, recorder)
	if !doorTestHasSlot(authorized.Slots, slots[0]) {
		t.Fatalf("authorized slots missing linked slot %d: %v", slots[0], authorized.Slots)
	}

	edited := env.createMember(t, fmt.Sprintf("Door Edit Link %d", suffix), fmt.Sprintf("DOOREDIT%d", suffix), nil, "")
	editSlot := slots[1]
	recorder = env.request(t, http.MethodPatch, fmt.Sprintf("/api/v1/door-access/members/%d", edited.ID), env.adminToken, "", map[string]any{
		"existing_fingerprint_slot": editSlot,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("link slot on edit: status %d body %s", recorder.Code, recorder.Body.String())
	}
	updated := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if updated.Member.Slot != editSlot {
		t.Fatalf("edited linked slot = %d, want %d", updated.Member.Slot, editSlot)
	}
	if updated.Member.Status != doorMemberStatusEnrolled {
		t.Fatalf("edited linked status = %q, want %q", updated.Member.Status, doorMemberStatusEnrolled)
	}
	var activeCount int64
	if err := env.db.DB.Model(&models.DoorEnrollmentSession{}).
		Where("member_id = ? AND is_active = true", edited.ID).Count(&activeCount).Error; err != nil {
		t.Fatalf("count active edited sessions: %v", err)
	}
	if activeCount != 0 {
		t.Fatalf("edited linked member has %d active sessions, want 0", activeCount)
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-terminal/authorized-slots", "", env.deviceKey, nil)
	authorized = authTestDecode[doorTestSlotsEnvelope](t, recorder)
	if !doorTestHasSlot(authorized.Slots, editSlot) {
		t.Fatalf("authorized slots missing edited link %d: %v", editSlot, authorized.Slots)
	}
	t.Cleanup(func() {
		for _, id := range []int64{linked.ID, edited.ID} {
			env.db.DB.Where("member_id = ?", id).Delete(&models.DoorEnrollmentSession{})
			env.db.DB.Where("id = ?", id).Delete(&models.DoorMember{})
		}
	})
}

func TestDoorAccessExistingSlotDuplicateRejectedIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	slot := env.freeManualSlots(t, 1)[0]
	suffix := time.Now().UnixNano()
	first := env.createMemberWithExistingSlot(t, fmt.Sprintf("Door Duplicate Link %d", suffix), fmt.Sprintf("DOORDUPL%d", suffix), slot)
	recorder := env.request(t, http.MethodPost, "/api/v1/door-access/members", env.adminToken, "", map[string]any{
		"name":                      fmt.Sprintf("Door Duplicate Link B %d", suffix),
		"usn":                       fmt.Sprintf("DOORDUPLB%d", suffix),
		"existing_fingerprint_slot": slot,
	})
	if recorder.Code != http.StatusConflict {
		t.Fatalf("duplicate linked slot create: status %d body %s", recorder.Code, recorder.Body.String())
	}
	createResult := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if !strings.Contains(strings.ToLower(createResult.Message), "already linked") {
		t.Fatalf("duplicate linked slot create message = %q", createResult.Message)
	}

	second := env.createMember(t, fmt.Sprintf("Door Duplicate Link C %d", suffix), fmt.Sprintf("DOORDUPLC%d", suffix), nil, "")
	recorder = env.request(t, http.MethodPatch, fmt.Sprintf("/api/v1/door-access/members/%d", second.ID), env.adminToken, "", map[string]any{
		"existing_fingerprint_slot": slot,
	})
	if recorder.Code != http.StatusConflict {
		t.Fatalf("duplicate linked slot edit: status %d body %s", recorder.Code, recorder.Body.String())
	}
	editResult := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if !strings.Contains(strings.ToLower(editResult.Message), "already linked") {
		t.Fatalf("duplicate linked slot edit message = %q", editResult.Message)
	}
	var stored models.DoorMember
	if err := env.db.DB.First(&stored, second.ID).Error; err != nil {
		t.Fatalf("load rejected member: %v", err)
	}
	if stored.Slot == slot {
		t.Fatalf("rejected edit still changed slot to %d", slot)
	}
	t.Cleanup(func() {
		for _, id := range []int64{first.ID, second.ID} {
			env.db.DB.Where("member_id = ?", id).Delete(&models.DoorEnrollmentSession{})
			env.db.DB.Where("id = ?", id).Delete(&models.DoorMember{})
		}
	})
}

func TestDoorTerminalImportIdempotentIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	slots := env.freeSlots(t, 3)
	suffix := time.Now().UnixNano()
	firstUSN := fmt.Sprintf("IMPONE%d", suffix)
	secondUSN := fmt.Sprintf("IMPTWO%d", suffix)
	payload := map[string]any{
		"members": []map[string]any{
			{
				"slot":  slots[0],
				"name":  fmt.Sprintf("Import One %d", suffix),
				"usn":   firstUSN,
				"year":  "1st Year",
				"email": fmt.Sprintf("import-one-%d@example.com", suffix),
			},
			{
				"slot":  slots[1],
				"name":  fmt.Sprintf("Import Two %d", suffix),
				"usn":   secondUSN,
				"year":  "2nd Year",
				"email": fmt.Sprintf("import-two-%d@example.com", suffix),
			},
			{
				"slot": slots[2],
				"name": fmt.Sprintf("Import Duplicate %d", suffix),
				"usn":  firstUSN,
				"year": "3rd Year",
			},
		},
	}
	t.Cleanup(func() {
		env.db.DB.Where("usn IN ?", []string{firstUSN, secondUSN}).Delete(&models.DoorMember{})
	})
	recorder := env.request(t, http.MethodPost, "/api/v1/door-terminal/import", "", env.deviceKey, payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[doorTestImportEnvelope](t, recorder)
	if result.Imported != 2 || result.Skipped != 1 {
		t.Fatalf("import counts: imported=%d skipped=%d body %s", result.Imported, result.Skipped, recorder.Body.String())
	}
	var first models.DoorMember
	if err := env.db.DB.Where("usn = ?", firstUSN).First(&first).Error; err != nil {
		t.Fatalf("load imported member: %v", err)
	}
	if first.Status != doorMemberStatusEnrolled || !first.IsActive {
		t.Fatalf("imported member status=%q active=%v", first.Status, first.IsActive)
	}
	if first.Year == nil || *first.Year != 1 {
		t.Fatalf("imported year = %v", first.Year)
	}
	var second models.DoorMember
	if err := env.db.DB.Where("usn = ?", secondUSN).First(&second).Error; err != nil {
		t.Fatalf("load second imported member: %v", err)
	}
	if second.Year == nil || *second.Year != 2 {
		t.Fatalf("second imported year = %v", second.Year)
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/import", "", env.deviceKey, payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("repeat import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result = authTestDecode[doorTestImportEnvelope](t, recorder)
	if result.Imported != 0 || result.Skipped != 3 {
		t.Fatalf("repeat import counts: imported=%d skipped=%d", result.Imported, result.Skipped)
	}
	var count int64
	if err := env.db.DB.Model(&models.DoorMember{}).Where("usn = ?", firstUSN).Count(&count).Error; err != nil {
		t.Fatalf("count imported member: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected one member for imported USN, count = %d", count)
	}
}

func TestDoorTerminalImportBlankUSNIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	slots := env.freeSlots(t, 2)
	suffix := time.Now().UnixNano()
	payload := map[string]any{
		"members": []map[string]any{
			{
				"slot":    slots[0],
				"name":    fmt.Sprintf("Blank USN One %d", suffix),
				"usn":     "",
				"year":    "",
				"email":   "",
				"enabled": true,
			},
			{
				"slot":  slots[1],
				"name":  fmt.Sprintf("Blank USN Two %d", suffix),
				"usn":   "",
				"year":  "",
				"email": "",
			},
		},
	}
	t.Cleanup(func() {
		env.db.DB.Where("slot IN ?", slots).Delete(&models.DoorMember{})
	})
	recorder := env.request(t, http.MethodPost, "/api/v1/door-terminal/import", "", env.deviceKey, payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("blank USN import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[doorTestImportEnvelope](t, recorder)
	if !result.Success || result.Imported != 2 || result.Skipped != 0 {
		t.Fatalf("blank USN import counts: %+v body %s", result, recorder.Body.String())
	}
	var members []models.DoorMember
	if err := env.db.DB.Where("slot IN ?", slots).Order("slot ASC").Find(&members).Error; err != nil {
		t.Fatalf("load blank USN members: %v", err)
	}
	if len(members) != 2 {
		t.Fatalf("expected 2 blank USN members, got %d", len(members))
	}
	for _, member := range members {
		if member.USN != "" || member.Email != "" || member.Year != nil {
			t.Fatalf("blank fields were not preserved: %+v", member)
		}
		if member.Status != doorMemberStatusEnrolled || !member.IsActive {
			t.Fatalf("blank USN member status=%q active=%v", member.Status, member.IsActive)
		}
	}
}

func TestDoorTerminalImportUnnamedSlotDisabledIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	slot := env.freeSlots(t, 1)[0]
	payload := map[string]any{
		"members": []map[string]any{
			{
				"slot":    slot,
				"name":    fmt.Sprintf("Unnamed slot %d", slot),
				"usn":     "",
				"year":    "",
				"email":   "",
				"enabled": false,
			},
		},
	}
	t.Cleanup(func() {
		env.db.DB.Where("slot = ?", slot).Delete(&models.DoorMember{})
	})
	recorder := env.request(t, http.MethodPost, "/api/v1/door-terminal/import", "", env.deviceKey, payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("unnamed slot import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[doorTestImportEnvelope](t, recorder)
	if !result.Success || result.Imported != 1 || result.Skipped != 0 {
		t.Fatalf("unnamed slot import counts: %+v body %s", result, recorder.Body.String())
	}
	var stored models.DoorMember
	if err := env.db.DB.Where("slot = ?", slot).First(&stored).Error; err != nil {
		t.Fatalf("load unnamed slot member: %v", err)
	}
	if stored.Status != doorMemberStatusEnrolled {
		t.Fatalf("unnamed slot status = %q, want %q", stored.Status, doorMemberStatusEnrolled)
	}
	if stored.IsActive {
		t.Fatal("unnamed slot member must be created disabled")
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-terminal/authorized-slots", "", env.deviceKey, nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("authorized slots after unnamed import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	authorized := authTestDecode[doorTestSlotsEnvelope](t, recorder)
	if doorTestHasSlot(authorized.Slots, slot) {
		t.Fatalf("disabled unnamed slot %d must not be authorized: %v", slot, authorized.Slots)
	}

	recorder = env.request(t, http.MethodGet, "/api/v1/door-access/members", env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("member list after unnamed import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	var list struct {
		Success bool             `json:"success"`
		Members []doorTestMember `json:"members"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode member list: %v body %s", err, recorder.Body.String())
	}
	found := false
	for _, member := range list.Members {
		if member.ID == stored.ID {
			found = true
			if member.IsActive {
				t.Fatal("member list shows the unnamed slot member as active")
			}
		}
	}
	if !found {
		t.Fatalf("member list does not include unnamed slot member %d", stored.ID)
	}

	recorder = env.request(t, http.MethodPatch, fmt.Sprintf("/api/v1/door-access/members/%d", stored.ID), env.adminToken, "", map[string]any{
		"is_active": true,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("enable unnamed slot member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-terminal/authorized-slots", "", env.deviceKey, nil)
	authorized = authTestDecode[doorTestSlotsEnvelope](t, recorder)
	if !doorTestHasSlot(authorized.Slots, slot) {
		t.Fatalf("enabled imported slot %d missing from authorized slots: %v", slot, authorized.Slots)
	}
}

func TestDoorTerminalImportMixedBatchIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	slots := env.freeSlots(t, 4)
	suffix := time.Now().UnixNano()
	namedUSN := fmt.Sprintf("IMPMIX%d", suffix)
	payload := map[string]any{
		"members": []map[string]any{
			{
				"slot":    slots[0],
				"name":    fmt.Sprintf("Mixed Named %d", suffix),
				"usn":     namedUSN,
				"year":    "2nd Year",
				"email":   fmt.Sprintf("mixed-named-%d@example.com", suffix),
				"enabled": true,
			},
			{
				"slot":    slots[1],
				"name":    fmt.Sprintf("Unnamed slot %d", slots[1]),
				"usn":     "",
				"year":    "",
				"email":   "",
				"enabled": false,
			},
			{
				"slot":  slots[2],
				"name":  fmt.Sprintf("Mixed Blank USN %d", suffix),
				"usn":   "",
				"year":  "",
				"email": "",
			},
			{
				"slot":  slots[3],
				"name":  fmt.Sprintf("Mixed Duplicate USN %d", suffix),
				"usn":   namedUSN,
				"year":  "",
				"email": "",
			},
			{
				"slot": 0,
				"name": fmt.Sprintf("Mixed Invalid Slot %d", suffix),
				"usn":  fmt.Sprintf("IMPBAD%d", suffix),
			},
		},
	}
	t.Cleanup(func() {
		env.db.DB.Where("slot IN ?", slots).Delete(&models.DoorMember{})
	})
	recorder := env.request(t, http.MethodPost, "/api/v1/door-terminal/import", "", env.deviceKey, payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("mixed import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[doorTestImportEnvelope](t, recorder)
	if !result.Success || result.Imported != 3 || result.Skipped != 2 {
		t.Fatalf("mixed import counts: imported=%d skipped=%d body %s", result.Imported, result.Skipped, recorder.Body.String())
	}
	var named models.DoorMember
	if err := env.db.DB.Where("slot = ?", slots[0]).First(&named).Error; err != nil {
		t.Fatalf("load mixed named member: %v", err)
	}
	if !named.IsActive || named.Status != doorMemberStatusEnrolled || named.USN != namedUSN {
		t.Fatalf("mixed named member = %+v", named)
	}
	var unnamed models.DoorMember
	if err := env.db.DB.Where("slot = ?", slots[1]).First(&unnamed).Error; err != nil {
		t.Fatalf("load mixed unnamed member: %v", err)
	}
	if unnamed.IsActive {
		t.Fatal("mixed unnamed member must be disabled")
	}
	var blank models.DoorMember
	if err := env.db.DB.Where("slot = ?", slots[2]).First(&blank).Error; err != nil {
		t.Fatalf("load mixed blank USN member: %v", err)
	}
	if blank.USN != "" || !blank.IsActive {
		t.Fatalf("mixed blank USN member = %+v", blank)
	}
	var duplicateCount int64
	if err := env.db.DB.Model(&models.DoorMember{}).Where("slot = ?", slots[3]).Count(&duplicateCount).Error; err != nil {
		t.Fatalf("count duplicate USN slot: %v", err)
	}
	if duplicateCount != 0 {
		t.Fatalf("duplicate USN item created a member in slot %d", slots[3])
	}

	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/import", "", env.deviceKey, payload)
	if recorder.Code != http.StatusOK {
		t.Fatalf("repeat mixed import: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result = authTestDecode[doorTestImportEnvelope](t, recorder)
	if !result.Success || result.Imported != 0 || result.Skipped != 5 {
		t.Fatalf("repeat mixed import counts: imported=%d skipped=%d body %s", result.Imported, result.Skipped, recorder.Body.String())
	}
	var memberCount int64
	if err := env.db.DB.Model(&models.DoorMember{}).Where("slot IN ?", slots).Count(&memberCount).Error; err != nil {
		t.Fatalf("count mixed members: %v", err)
	}
	if memberCount != 3 {
		t.Fatalf("repeat mixed import left %d members, want 3", memberCount)
	}
}

func TestDoorTerminalAccessAndLogSnapshotsIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	originalName := fmt.Sprintf("Door Snapshot %d", suffix)
	member := env.createMember(t, originalName, fmt.Sprintf("DOORSNAP%d", suffix), nil, "")
	env.enrollMember(t, member)
	idempotencyKey := fmt.Sprintf("door-access-%d", suffix)
	capturedAt := time.Now().UTC().Add(-time.Minute).Format(time.RFC3339)
	recorder := env.request(t, http.MethodPost, "/api/v1/door-terminal/access", "", env.deviceKey, map[string]any{
		"idempotency_key":  idempotencyKey,
		"fingerprint_slot": member.Slot,
		"captured_at":      capturedAt,
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("door access: status %d body %s", recorder.Code, recorder.Body.String())
	}
	access := authTestDecode[doorTestAccessEnvelope](t, recorder)
	if access.Outcome != "granted" {
		t.Fatalf("door access outcome = %q", access.Outcome)
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/access", "", env.deviceKey, map[string]any{
		"idempotency_key":  idempotencyKey,
		"fingerprint_slot": member.Slot,
	})
	access = authTestDecode[doorTestAccessEnvelope](t, recorder)
	if access.Outcome != "duplicate" {
		t.Fatalf("duplicate access outcome = %q", access.Outcome)
	}
	var logCount int64
	if err := env.db.DB.Model(&models.DoorAccessLog{}).Where("idempotency_key = ?", idempotencyKey).Count(&logCount).Error; err != nil {
		t.Fatalf("count door logs: %v", err)
	}
	if logCount != 1 {
		t.Fatalf("expected one door log, got %d", logCount)
	}
	unknownSlot := env.freeSlots(t, 1)[0]
	unknownKey := fmt.Sprintf("door-unknown-%d", suffix)
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/access", "", env.deviceKey, map[string]any{
		"idempotency_key":  unknownKey,
		"fingerprint_slot": unknownSlot,
	})
	access = authTestDecode[doorTestAccessEnvelope](t, recorder)
	if access.Outcome != "unknown_slot" {
		t.Fatalf("unknown slot outcome = %q", access.Outcome)
	}
	if err := env.db.DB.Model(&models.DoorAccessLog{}).Where("idempotency_key = ?", unknownKey).Count(&logCount).Error; err != nil {
		t.Fatalf("count unknown slot logs: %v", err)
	}
	if logCount != 0 {
		t.Fatalf("unknown slot inserted %d logs", logCount)
	}
	recorder = env.request(t, http.MethodPatch, fmt.Sprintf("/api/v1/door-access/members/%d", member.ID), env.adminToken, "", map[string]any{
		"name": originalName + " Edited",
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("rename member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-access/logs?q="+url.QueryEscape(originalName), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("log search: status %d body %s", recorder.Code, recorder.Body.String())
	}
	logs := authTestDecode[doorTestLogEnvelope](t, recorder)
	if logs.Total != 1 || len(logs.Items) != 1 {
		t.Fatalf("log search: total=%d items=%d", logs.Total, len(logs.Items))
	}
	if logs.Items[0].Name != originalName {
		t.Fatalf("log snapshot name = %q", logs.Items[0].Name)
	}
	if len(logs.Items[0].Date) != 10 || len(logs.Items[0].Time) != 8 {
		t.Fatalf("log date/time = %q %q", logs.Items[0].Date, logs.Items[0].Time)
	}
	recorder = env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/door-access/members/%d?force=true", member.ID), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("force delete snapshot member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	var storedLog models.DoorAccessLog
	if err := env.db.DB.Where("idempotency_key = ?", idempotencyKey).First(&storedLog).Error; err != nil {
		t.Fatalf("load stored log: %v", err)
	}
	if storedLog.MemberID != nil {
		t.Fatalf("expected log member_id to be null after delete, got %d", *storedLog.MemberID)
	}
	if storedLog.NameSnapshot != originalName {
		t.Fatalf("stored snapshot changed: %q", storedLog.NameSnapshot)
	}
	t.Cleanup(func() {
		env.db.DB.Where("idempotency_key = ?", idempotencyKey).Delete(&models.DoorAccessLog{})
		env.db.DB.Where("slot = ?", member.Slot).Delete(&models.DoorBlockedSlot{})
	})
}

func TestDoorAccessLogFiltersIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	prefix := "door-filter-test-"
	if err := env.db.DB.Where("idempotency_key LIKE ?", prefix+"%").Delete(&models.DoorAccessLog{}).Error; err != nil {
		t.Fatalf("clear prior filter logs: %v", err)
	}
	aliceName := fmt.Sprintf("Alice Filter %d", suffix)
	bobName := fmt.Sprintf("Bob Filter %d", suffix)
	carolName := fmt.Sprintf("Carol Filter %d", suffix)
	aliceUSN := fmt.Sprintf("ALICEFILTER%d", suffix)
	bobUSN := fmt.Sprintf("BOBFILTER%d", suffix)
	carolUSN := fmt.Sprintf("CAROLFILTER%d", suffix)
	logs := []models.DoorAccessLog{
		{
			Slot:           1,
			NameSnapshot:   aliceName,
			USNSnapshot:    aliceUSN,
			OccurredAt:     time.Date(2031, 5, 10, 20, 0, 0, 0, time.UTC),
			ReceivedAt:     time.Now().UTC(),
			IdempotencyKey: prefix + fmt.Sprintf("%d-a", suffix),
			DeviceID:       env.device.ID,
		},
		{
			Slot:           2,
			NameSnapshot:   bobName,
			USNSnapshot:    bobUSN,
			OccurredAt:     time.Date(2031, 5, 10, 10, 0, 0, 0, time.UTC),
			ReceivedAt:     time.Now().UTC(),
			IdempotencyKey: prefix + fmt.Sprintf("%d-b", suffix),
			DeviceID:       env.device.ID,
		},
		{
			Slot:           3,
			NameSnapshot:   carolName,
			USNSnapshot:    carolUSN,
			OccurredAt:     time.Date(2031, 5, 9, 20, 0, 0, 0, time.UTC),
			ReceivedAt:     time.Now().UTC(),
			IdempotencyKey: prefix + fmt.Sprintf("%d-c", suffix),
			DeviceID:       env.device.ID,
		},
	}
	for i := range logs {
		if err := env.db.DB.Create(&logs[i]).Error; err != nil {
			t.Fatalf("create filter log: %v", err)
		}
	}
	t.Cleanup(func() {
		env.db.DB.Where("idempotency_key LIKE ?", prefix+"%").Delete(&models.DoorAccessLog{})
	})
	recorder := env.request(t, http.MethodGet, "/api/v1/door-access/logs?from=2031-05-10&to=2031-05-10&page=1&page_size=50", env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("date filter logs: status %d body %s", recorder.Code, recorder.Body.String())
	}
	result := authTestDecode[doorTestLogEnvelope](t, recorder)
	if result.Total != 2 || len(result.Items) != 2 {
		t.Fatalf("date filter: total=%d items=%d body %s", result.Total, len(result.Items), recorder.Body.String())
	}
	names := map[string]doorTestLogItem{}
	for _, item := range result.Items {
		names[item.Name] = item
	}
	bob, ok := names[bobName]
	if !ok {
		t.Fatalf("date filter missing bob: %v", names)
	}
	if bob.Date != "2031-05-10" || bob.Time != "15:30:00" {
		t.Fatalf("bob lab date/time = %q %q", bob.Date, bob.Time)
	}
	carol, ok := names[carolName]
	if !ok {
		t.Fatalf("date filter missing carol: %v", names)
	}
	if carol.Date != "2031-05-10" || carol.Time != "01:30:00" {
		t.Fatalf("carol lab date/time = %q %q", carol.Date, carol.Time)
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-access/logs?q="+url.QueryEscape(aliceName), env.adminToken, "", nil)
	result = authTestDecode[doorTestLogEnvelope](t, recorder)
	if result.Total != 1 || len(result.Items) != 1 || result.Items[0].Name != aliceName {
		t.Fatalf("name filter: total=%d items=%d body %s", result.Total, len(result.Items), recorder.Body.String())
	}
	if result.Items[0].Date != "2031-05-11" || result.Items[0].Time != "01:30:00" {
		t.Fatalf("alice lab date/time = %q %q", result.Items[0].Date, result.Items[0].Time)
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-access/logs?q="+bobUSN, env.adminToken, "", nil)
	result = authTestDecode[doorTestLogEnvelope](t, recorder)
	if result.Total != 1 || len(result.Items) != 1 || result.Items[0].USN != bobUSN {
		t.Fatalf("usn filter: total=%d items=%d body %s", result.Total, len(result.Items), recorder.Body.String())
	}
	recorder = env.request(t, http.MethodGet, "/api/v1/door-access/logs?from=2031-05-10&to=2031-05-10&page=1&page_size=1", env.adminToken, "", nil)
	result = authTestDecode[doorTestLogEnvelope](t, recorder)
	if result.Total != 2 || len(result.Items) != 1 || result.Page != 1 || result.PageSize != 1 {
		t.Fatalf("pagination: total=%d items=%d page=%d page_size=%d", result.Total, len(result.Items), result.Page, result.PageSize)
	}
}

func TestDoorEnrollmentFailureBlocksSlotIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	suffix := time.Now().UnixNano()
	member := env.createMember(t, fmt.Sprintf("Door Fail %d", suffix), fmt.Sprintf("DOORFAIL%d", suffix), nil, "")
	recorder := env.request(t, http.MethodGet, "/api/v1/door-terminal/enrollment-session", "", env.deviceKey, nil)
	poll := authTestDecode[doorTestDeviceEnvelope](t, recorder)
	sessionUID := poll.SessionUID
	if sessionUID == "" && poll.Enrollment != nil {
		sessionUID = poll.Enrollment.SessionUID
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/enrollment-sessions/"+sessionUID+"/claim", "", env.deviceKey, map[string]any{})
	if recorder.Code != http.StatusOK {
		t.Fatalf("claim failing enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/door-terminal/enrollment-sessions/"+sessionUID+"/fail", "", env.deviceKey, map[string]any{
		"fingerprint_slot": member.Slot,
		"error_code":       "slot_occupied",
		"error_message":    "The reader already has a template in this slot",
	})
	if recorder.Code != http.StatusOK {
		t.Fatalf("fail enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	var stored models.DoorMember
	if err := env.db.DB.First(&stored, member.ID).Error; err != nil {
		t.Fatalf("load failed member: %v", err)
	}
	if stored.Status != doorMemberStatusFailed {
		t.Fatalf("expected failed member, got %q", stored.Status)
	}
	var blocked models.DoorBlockedSlot
	if err := env.db.DB.Where("slot = ?", member.Slot).First(&blocked).Error; err != nil {
		t.Fatalf("expected blocked slot %d: %v", member.Slot, err)
	}
	recorder = env.request(t, http.MethodPost, fmt.Sprintf("/api/v1/door-access/members/%d/enrollment", member.ID), env.adminToken, "", map[string]any{})
	if recorder.Code != http.StatusCreated {
		t.Fatalf("retry enrollment: status %d body %s", recorder.Code, recorder.Body.String())
	}
	retried := authTestDecode[doorTestMemberEnvelope](t, recorder)
	if retried.Member.Slot == member.Slot {
		t.Fatalf("retry reused blocked slot %d", member.Slot)
	}
	recorder = env.request(t, http.MethodPost, fmt.Sprintf("/api/v1/door-access/members/%d/enrollment/cancel", member.ID), env.adminToken, "", map[string]any{})
	if recorder.Code != http.StatusOK {
		t.Fatalf("cancel retry: status %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodDelete, fmt.Sprintf("/api/v1/door-access/members/%d", member.ID), env.adminToken, "", nil)
	if recorder.Code != http.StatusOK {
		t.Fatalf("delete failed member: status %d body %s", recorder.Code, recorder.Body.String())
	}
	t.Cleanup(func() {
		env.db.DB.Where("slot = ?", member.Slot).Delete(&models.DoorBlockedSlot{})
		env.db.DB.Where("member_id = ?", member.ID).Delete(&models.DoorEnrollmentSession{})
		env.db.DB.Where("id = ?", member.ID).Delete(&models.DoorMember{})
	})
}

func TestDoorAccessAdminAuthorizationAndDeviceTypesIntegration(t *testing.T) {
	env := newDoorTestEnv(t)
	routes := []struct {
		method string
		path   string
		body   any
	}{
		{http.MethodGet, "/api/v1/door-access/members", nil},
		{http.MethodPost, "/api/v1/door-access/members", map[string]any{"name": "Nope", "usn": "NOPE"}},
		{http.MethodPatch, "/api/v1/door-access/members/1", map[string]any{"name": "Nope"}},
		{http.MethodDelete, "/api/v1/door-access/members/1", nil},
		{http.MethodGet, "/api/v1/door-access/members/1/enrollment", nil},
		{http.MethodPost, "/api/v1/door-access/members/1/enrollment", map[string]any{}},
		{http.MethodPost, "/api/v1/door-access/members/1/enrollment/cancel", map[string]any{}},
		{http.MethodGet, "/api/v1/door-access/logs", nil},
	}
	for _, route := range routes {
		recorder := env.request(t, route.method, route.path, env.memberToken, "", route.body)
		if recorder.Code != http.StatusForbidden {
			t.Fatalf("non-admin %s %s: expected 403, got %d body %s", route.method, route.path, recorder.Code, recorder.Body.String())
		}
	}
	suffix := time.Now().UnixNano()
	attendanceKey := fmt.Sprintf("attendance-test-key-%d", suffix)
	attendanceDevice := models.DeviceRegistration{
		DeviceUID:    fmt.Sprintf("attendance-test-%d", suffix),
		Name:         "Attendance Test Terminal",
		DeviceType:   attendanceDeviceType,
		APIKeyDigest: hashDeviceAPIKey(attendanceKey),
		Status:       deviceStatusActive,
	}
	if err := env.db.DB.Create(&attendanceDevice).Error; err != nil {
		t.Fatalf("create attendance device: %v", err)
	}
	t.Cleanup(func() {
		env.db.DB.Delete(&models.DeviceRegistration{}, attendanceDevice.ID)
	})
	recorder := env.request(t, http.MethodPost, "/api/v1/door-terminal/heartbeat", "", attendanceKey, map[string]any{})
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("attendance token on door route: expected 403, got %d body %s", recorder.Code, recorder.Body.String())
	}
	recorder = env.request(t, http.MethodPost, "/api/v1/attendance-terminal/heartbeat", "", env.deviceKey, map[string]any{})
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("door token on attendance route: expected 403, got %d body %s", recorder.Code, recorder.Body.String())
	}
}
