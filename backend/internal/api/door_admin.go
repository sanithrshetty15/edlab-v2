package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

const (
	DoorFirstEnrollSlot = 41

	doorSlotMin         = 1
	doorSlotMax         = 127
	doorExistingSlotMin = 1
	doorExistingSlotMax = DoorFirstEnrollSlot - 1

	doorSessionTTL        = 10 * time.Minute
	doorMemberNameMax     = 60
	doorMemberUSNMax      = 30
	doorMemberEmailMax    = 254
	doorLogDefaultPerPage = 50
	doorLogMaxPerPage     = 200

	doorMemberStatusPending   = "pending_enrollment"
	doorMemberStatusEnrolling = "enrolling"
	doorMemberStatusEnrolled  = "enrolled"
	doorMemberStatusFailed    = "failed"
	doorMemberStatusDeleting  = "deleting"

	doorSessionOperationEnroll = "enroll"
	doorSessionOperationDelete = "delete"
	doorSessionStatusPending   = "pending"
	doorSessionStatusCompleted = "completed"
	doorSessionStatusCancelled = "cancelled"
)

var (
	doorUSNPattern   = regexp.MustCompile(`^[A-Za-z0-9-]+$`)
	doorEmailPattern = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

	errDoorUSNDuplicate      = errors.New("USN is already registered for door access")
	errDoorNoFreeSlot        = errors.New("no free fingerprint slot is available")
	errDoorSessionActive     = errors.New("another door enrollment session is already active for this member")
	errDoorImportSkip        = errors.New("door import entry skipped")
	errDoorExistingSlotTaken = errors.New("fingerprint slot is already linked to another door member")
	errDoorExistingSlotBusy  = errors.New("door member is being deleted")
)

type doorMemberCreateInput struct {
	Name                    string `json:"name"`
	USN                     string `json:"usn"`
	Year                    *int   `json:"year"`
	Email                   string `json:"email"`
	ExistingFingerprintSlot *int   `json:"existing_fingerprint_slot"`
	ExistingSlot            *int   `json:"existing_slot"`
	FingerprintSlot         *int   `json:"fingerprint_slot"`
	Slot                    *int   `json:"slot"`
}

func (input doorMemberCreateInput) requestedExistingSlot() *int {
	for _, slot := range []*int{
		input.ExistingFingerprintSlot,
		input.ExistingSlot,
		input.FingerprintSlot,
		input.Slot,
	} {
		if slot != nil {
			return slot
		}
	}
	return nil
}

type doorMemberPatchInput struct {
	Name                    *string         `json:"name"`
	USN                     *string         `json:"usn"`
	Year                    json.RawMessage `json:"year"`
	Email                   *string         `json:"email"`
	IsActive                *bool           `json:"is_active"`
	ExistingFingerprintSlot *int            `json:"existing_fingerprint_slot"`
	ExistingSlot            *int            `json:"existing_slot"`
	FingerprintSlot         *int            `json:"fingerprint_slot"`
	Slot                    *int            `json:"slot"`
}

func (input doorMemberPatchInput) requestedExistingSlot() *int {
	for _, slot := range []*int{
		input.ExistingFingerprintSlot,
		input.ExistingSlot,
		input.FingerprintSlot,
		input.Slot,
	} {
		if slot != nil {
			return slot
		}
	}
	return nil
}

func validateDoorExistingSlot(slot *int) string {
	if slot == nil {
		return ""
	}
	if *slot < doorExistingSlotMin || *slot > doorExistingSlotMax {
		return fmt.Sprintf("Existing fingerprint slot must be between %d and %d", doorExistingSlotMin, doorExistingSlotMax)
	}
	return ""
}

func isDoorSlotDuplicateKeyError(err error) bool {
	if err == nil {
		return false
	}
	message := strings.ToLower(err.Error())
	return strings.Contains(message, "duplicate key") && strings.Contains(message, "slot")
}

func validateDoorMemberName(value string) (string, string) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return "", "Name is required"
	}
	if len([]rune(trimmed)) > doorMemberNameMax {
		return "", "Name must be at most 60 characters"
	}
	return trimmed, ""
}

