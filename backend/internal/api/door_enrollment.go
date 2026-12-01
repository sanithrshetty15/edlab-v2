package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

var (
	errDoorNonAttendanceMapping = errors.New("member already has a non-attendance mapping on this terminal")
	errDoorMemberSlotConflict   = errors.New("member already has a different fingerprint slot on this terminal")
	errDoorSlotTaken            = errors.New("fingerprint slot is already assigned to another member")
	errDoorMemberUnavailable    = errors.New("member is no longer available for door enrollment")
)

var doorProgressStatuses = map[string]bool{
	"in_progress":        true,
	"waiting_for_finger": true,
	"finger_detected":    true,
	"captured":           true,
	"failed":             true,
}

func serializeDoorEnrollmentSession(session *models.DoorEnrollmentSession, member *models.DoorMember, device *models.DeviceRegistration) gin.H {
	data := gin.H{
		"id":                     session.ID,
		"session_uid":            session.SessionUID,
		"member_id":              session.MemberID,
		"device_registration_id": session.DeviceRegistrationID,
		"operation":              session.Operation,
		"reader_key":             session.ReaderKey,
		"status":                 session.Status,
		"fingerprint_slot":       session.FingerprintSlot,
		"device_user_id":         session.DeviceUserID,
		"attempts":               session.Attempts,
		"error_code":             session.ErrorCode,
		"error_message":          session.ErrorMessage,
		"cleanup_required":       session.CleanupRequired,
		"cleanup_completed_at":   session.CleanupCompletedAt,
		"is_active":              session.IsActive,
		"claimed_at":             session.ClaimedAt,
		"claimed_by_device_id":   session.ClaimedByDeviceID,
		"expires_at":             session.ExpiresAt,
		"started_at":             session.StartedAt,
		"completed_at":           session.CompletedAt,
		"created_at":             session.CreatedAt,
		"updated_at":             session.UpdatedAt,
	}
	if session.ReaderKey != nil {
		data["reader_label"] = enrollmentReaderLabel(*session.ReaderKey)
	}
	if member != nil {
		data["member_name"] = member.Name
		data["member_usn"] = member.USN
	}
	if device != nil {
		data["device"] = serializeDevice(device)
	}
	return data
}

func doorDeviceEnrollmentResponse(action string, session *models.DoorEnrollmentSession, member *models.DoorMember, device *models.DeviceRegistration, now time.Time) gin.H {
	data := gin.H{
		"success":     true,
		"action":      action,
		"enrollment":  nil,
		"server_time": now,
	}
	if session != nil {
		data["enrollment"] = serializeDoorEnrollmentSession(session, member, device)
		data["session_uid"] = session.SessionUID
		data["fingerprint_slot"] = session.FingerprintSlot
		data["reader_key"] = session.ReaderKey
	}
	return data
}

func (s *Server) loadDoorDeviceSession(c *gin.Context) (*models.DeviceRegistration, *models.DoorEnrollmentSession, bool) {
	device, ok := doorTerminalFromContext(c)
	if !ok {
		return nil, nil, false
	}
	uid := strings.TrimSpace(c.Param("uid"))
	if uid == "" {
		fail(c, http.StatusNotFound, "Door enrollment session not found")
		return nil, nil, false
	}
	var session models.DoorEnrollmentSession
	if err := s.DB.WithContext(c.Request.Context()).Where("session_uid = ?", uid).First(&session).Error; err != nil {
		fail(c, http.StatusNotFound, "Door enrollment session not found")
		return nil, nil, false
	}
	if session.DeviceRegistrationID != device.ID {
		fail(c, http.StatusForbidden, "This door enrollment session does not belong to this device")
		return nil, nil, false
	}
	return device, &session, true
}