func validateDoorMemberUSN(value string) (string, string) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return "", "USN is required"
	}
	if len([]rune(trimmed)) > doorMemberUSNMax {
		return "", "USN must be at most 30 characters"
	}
	if !doorUSNPattern.MatchString(trimmed) {
		return "", "Enter a valid USN"
	}
	return trimmed, ""
}

func validateDoorMemberEmail(value string) (string, string) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return "", ""
	}
	if len([]rune(trimmed)) > doorMemberEmailMax || !doorEmailPattern.MatchString(trimmed) {
		return "", "Enter a valid email address"
	}
	return trimmed, ""
}

func validateDoorMemberYear(year *int) string {
	if year == nil {
		return ""
	}
	if *year < 1 || *year > 4 {
		return "Year must be between 1 and 4"
	}
	return ""
}

func serializeDoorMember(member *models.DoorMember, session *models.DoorEnrollmentSession) gin.H {
	data := gin.H{
		"id":         member.ID,
		"name":       member.Name,
		"usn":        member.USN,
		"year":       member.Year,
		"email":      member.Email,
		"slot":       member.Slot,
		"is_active":  member.IsActive,
		"status":     member.Status,
		"created_at": member.CreatedAt,
		"updated_at": member.UpdatedAt,
	}
	if session != nil {
		data["enrollment"] = serializeDoorEnrollmentSession(session, member, nil)
	} else {
		data["enrollment"] = nil
	}
	return data
}

func nextDoorSlot(tx *gorm.DB, excludeMemberID int64) (int, error) {
	used := map[int]bool{}
	var memberSlots []int
	memberQuery := tx.Model(&models.DoorMember{})
	if excludeMemberID > 0 {
		memberQuery = memberQuery.Where("id <> ?", excludeMemberID)
	}
	if err := memberQuery.Pluck("slot", &memberSlots).Error; err != nil {
		return 0, err
	}
	for _, slot := range memberSlots {
		used[slot] = true
	}
	var blockedSlots []int
	if err := tx.Model(&models.DoorBlockedSlot{}).Pluck("slot", &blockedSlots).Error; err != nil {
		return 0, err
	}
	for _, slot := range blockedSlots {
		used[slot] = true
	}
	for slot := DoorFirstEnrollSlot; slot <= doorSlotMax; slot++ {
		if !used[slot] {
			return slot, nil
		}
	}
	return 0, errDoorNoFreeSlot
}

func (s *Server) activeDoorDevice(ctx context.Context) (*models.DeviceRegistration, error) {
	var device models.DeviceRegistration
	err := s.DB.WithContext(ctx).
		Where("device_type = ? AND status = ?", doorDeviceType, deviceStatusActive).
		Order("id ASC").First(&device).Error
	if err != nil {
		return nil, err
	}
	return &device, nil
}

func (s *Server) latestDoorSession(ctx context.Context, memberID int64) (*models.DoorEnrollmentSession, error) {
	var session models.DoorEnrollmentSession
	err := s.DB.WithContext(ctx).
		Where("member_id = ?", memberID).
		Order("id DESC").First(&session).Error
	if err != nil {
		return nil, err
	}
	return &session, nil
}

func (s *Server) doorSessionsByMember(ctx context.Context, memberIDs []int64) (map[int64]*models.DoorEnrollmentSession, error) {
	result := map[int64]*models.DoorEnrollmentSession{}
	if len(memberIDs) == 0 {
		return result, nil
	}
	var sessions []models.DoorEnrollmentSession
	if err := s.DB.WithContext(ctx).
		Where("member_id IN ?", memberIDs).
		Order("id DESC").Find(&sessions).Error; err != nil {
		return nil, err
	}
	for i := range sessions {
		if _, exists := result[sessions[i].MemberID]; !exists {
			result[sessions[i].MemberID] = &sessions[i]
		}
	}
	return result, nil
}

func (s *Server) loadDoorMember(c *gin.Context) (*models.DoorMember, bool) {
	id, ok := pathID(c, "id")
	if !ok {
		return nil, false
	}
	var member models.DoorMember
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Door member not found")
		return nil, false
	}
	return &member, true
}

func isDoorDuplicateKeyError(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "duplicate key")
}