func (s *Server) claimDoorEnrollmentSession(c *gin.Context) {
	device, ok := doorTerminalFromContext(c)
	if !ok {
		return
	}
	if !s.allowDoorDeviceRequest(c, device, "enrollment-poll", 120, time.Minute) {
		return
	}
	ctx := c.Request.Context()
	now := time.Now().UTC()

	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var cleanup models.DoorEnrollmentSession
		if err := tx.Where("device_registration_id = ? AND cleanup_required = true AND cleanup_completed_at IS NULL", device.ID).
			Order("id ASC").First(&cleanup).Error; err == nil {
			c.JSON(http.StatusOK, doorDeviceEnrollmentResponse("cleanup", &cleanup, nil, device, now))
			return nil
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		var session models.DoorEnrollmentSession
		err := tx.Where("device_registration_id = ? AND is_active = true AND (claimed_by_device_id IS NULL OR claimed_by_device_id = ?)", device.ID, device.ID).
			Order("id ASC").First(&session).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusOK, doorDeviceEnrollmentResponse("none", nil, nil, device, now))
			return nil
		}
		if err != nil {
			return err
		}
		if session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
			_ = expireDoorSession(tx, &session, now)
			if session.CleanupRequired {
				c.JSON(http.StatusOK, doorDeviceEnrollmentResponse("cleanup", &session, nil, device, now))
			} else {
				c.JSON(http.StatusOK, doorDeviceEnrollmentResponse("none", nil, nil, device, now))
			}
			return nil
		}

		var member models.DoorMember
		memberErr := tx.First(&member, session.MemberID).Error
		var memberPtr *models.DoorMember
		if memberErr == nil {
			memberPtr = &member
		}
		c.JSON(http.StatusOK, doorDeviceEnrollmentResponse(session.Operation, &session, memberPtr, device, now))
		return nil
	})
	if err != nil {
		s.Log.Error("door enrollment poll failed", "device_id", device.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load door enrollment session")
	}
}

func expireDoorSession(tx *gorm.DB, session *models.DoorEnrollmentSession, now time.Time) error {
	cleanupRequired := session.CleanupRequired || (session.Operation == "enroll" && session.StartedAt != nil)
	updates := map[string]any{
		"status":           "expired",
		"is_active":        false,
		"completed_at":     now,
		"cleanup_required": cleanupRequired,
		"updated_at":       now,
	}
	if err := tx.Model(&models.DoorEnrollmentSession{}).Where("id = ? AND is_active = true", session.ID).Updates(updates).Error; err != nil {
		return err
	}
	if session.Operation == doorSessionOperationEnroll {
		_ = tx.Model(&models.DoorMember{}).
			Where("id = ? AND status = ?", session.MemberID, doorMemberStatusEnrolling).
			Update("status", doorMemberStatusPending).Error
	}
	if session.Operation == doorSessionOperationDelete {
		_ = tx.Model(&models.DoorMember{}).
			Where("id = ? AND status = ?", session.MemberID, doorMemberStatusDeleting).
			Update("status", doorMemberStatusEnrolled).Error
	}
	session.Status = "expired"
	session.IsActive = false
	session.CompletedAt = &now
	session.CleanupRequired = cleanupRequired
	session.UpdatedAt = now
	return nil
}

func (s *Server) showDoorEnrollmentSessionForDevice(c *gin.Context) {
	device, session, ok := s.loadDoorDeviceSession(c)
	if !ok {
		return
	}
	ctx := c.Request.Context()
	now := time.Now().UTC()
	if session.IsActive && session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
		_ = expireDoorSession(s.DB.WithContext(ctx), session, now)
	}
	action := "none"
	switch {
	case session.CleanupRequired && session.CleanupCompletedAt == nil:
		action = "cleanup"
	case session.IsActive:
		action = session.Operation
	case session.Status == "completed":
		action = "completed"
	}
	var member models.DoorMember
	memberErr := s.DB.WithContext(ctx).First(&member, session.MemberID).Error
	var memberPtr *models.DoorMember
	if memberErr == nil {
		memberPtr = &member
	}
	c.JSON(http.StatusOK, doorDeviceEnrollmentResponse(action, session, memberPtr, device, now))
}