func doorEnrollmentMessage(session *models.DoorEnrollmentSession) string {
	if session == nil {
		return "No door enrollment session"
	}
	switch session.Status {
	case doorSessionStatusPending:
		return "Waiting for the door reader"
	case doorSessionStatusCompleted:
		return "Door enrollment completed"
	case doorSessionStatusCancelled:
		return "Door enrollment cancelled"
	case "expired":
		return "Door enrollment session expired"
	case doorMemberStatusFailed:
		if session.ErrorMessage != nil && strings.TrimSpace(*session.ErrorMessage) != "" {
			return *session.ErrorMessage
		}
		return "Door enrollment failed"
	default:
		return session.Status
	}
}

func (s *Server) reconcileDoorSession(ctx context.Context, member *models.DoorMember, session *models.DoorEnrollmentSession, now time.Time) {
	if session == nil {
		return
	}
	if session.IsActive && session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
		_ = expireDoorSession(s.DB.WithContext(ctx), session, now)
	}
	if session.IsActive {
		return
	}
	switch session.Status {
	case "expired", doorSessionStatusCancelled:
		if session.Operation == doorSessionOperationEnroll && member.Status == doorMemberStatusEnrolling {
			_ = s.DB.WithContext(ctx).Model(&models.DoorMember{}).
				Where("id = ?", member.ID).Update("status", doorMemberStatusPending).Error
			member.Status = doorMemberStatusPending
		}
		if session.Operation == doorSessionOperationDelete && member.Status == doorMemberStatusDeleting {
			_ = s.DB.WithContext(ctx).Model(&models.DoorMember{}).
				Where("id = ?", member.ID).Update("status", doorMemberStatusEnrolled).Error
			member.Status = doorMemberStatusEnrolled
		}
	}
}

func (s *Server) listDoorAccessMembers(c *gin.Context) {
	ctx := c.Request.Context()
	var members []models.DoorMember
	if err := s.DB.WithContext(ctx).Order("id DESC").Find(&members).Error; err != nil {
		s.Log.Error("door member list failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load door members")
		return
	}
	ids := make([]int64, 0, len(members))
	for i := range members {
		ids = append(ids, members[i].ID)
	}
	sessions, err := s.doorSessionsByMember(ctx, ids)
	if err != nil {
		s.Log.Error("door member enrollment lookup failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load door members")
		return
	}
	items := make([]gin.H, 0, len(members))
	for i := range members {
		items = append(items, serializeDoorMember(&members[i], sessions[members[i].ID]))
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"members": items,
	})
}

func (s *Server) createDoorAccessMember(c *gin.Context) {
	var input doorMemberCreateInput
	if !bindJSON(c, &input) {
		return
	}
	name, message := validateDoorMemberName(input.Name)
	if message != "" {
		failValidation(c, message, []string{message})
		return
	}
	usn, message := validateDoorMemberUSN(input.USN)
	if message != "" {
		failValidation(c, message, []string{message})
		return
	}
	if message := validateDoorMemberYear(input.Year); message != "" {
		failValidation(c, message, []string{message})
		return
	}
	email, message := validateDoorMemberEmail(input.Email)
	if message != "" {
		failValidation(c, message, []string{message})
		return
	}
	existingSlot := input.requestedExistingSlot()
	if message := validateDoorExistingSlot(existingSlot); message != "" {
		failValidation(c, message, []string{message})
		return
	}
	ctx := c.Request.Context()
	var device *models.DeviceRegistration
	if existingSlot == nil {
		activeDevice, err := s.activeDoorDevice(ctx)
		if err != nil {
			fail(c, http.StatusConflict, "No active door access terminal is available")
			return
		}
		device = activeDevice
	}
	now := time.Now().UTC()
	var member models.DoorMember
	var session *models.DoorEnrollmentSession
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var count int64
		if err := tx.Model(&models.DoorMember{}).
			Where("LOWER(usn) = ?", strings.ToLower(usn)).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return errDoorUSNDuplicate
		}
		if existingSlot != nil {
			var owner models.DoorMember
			ownerErr := tx.Where("slot = ?", *existingSlot).First(&owner).Error
			if ownerErr == nil {
				return errDoorExistingSlotTaken
			}
			if !errors.Is(ownerErr, gorm.ErrRecordNotFound) {
				return ownerErr
			}
			member = models.DoorMember{
				Slot:     *existingSlot,
				Name:     name,
				USN:      usn,
				Year:     input.Year,
				Email:    email,
				IsActive: true,
				Status:   doorMemberStatusEnrolled,
			}
			return tx.Create(&member).Error
		}
		slot, err := nextDoorSlot(tx, 0)
		if err != nil {
			return err
		}
		member = models.DoorMember{
			Slot:     slot,
			Name:     name,
			USN:      usn,
			Year:     input.Year,
			Email:    email,
			IsActive: true,
			Status:   doorMemberStatusPending,
		}
		if err := tx.Create(&member).Error; err != nil {
			return err
		}
		sessionUID, err := generateEnrollmentSessionUID()
		if err != nil {
			return err
		}
		readerKey := doorReaderKey
		expiresAt := now.Add(doorSessionTTL)
		session = &models.DoorEnrollmentSession{
			SessionUID:           sessionUID,
			MemberID:             member.ID,
			DeviceRegistrationID: device.ID,
			Operation:            doorSessionOperationEnroll,
			Status:               doorSessionStatusPending,
			FingerprintSlot:      &slot,
			ReaderKey:            &readerKey,
			IsActive:             true,
			ExpiresAt:            &expiresAt,
		}
		return tx.Create(session).Error
	})
	if err != nil {
		switch {
		case errors.Is(err, errDoorExistingSlotTaken), existingSlot != nil && isDoorSlotDuplicateKeyError(err):
			fail(c, http.StatusConflict, fmt.Sprintf("Fingerprint slot %d is already linked to another door member", *existingSlot))
		case errors.Is(err, errDoorUSNDuplicate), isDoorDuplicateKeyError(err):
			fail(c, http.StatusConflict, "USN is already registered for door access")
		case errors.Is(err, errDoorNoFreeSlot):
			fail(c, http.StatusConflict, err.Error())
		default:
			s.Log.Error("door member create failed", "error", err)
			fail(c, http.StatusInternalServerError, "Unable to create door member")
		}
		return
	}
	auditFields := gin.H{
		"name": member.Name,
		"usn":  member.USN,
		"slot": member.Slot,
	}
	if session != nil {
		auditFields["device_id"] = device.ID
		auditFields["session_uid"] = session.SessionUID
	} else {
		auditFields["existing_slot"] = true
	}
	s.audit(c, "door_member_created", "DoorMember", &member.ID, auditFields)
	c.JSON(http.StatusCreated, gin.H{
		"success": true,
		"member":  serializeDoorMember(&member, session),
	})
}