func (s *Server) claimDoorEnrollmentCommand(c *gin.Context) {
	device, session, ok := s.loadDoorDeviceSession(c)
	if !ok {
		return
	}
	now := time.Now().UTC()
	if session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
		_ = expireDoorSession(s.DB.WithContext(c.Request.Context()), session, now)
		fail(c, http.StatusConflict, "Door enrollment session expired")
		return
	}
	if !session.IsActive || session.Status == "completed" ||
		session.Status == "failed" || session.Status == "cancelled" {
		fail(c, http.StatusConflict, "Door enrollment is no longer active")
		return
	}
	if session.CleanupRequired {
		fail(c, http.StatusConflict, "Door enrollment requires cleanup first")
		return
	}
	if session.ReaderKey == nil || *session.ReaderKey == "" {
		fail(c, http.StatusConflict, "Door enrollment has no selected reader")
		return
	}
	if session.ClaimedByDeviceID != nil && *session.ClaimedByDeviceID != device.ID {
		fail(c, http.StatusConflict, "Door enrollment command is owned by another device")
		return
	}
	if session.ClaimedAt == nil {
		result := s.DB.WithContext(c.Request.Context()).Model(&models.DoorEnrollmentSession{}).
			Where("id = ? AND is_active = true AND (claimed_by_device_id IS NULL OR claimed_by_device_id = ?)", session.ID, device.ID).
			Updates(map[string]any{
				"claimed_at":           now,
				"claimed_by_device_id": device.ID,
				"started_at":           now,
				"updated_at":           now,
			})
		if result.Error != nil {
			s.Log.Error("door enrollment claim failed", "session_id", session.ID, "error", result.Error)
			fail(c, http.StatusInternalServerError, "Unable to claim door enrollment command")
			return
		}
		if result.RowsAffected == 0 {
			fail(c, http.StatusConflict, "Door enrollment command was claimed by another device")
			return
		}
		session.ClaimedAt = &now
		session.ClaimedByDeviceID = &device.ID
		if session.StartedAt == nil {
			session.StartedAt = &now
		}
	}
	if session.Operation == doorSessionOperationEnroll {
		_ = s.DB.WithContext(c.Request.Context()).Model(&models.DoorMember{}).
			Where("id = ?", session.MemberID).Update("status", doorMemberStatusEnrolling).Error
	}
	s.writeDeviceAudit(c, "door_enrollment_claimed", "DoorEnrollmentSession", &session.ID, gin.H{
		"device_id":   device.ID,
		"session_uid": session.SessionUID,
		"operation":   session.Operation,
	})
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Door enrollment command acknowledged",
		"enrollment": serializeDoorEnrollmentSession(session, nil, device),
	})
}

func (s *Server) updateDoorEnrollmentProgress(c *gin.Context) {
	device, session, ok := s.loadDoorDeviceSession(c)
	if !ok {
		return
	}
	var request struct {
		Status          string `json:"status"`
		FingerprintSlot *int   `json:"fingerprint_slot"`
		ErrorCode       string `json:"error_code"`
		ErrorMessage    string `json:"error_message"`
	}
	if !bindJSON(c, &request) {
		return
	}
	status := strings.ToLower(strings.TrimSpace(request.Status))
	if status == "" {
		fail(c, http.StatusUnprocessableEntity, "Enrollment status is required")
		return
	}
	if !doorProgressStatuses[status] {
		fail(c, http.StatusUnprocessableEntity, "Invalid enrollment status")
		return
	}
	if request.FingerprintSlot != nil && (*request.FingerprintSlot < doorSlotMin || *request.FingerprintSlot > doorSlotMax) {
		fail(c, http.StatusUnprocessableEntity, "Fingerprint slot must be between 1 and 127")
		return
	}
	now := time.Now().UTC()
	if session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
		_ = expireDoorSession(s.DB.WithContext(c.Request.Context()), session, now)
		fail(c, http.StatusConflict, "Door enrollment session expired")
		return
	}
	if !session.IsActive {
		fail(c, http.StatusConflict, "Door enrollment is no longer active")
		return
	}
	if status == "failed" {
		s.applyDoorEnrollmentFailure(c, device, session, request.FingerprintSlot, request.ErrorCode, request.ErrorMessage)
		return
	}
	updates := map[string]any{
		"status":        status,
		"attempts":      gorm.Expr("attempts + 1"),
		"error_code":    nil,
		"error_message": nil,
		"updated_at":    now,
	}
	if request.FingerprintSlot != nil {
		updates["fingerprint_slot"] = *request.FingerprintSlot
	}
	if err := s.DB.WithContext(c.Request.Context()).Model(&models.DoorEnrollmentSession{}).
		Where("id = ? AND is_active = true", session.ID).Updates(updates).Error; err != nil {
		s.Log.Error("door enrollment progress failed", "session_id", session.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to update door enrollment")
		return
	}
	var updated models.DoorEnrollmentSession
	if err := s.DB.WithContext(c.Request.Context()).First(&updated, session.ID).Error; err != nil {
		fail(c, http.StatusInternalServerError, "Unable to load door enrollment")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Door enrollment progress recorded",
		"enrollment": serializeDoorEnrollmentSession(&updated, nil, device),
	})
}