func (s *Server) updateDoorAccessMember(c *gin.Context) {
	member, ok := s.loadDoorMember(c)
	if !ok {
		return
	}
	var input doorMemberPatchInput
	if !bindJSON(c, &input) {
		return
	}
	existingSlot := input.requestedExistingSlot()
	if message := validateDoorExistingSlot(existingSlot); message != "" {
		failValidation(c, message, []string{message})
		return
	}
	updates := map[string]any{}
	if input.Name != nil {
		name, message := validateDoorMemberName(*input.Name)
		if message != "" {
			failValidation(c, message, []string{message})
			return
		}
		updates["name"] = name
	}
	if input.USN != nil {
		usn, message := validateDoorMemberUSN(*input.USN)
		if message != "" {
			failValidation(c, message, []string{message})
			return
		}
		updates["usn"] = usn
	}
	if input.Email != nil {
		email, message := validateDoorMemberEmail(*input.Email)
		if message != "" {
			failValidation(c, message, []string{message})
			return
		}
		updates["email"] = email
	}
	if input.IsActive != nil {
		updates["is_active"] = *input.IsActive
	}
	if len(input.Year) > 0 {
		if strings.TrimSpace(string(input.Year)) == "null" {
			updates["year"] = nil
		} else {
			var year int
			if err := json.Unmarshal(input.Year, &year); err != nil {
				failValidation(c, "Year must be between 1 and 4", []string{"Year must be between 1 and 4"})
				return
			}
			if message := validateDoorMemberYear(&year); message != "" {
				failValidation(c, message, []string{message})
				return
			}
			updates["year"] = year
		}
	}
	if existingSlot != nil {
		if member.Status == doorMemberStatusDeleting {
			fail(c, http.StatusConflict, errDoorExistingSlotBusy.Error())
			return
		}
		updates["slot"] = *existingSlot
		updates["status"] = doorMemberStatusEnrolled
	}
	if len(updates) == 0 {
		failValidation(c, "No fields to update", []string{"No fields to update"})
		return
	}
	ctx := c.Request.Context()
	now := time.Now().UTC()
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if rawUSN, exists := updates["usn"]; exists {
			var count int64
			if err := tx.Model(&models.DoorMember{}).
				Where("LOWER(usn) = ? AND id <> ?", strings.ToLower(rawUSN.(string)), member.ID).
				Count(&count).Error; err != nil {
				return err
			}
			if count > 0 {
				return errDoorUSNDuplicate
			}
		}
		if existingSlot != nil {
			var owner models.DoorMember
			ownerErr := tx.Where("slot = ? AND id <> ?", *existingSlot, member.ID).First(&owner).Error
			if ownerErr == nil {
				return errDoorExistingSlotTaken
			}
			if !errors.Is(ownerErr, gorm.ErrRecordNotFound) {
				return ownerErr
			}
			var activeSessions []models.DoorEnrollmentSession
			if err := tx.Where("member_id = ? AND is_active = true", member.ID).
				Find(&activeSessions).Error; err != nil {
				return err
			}
			for i := range activeSessions {
				cleanupRequired := activeSessions[i].Operation == doorSessionOperationEnroll &&
					activeSessions[i].StartedAt != nil
				if err := tx.Model(&models.DoorEnrollmentSession{}).
					Where("id = ? AND is_active = true", activeSessions[i].ID).
					Updates(map[string]any{
						"status":           doorSessionStatusCancelled,
						"is_active":        false,
						"completed_at":     now,
						"cleanup_required": cleanupRequired,
						"updated_at":       now,
					}).Error; err != nil {
					return err
				}
			}
		}
		return tx.Model(&models.DoorMember{}).Where("id = ?", member.ID).Updates(updates).Error
	})
	if err != nil {
		switch {
		case errors.Is(err, errDoorExistingSlotTaken), existingSlot != nil && isDoorSlotDuplicateKeyError(err):
			fail(c, http.StatusConflict, fmt.Sprintf("Fingerprint slot %d is already linked to another door member", *existingSlot))
		case errors.Is(err, errDoorUSNDuplicate), isDoorDuplicateKeyError(err):
			fail(c, http.StatusConflict, "USN is already registered for door access")
		default:
			s.Log.Error("door member update failed", "member_id", member.ID, "error", err)
			fail(c, http.StatusInternalServerError, "Unable to update door member")
		}
		return
	}
	if err := s.DB.WithContext(ctx).First(member, member.ID).Error; err != nil {
		fail(c, http.StatusInternalServerError, "Unable to load door member")
		return
	}
	session, _ := s.latestDoorSession(ctx, member.ID)
	s.audit(c, "door_member_updated", "DoorMember", &member.ID, gin.H{
		"fields": updates,
	})
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"member":  serializeDoorMember(member, session),
	})
}

func (s *Server) deleteDoorAccessMember(c *gin.Context) {
	member, ok := s.loadDoorMember(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	force, _ := strconv.ParseBool(strings.TrimSpace(c.Query("force")))
	if force {
		err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			if err := tx.Where("member_id = ?", member.ID).Delete(&models.DoorEnrollmentSession{}).Error; err != nil {
				return err
			}
			if err := tx.Where("slot = ?", member.Slot).
				FirstOrCreate(&models.DoorBlockedSlot{}, models.DoorBlockedSlot{Slot: member.Slot}).Error; err != nil {
				return err
			}
			return tx.Delete(&models.DoorMember{}, member.ID).Error
		})
		if err != nil {
			s.Log.Error("door member force delete failed", "member_id", member.ID, "error", err)
			fail(c, http.StatusInternalServerError, "Unable to delete door member")
			return
		}
		s.audit(c, "door_member_deleted", "DoorMember", &member.ID, gin.H{
			"slot":  member.Slot,
			"force": true,
		})
		c.JSON(http.StatusOK, gin.H{
			"success": true,
			"status":  "deleted",
		})
		return
	}
	if member.Status == doorMemberStatusEnrolled || member.Status == doorMemberStatusEnrolling || member.Status == doorMemberStatusDeleting {
		active, activeErr := s.latestDoorSession(ctx, member.ID)
		if activeErr == nil && active.IsActive && active.Operation == doorSessionOperationDelete {
			c.JSON(http.StatusOK, gin.H{
				"success":    true,
				"status":     "deleting",
				"enrollment": serializeDoorEnrollmentSession(active, member, nil),
			})
			return
		}
		device, err := s.activeDoorDevice(ctx)
		if err != nil {
			fail(c, http.StatusConflict, "No active door access terminal is available")
			return
		}
		now := time.Now().UTC()
		var session models.DoorEnrollmentSession
		err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			var current models.DoorEnrollmentSession
			currentErr := tx.Where("member_id = ? AND is_active = true", member.ID).
				Order("id DESC").First(&current).Error
			if currentErr == nil {
				cleanupRequired := current.Operation == doorSessionOperationEnroll && current.StartedAt != nil
				if err := tx.Model(&models.DoorEnrollmentSession{}).Where("id = ?", current.ID).
					Updates(map[string]any{
						"status":           doorSessionStatusCancelled,
						"is_active":        false,
						"completed_at":     now,
						"cleanup_required": cleanupRequired,
						"updated_at":       now,
					}).Error; err != nil {
					return err
				}
			} else if !errors.Is(currentErr, gorm.ErrRecordNotFound) {
				return currentErr
			}
			sessionUID, err := generateEnrollmentSessionUID()
			if err != nil {
				return err
			}
			readerKey := doorReaderKey
			expiresAt := now.Add(doorSessionTTL)
			slot := member.Slot
			session = models.DoorEnrollmentSession{
				SessionUID:           sessionUID,
				MemberID:             member.ID,
				DeviceRegistrationID: device.ID,
				Operation:            doorSessionOperationDelete,
				Status:               doorSessionStatusPending,
				FingerprintSlot:      &slot,
				ReaderKey:            &readerKey,
				IsActive:             true,
				ExpiresAt:            &expiresAt,
			}
			if err := tx.Create(&session).Error; err != nil {
				return err
			}
			return tx.Model(&models.DoorMember{}).Where("id = ?", member.ID).
				Updates(map[string]any{"status": doorMemberStatusDeleting, "updated_at": now}).Error
		})
		if err != nil {
			s.Log.Error("door member delete session failed", "member_id", member.ID, "error", err)
			fail(c, http.StatusInternalServerError, "Unable to delete door member")
			return
		}
		member.Status = doorMemberStatusDeleting
		s.audit(c, "door_member_delete_requested", "DoorMember", &member.ID, gin.H{
			"slot":        member.Slot,
			"device_id":   device.ID,
			"session_uid": session.SessionUID,
		})
		c.JSON(http.StatusOK, gin.H{
			"success":    true,
			"status":     "deleting",
			"enrollment": serializeDoorEnrollmentSession(&session, member, nil),
		})
		return
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("member_id = ?", member.ID).Delete(&models.DoorEnrollmentSession{}).Error; err != nil {
			return err
		}
		return tx.Delete(&models.DoorMember{}, member.ID).Error
	})
	if err != nil {
		s.Log.Error("door member delete failed", "member_id", member.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to delete door member")
		return
	}
	s.audit(c, "door_member_deleted", "DoorMember", &member.ID, gin.H{
		"slot": member.Slot,
	})
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"status":  "deleted",
	})
}

func (s *Server) doorEnrollmentStatus(c *gin.Context) {
	member, ok := s.loadDoorMember(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	session, err := s.latestDoorSession(ctx, member.ID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusOK, gin.H{
				"success":    true,
				"member":     serializeDoorMember(member, nil),
				"enrollment": nil,
				"status":     member.Status,
				"message":    doorEnrollmentMessage(nil),
			})
			return
		}
		s.Log.Error("door enrollment status failed", "member_id", member.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load door enrollment")
		return
	}
	s.reconcileDoorSession(ctx, member, session, time.Now().UTC())
	c.JSON(http.StatusOK, gin.H{
		"success":       true,
		"member":        serializeDoorMember(member, session),
		"enrollment":    serializeDoorEnrollmentSession(session, member, nil),
		"status":        session.Status,
		"message":       doorEnrollmentMessage(session),
		"error_code":    session.ErrorCode,
		"error_message": session.ErrorMessage,
	})
}