func (s *Server) applyDoorEnrollmentFailure(c *gin.Context, device *models.DeviceRegistration, session *models.DoorEnrollmentSession, slot *int, code, message string) {
	now := time.Now().UTC()
	if session.Status == "completed" {
		fail(c, http.StatusConflict, "Door enrollment is already completed")
		return
	}
	if !session.IsActive {
		c.JSON(http.StatusOK, gin.H{
			"success":    true,
			"message":    "Door enrollment is already finished",
			"enrollment": serializeDoorEnrollmentSession(session, nil, device),
		})
		return
	}
	normalizedCode := code
	if normalizedCode == "" {
		normalizedCode = "door_enrollment_failed"
	}
	cleanupRequired := session.Operation == "enroll" && (slot != nil || session.StartedAt != nil)
	updates := map[string]any{
		"status":           "failed",
		"is_active":        false,
		"completed_at":     now,
		"error_code":       &normalizedCode,
		"error_message":    &message,
		"cleanup_required": cleanupRequired,
		"updated_at":       now,
	}
	if slot != nil {
		updates["fingerprint_slot"] = *slot
	}
	if err := s.DB.WithContext(c.Request.Context()).Model(&models.DoorEnrollmentSession{}).
		Where("id = ? AND is_active = true", session.ID).Updates(updates).Error; err != nil {
		s.Log.Error("door enrollment failure update failed", "session_id", session.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to record door enrollment failure")
		return
	}
	var updated models.DoorEnrollmentSession
	if err := s.DB.WithContext(c.Request.Context()).First(&updated, session.ID).Error; err != nil {
		fail(c, http.StatusInternalServerError, "Unable to load door enrollment")
		return
	}
	memberStatus := doorMemberStatusFailed
	if updated.Operation == doorSessionOperationDelete {
		memberStatus = doorMemberStatusEnrolled
	}
	_ = s.DB.WithContext(c.Request.Context()).Model(&models.DoorMember{}).
		Where("id = ?", updated.MemberID).Update("status", memberStatus).Error
	if updated.ErrorCode != nil && *updated.ErrorCode == "slot_occupied" && updated.FingerprintSlot != nil {
		_ = s.DB.WithContext(c.Request.Context()).Model(&models.DoorBlockedSlot{}).
			Where("slot = ?", *updated.FingerprintSlot).
			FirstOrCreate(&models.DoorBlockedSlot{}, models.DoorBlockedSlot{Slot: *updated.FingerprintSlot}).Error
	}
	s.writeDeviceAudit(c, "door_enrollment_failed", "DoorEnrollmentSession", &updated.ID, gin.H{
		"device_id":        device.ID,
		"session_uid":      updated.SessionUID,
		"error_code":       updated.ErrorCode,
		"error_message":    updated.ErrorMessage,
		"fingerprint_slot": updated.FingerprintSlot,
	})
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Door enrollment failure recorded",
		"enrollment": serializeDoorEnrollmentSession(&updated, nil, device),
	})
}

func (s *Server) failDoorEnrollmentSession(c *gin.Context) {
	device, session, ok := s.loadDoorDeviceSession(c)
	if !ok {
		return
	}
	var request struct {
		FingerprintSlot *int   `json:"fingerprint_slot"`
		ErrorCode       string `json:"error_code"`
		ErrorMessage    string `json:"error_message"`
	}
	if !bindJSON(c, &request) {
		return
	}
	if request.FingerprintSlot != nil && (*request.FingerprintSlot < doorSlotMin || *request.FingerprintSlot > doorSlotMax) {
		fail(c, http.StatusUnprocessableEntity, "Fingerprint slot must be between 1 and 127")
		return
	}
	now := time.Now().UTC()
	if session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
		_ = expireDoorSession(s.DB.WithContext(c.Request.Context()), session, now)
		fail(c, http.StatusConflict, "Door enrollment session expired")
		return
	}
	if !session.IsActive {
		fail(c, http.StatusConflict, "Door enrollment is no longer active")
		return
	}
	s.applyDoorEnrollmentFailure(c, device, session, request.FingerprintSlot, request.ErrorCode, request.ErrorMessage)
}

func (s *Server) completeDoorEnrollmentSession(c *gin.Context) {
	device, session, ok := s.loadDoorDeviceSession(c)
	if !ok {
		return
	}
	var request struct {
		FingerprintSlot int    `json:"fingerprint_slot"`
		DeviceUserID    string `json:"device_user_id"`
	}
	if !bindJSON(c, &request) {
		return
	}
	ctx := c.Request.Context()
	now := time.Now().UTC()
	if session.Status == doorSessionStatusCompleted {
		var member models.DoorMember
		var memberPtr *models.DoorMember
		if session.Operation == doorSessionOperationEnroll {
			if err := s.DB.WithContext(ctx).First(&member, session.MemberID).Error; err == nil {
				memberPtr = &member
			}
		}
		var memberResponse any
		if memberPtr != nil {
			memberResponse = serializeDoorMember(memberPtr, session)
		}
		c.JSON(http.StatusOK, gin.H{
			"success":    true,
			"message":    "Door enrollment is already completed",
			"enrollment": serializeDoorEnrollmentSession(session, memberPtr, device),
			"member":     memberResponse,
		})
		return
	}
	if !session.IsActive || session.Status == doorMemberStatusFailed ||
		session.Status == doorSessionStatusCancelled {
		fail(c, http.StatusConflict, "Door enrollment is no longer active")
		return
	}
	if session.ExpiresAt != nil && !session.ExpiresAt.After(now) {
		_ = expireDoorSession(s.DB.WithContext(ctx), session, now)
		fail(c, http.StatusConflict, "Door enrollment session expired")
		return
	}

	slot := request.FingerprintSlot
	if slot == 0 && session.FingerprintSlot != nil {
		slot = *session.FingerprintSlot
	}
	if session.Operation == doorSessionOperationEnroll && (slot < doorSlotMin || slot > doorSlotMax) {
		fail(c, http.StatusUnprocessableEntity, "Fingerprint slot must be between 1 and 127")
		return
	}

	var member models.DoorMember
	var memberPtr *models.DoorMember
	deviceUserID := strings.TrimSpace(request.DeviceUserID)
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.First(&member, session.MemberID).Error; err != nil {
			return err
		}
		if session.Operation == doorSessionOperationDelete {
			if err := tx.Model(&models.DoorEnrollmentSession{}).
				Where("member_id = ? AND id <> ? AND is_active = true", member.ID, session.ID).
				Updates(map[string]any{
					"status":           doorSessionStatusCancelled,
					"is_active":        false,
					"completed_at":     now,
					"cleanup_required": false,
					"updated_at":       now,
				}).Error; err != nil {
				return err
			}
			if err := tx.Delete(&models.DoorMember{}, member.ID).Error; err != nil {
				return err
			}
		} else {
			var owner models.DoorMember
			ownerErr := tx.Where("slot = ? AND id <> ?", slot, member.ID).First(&owner).Error
			if ownerErr == nil {
				return errDoorSlotTaken
			}
			if !errors.Is(ownerErr, gorm.ErrRecordNotFound) {
				return ownerErr
			}
			if err := tx.Model(&models.DoorMember{}).Where("id = ?", member.ID).
				Updates(map[string]any{
					"slot":       slot,
					"status":     doorMemberStatusEnrolled,
					"updated_at": now,
				}).Error; err != nil {
				return err
			}
			member.Slot = slot
			member.Status = doorMemberStatusEnrolled
			memberPtr = &member
			if deviceUserID == "" {
				deviceUserID = member.USN
			}
		}
		updates := map[string]any{
			"status":           doorSessionStatusCompleted,
			"is_active":        false,
			"completed_at":     now,
			"cleanup_required": false,
			"error_code":       nil,
			"error_message":    nil,
			"updated_at":       now,
		}
		if session.Operation == doorSessionOperationEnroll {
			updates["fingerprint_slot"] = slot
			if deviceUserID != "" {
				updates["device_user_id"] = deviceUserID
			}
		}
		return tx.Model(&models.DoorEnrollmentSession{}).
			Where("id = ? AND is_active = true", session.ID).Updates(updates).Error
	})
	if err != nil {
		switch {
		case errors.Is(err, errDoorSlotTaken):
			fail(c, http.StatusConflict, err.Error())
		case errors.Is(err, gorm.ErrRecordNotFound):
			fail(c, http.StatusNotFound, "Door member not found")
		default:
			s.Log.Error("door enrollment completion failed", "session_id", session.ID, "error", err)
			fail(c, http.StatusInternalServerError, "Unable to complete door enrollment")
		}
		return
	}
	session.Status = doorSessionStatusCompleted
	session.IsActive = false
	session.CompletedAt = &now
	session.CleanupRequired = false
	session.ErrorCode = nil
	session.ErrorMessage = nil
	if session.Operation == doorSessionOperationEnroll {
		session.FingerprintSlot = &slot
		if deviceUserID != "" {
			session.DeviceUserID = &deviceUserID
		}
	}
	action := "door_fingerprint_enrolled"
	if session.Operation == doorSessionOperationDelete {
		action = "door_fingerprint_removed"
	}
	memberID := session.MemberID
	s.writeDeviceAudit(c, action, "DoorMember", &memberID, gin.H{
		"device_id":        device.ID,
		"session_uid":      session.SessionUID,
		"fingerprint_slot": session.FingerprintSlot,
	})
	var memberResponse any
	if memberPtr != nil {
		memberResponse = serializeDoorMember(memberPtr, session)
	}
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Door enrollment completed",
		"enrollment": serializeDoorEnrollmentSession(session, memberPtr, device),
		"member":     memberResponse,
	})
}