func (s *Server) startDoorEnrollment(c *gin.Context) {
	member, ok := s.loadDoorMember(c)
	if !ok {
		return
	}
	if member.Status == doorMemberStatusDeleting {
		fail(c, http.StatusConflict, "Door member is being deleted")
		return
	}
	if member.Status == doorMemberStatusEnrolled {
		fail(c, http.StatusConflict, "Door member is already enrolled")
		return
	}
	ctx := c.Request.Context()
	device, err := s.activeDoorDevice(ctx)
	if err != nil {
		fail(c, http.StatusConflict, "No active door access terminal is available")
		return
	}
	now := time.Now().UTC()
	var session models.DoorEnrollmentSession
	var slot int
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var active models.DoorEnrollmentSession
		activeErr := tx.Where("member_id = ? AND is_active = true", member.ID).
			Order("id DESC").First(&active).Error
		if activeErr == nil {
			return errDoorSessionActive
		}
		if !errors.Is(activeErr, gorm.ErrRecordNotFound) {
			return activeErr
		}
		allocated, err := nextDoorSlot(tx, member.ID)
		if err != nil {
			return err
		}
		slot = allocated
		if err := tx.Model(&models.DoorMember{}).Where("id = ?", member.ID).
			Updates(map[string]any{
				"slot":       slot,
				"status":     doorMemberStatusEnrolling,
				"updated_at": now,
			}).Error; err != nil {
			return err
		}
		sessionUID, err := generateEnrollmentSessionUID()
		if err != nil {
			return err
		}
		readerKey := doorReaderKey
		expiresAt := now.Add(doorSessionTTL)
		session = models.DoorEnrollmentSession{
			SessionUID:           sessionUID,
			MemberID:             member.ID,
			DeviceRegistrationID: device.ID,
			Operation:            doorSessionOperationEnroll,
			Status:               doorSessionStatusPending,
			FingerprintSlot:      &slot,
			ReaderKey:            &readerKey,
			IsActive:             true,
			ExpiresAt:            &expiresAt,
		}
		return tx.Create(&session).Error
	})
	if err != nil {
		switch {
		case errors.Is(err, errDoorSessionActive):
			fail(c, http.StatusConflict, err.Error())
		case errors.Is(err, errDoorNoFreeSlot):
			fail(c, http.StatusConflict, err.Error())
		default:
			s.Log.Error("door enrollment start failed", "member_id", member.ID, "error", err)
			fail(c, http.StatusInternalServerError, "Unable to start door enrollment")
		}
		return
	}
	member.Slot = slot
	member.Status = doorMemberStatusEnrolling
	s.audit(c, "door_enrollment_requested", "DoorEnrollmentSession", &session.ID, gin.H{
		"member_id":        member.ID,
		"device_id":        device.ID,
		"session_uid":      session.SessionUID,
		"fingerprint_slot": slot,
	})
	c.JSON(http.StatusCreated, gin.H{
		"success":    true,
		"message":    "Door enrollment session created",
		"member":     serializeDoorMember(member, &session),
		"enrollment": serializeDoorEnrollmentSession(&session, member, device),
	})
}