func (s *Server) acknowledgeDoorEnrollmentCleanup(c *gin.Context) {
	device, session, ok := s.loadDoorDeviceSession(c)
	if !ok {
		return
	}
	var request struct {
		Success      bool   `json:"success"`
		ErrorCode    string `json:"error_code"`
		ErrorMessage string `json:"error_message"`
	}
	if !bindJSON(c, &request) {
		return
	}
	now := time.Now().UTC()
	if !session.CleanupRequired || session.CleanupCompletedAt != nil {
		c.JSON(http.StatusOK, gin.H{
			"success":    true,
			"message":    "No door cleanup is pending",
			"enrollment": serializeDoorEnrollmentSession(session, nil, device),
		})
		return
	}
	if !request.Success {
		updates := map[string]any{
			"error_code":    normalizeEnrollmentErrorCode(request.ErrorCode),
			"error_message": normalizeEnrollmentErrorMessage(request.ErrorMessage),
			"updated_at":    now,
		}
		if err := s.DB.WithContext(c.Request.Context()).Model(&models.DoorEnrollmentSession{}).
			Where("id = ?", session.ID).Updates(updates).Error; err != nil {
			s.Log.Error("door cleanup failure update failed", "session_id", session.ID, "error", err)
			fail(c, http.StatusInternalServerError, "Unable to update door cleanup")
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"success":    true,
			"message":    "Door cleanup failure recorded",
			"enrollment": serializeDoorEnrollmentSession(session, nil, device),
		})
		return
	}
	if err := s.DB.WithContext(c.Request.Context()).Model(&models.DoorEnrollmentSession{}).
		Where("id = ?", session.ID).Updates(map[string]any{
		"cleanup_completed_at": now,
		"cleanup_required":     true,
		"updated_at":           now,
	}).Error; err != nil {
		s.Log.Error("door cleanup acknowledgement failed", "session_id", session.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to acknowledge door cleanup")
		return
	}
	session.CleanupCompletedAt = &now
	session.UpdatedAt = now
	s.writeDeviceAudit(c, "door_enrollment_cleanup_acknowledged", "DoorEnrollmentSession", &session.ID, gin.H{
		"device_id":   device.ID,
		"session_uid": session.SessionUID,
	})
	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"message":    "Door cleanup acknowledged",
		"enrollment": serializeDoorEnrollmentSession(session, nil, device),
	})
}