func (s *Server) cancelDoorEnrollment(c *gin.Context) {
	member, ok := s.loadDoorMember(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	session, err := s.latestDoorSession(ctx, member.ID)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusOK, gin.H{
				"success":    true,
				"message":    "No door enrollment session to cancel",
				"member":     serializeDoorMember(member, nil),
				"enrollment": nil,
			})
			return
		}
		s.Log.Error("door enrollment cancel lookup failed", "member_id", member.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to cancel door enrollment")
		return
	}
	if !session.IsActive {
		c.JSON(http.StatusOK, gin.H{
			"success":    true,
			"message":    "Door enrollment is already finished",
			"member":     serializeDoorMember(member, session),
			"enrollment": serializeDoorEnrollmentSession(session, member, nil),
		})
		return
	}
	now := time.Now().UTC()
	cleanupRequired := session.Operation == doorSessionOperationEnroll && session.StartedAt != nil
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.DoorEnrollmentSession{}).
			Where("id = ? AND is_active = true", session.ID).
			Updates(map[string]any{
				"status":           doorSessionStatusCancelled,
				"is_active":        false,
				"completed_at":     now,
				"cleanup_required": cleanupRequired,
				"updated_at":       now,
			}).Error; err != nil {
			return err
		}
		status := member.Status
		if session.Operation == doorSessionOperationEnroll && member.Status == doorMemberStatusEnrolling {
			status = doorMemberStatusPending
		}
		if session.Operation == doorSessionOperationDelete && member.Status == doorMemberStatusDeleting {
			status = doorMemberStatusEnrolled
		}
		if status != member.Status {
			if err := tx.Model(&models.DoorMember{}).Where("id = ?", member.ID).
				Updates(map[string]any{"status": status, "updated_at": now}).Error; err != nil {
				return err
			}
			member.Status = status
		}
		return nil
	})
	if err != nil {
		s.Log.Error("door enrollment cancel failed", "member_id", member.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to cancel door enrollment")
		return
	}
	session.Status = doorSessionStatusCancelled
	session.IsActive = false
	session.CompletedAt = &now
	session.CleanupRequired = cleanupRequired
	session.UpdatedAt = now
	s.audit(c, "door_enrollment_cancelled", "DoorEnrollmentSession", &session.ID, gin.H{
		"member_id":        member.ID,
		"session_uid":      session.SessionUID,
		"operation":        session.Operation,
		"cleanup_required": cleanupRequired,
	})
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Door enrollment cancelled",
		"member":     serializeDoorMember(member, session),
		"enrollment": serializeDoorEnrollmentSession(session, member, nil),
	})
}

func (s *Server) doorAccessLogs(c *gin.Context) {
	ctx := c.Request.Context()
	query := s.DB.WithContext(ctx).Model(&models.DoorAccessLog{})
	fromRaw := strings.TrimSpace(c.Query("from"))
	toRaw := strings.TrimSpace(c.Query("to"))
	if fromRaw != "" {
		parsed, ok := parseDate(fromRaw)
		if !ok {
			failValidation(c, "Invalid from date", []string{"Invalid from date"})
			return
		}
		query = query.Where("occurred_at >= ?", startOfDay(parsed))
	}
	if toRaw != "" {
		parsed, ok := parseDate(toRaw)
		if !ok {
			failValidation(c, "Invalid to date", []string{"Invalid to date"})
			return
		}
		query = query.Where("occurred_at < ?", startOfDay(parsed).AddDate(0, 0, 1))
	}
	if search := strings.TrimSpace(c.Query("q")); search != "" {
		pattern := "%" + strings.ToLower(search) + "%"
		query = query.Where("LOWER(name_snapshot) LIKE ? OR LOWER(usn_snapshot) LIKE ?", pattern, pattern)
	}
	page := 1
	if parsed, err := strconv.Atoi(c.Query("page")); err == nil && parsed > 0 {
		page = parsed
	}
	pageSize := doorLogDefaultPerPage
	if parsed, err := strconv.Atoi(c.Query("page_size")); err == nil && parsed > 0 {
		pageSize = parsed
	}
	if pageSize > doorLogMaxPerPage {
		pageSize = doorLogMaxPerPage
	}
	var total int64
	if err := query.Count(&total).Error; err != nil {
		s.Log.Error("door access log count failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load door access logs")
		return
	}
	var logs []models.DoorAccessLog
	if err := query.Order("occurred_at DESC, id DESC").
		Offset(offsetFor(page, pageSize)).Limit(pageSize).Find(&logs).Error; err != nil {
		s.Log.Error("door access log list failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load door access logs")
		return
	}
	location := appLocation()
	items := make([]gin.H, 0, len(logs))
	for i := range logs {
		occurred := logs[i].OccurredAt.In(location)
		items = append(items, gin.H{
			"id":          logs[i].ID,
			"member_id":   logs[i].MemberID,
			"name":        logs[i].NameSnapshot,
			"usn":         logs[i].USNSnapshot,
			"slot":        logs[i].Slot,
			"occurred_at": logs[i].OccurredAt,
			"date":        occurred.Format("2006-01-02"),
			"time":        occurred.Format("15:04:05"),
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"success":   true,
		"items":     items,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}
