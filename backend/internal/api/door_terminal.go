package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

const (
	doorHeartbeatRate = 60
	doorAccessRate    = 60
	doorSlotSkew      = 5 * time.Minute
)

type heartbeatRequest struct {
	FirmwareVersion string `json:"firmware_version"`
	ReaderModel     string `json:"reader_model"`
	ReaderConnected bool   `json:"reader_connected"`
	ReaderReadiness string `json:"reader_readiness"`
	ReaderKey       string `json:"reader_key"`
	ReaderLabel     string `json:"reader_label"`
	ReaderUART      int    `json:"reader_uart"`
	QueueDepth      int    `json:"queue_depth"`
	NetworkStatus   string `json:"network_status"`
}

type accessRequest struct {
	IdempotencyKey  string `json:"idempotency_key"`
	FingerprintSlot *int   `json:"fingerprint_slot"`
	CapturedAt      string `json:"captured_at"`
}

type doorAuthorizedSlot struct {
	Slot int `json:"slot"`
}

type doorAccessResponse struct {
	Success bool   `json:"success"`
	Outcome string `json:"outcome"`
}

func (s *Server) allowDoorDeviceRequest(c *gin.Context, device *models.DeviceRegistration, bucket string, limit int, window time.Duration) bool {
	if s.Limiter == nil {
		return true
	}
	if !s.Limiter.Allow("door:"+bucket+":"+device.DeviceUID, limit, window) {
		c.Header("Retry-After", "60")
		fail(c, http.StatusTooManyRequests, "Too many requests. Please try again later.")
		return false
	}
	return true
}

func (s *Server) doorTerminalHeartbeat(c *gin.Context) {
	device, ok := doorTerminalFromContext(c)
	if !ok {
		return
	}
	if !s.allowDoorDeviceRequest(c, device, "heartbeat", doorHeartbeatRate, time.Minute) {
		return
	}
	var request heartbeatRequest
	if !bindJSON(c, &request) {
		return
	}
	now := time.Now().UTC()
	readiness := normalizeDeviceReaderReadiness(request.ReaderReadiness)
	readerKey := normalizeEnrollmentReaderKey(request.ReaderKey)
	if readerKey == "" {
		readerKey = doorReaderKey
	}
	if readerKey != doorReaderKey {
		fail(c, http.StatusUnprocessableEntity, "Door terminals may only report the door reader")
		return
	}
	queueDepth := request.QueueDepth
	if queueDepth < 0 {
		queueDepth = 0
	}
	readerLabel := strings.TrimSpace(request.ReaderLabel)
	if readerLabel == "" {
		readerLabel = "Door reader"
	}

	err := s.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
		reader := models.DeviceReader{
			DeviceRegistrationID: device.ID,
			ReaderKey:            readerKey,
			Label:                readerLabel,
			UART:                 request.ReaderUART,
			Connected:            request.ReaderConnected,
			Readiness:            readiness,
			LastSeenAt:           &now,
			UpdatedAt:            now,
		}
		return tx.Clauses(clause.OnConflict{
			Columns: []clause.Column{{Name: "device_registration_id"}, {Name: "reader_key"}},
			DoUpdates: clause.AssignmentColumns([]string{
				"label", "uart", "connected", "readiness", "last_seen_at", "updated_at",
			}),
		}).Create(&reader).Error
	})
	if err != nil {
		s.Log.Error("door terminal heartbeat failed", "device_id", device.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to record terminal heartbeat")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"server_time": now,
		"terminal": gin.H{
			"id":          device.ID,
			"device_uid":  device.DeviceUID,
			"name":        device.Name,
			"device_type": device.DeviceType,
			"status":      device.Status,
		},
	})
}

func (s *Server) doorTerminalAuthorizedSlots(c *gin.Context) {
	device, ok := doorTerminalFromContext(c)
	if !ok {
		return
	}
	if !s.allowDoorDeviceRequest(c, device, "authorized-slots", doorAccessRate, time.Minute) {
		return
	}
	var members []models.DoorMember
	if err := s.DB.WithContext(c.Request.Context()).
		Where("is_active = true AND status = ?", doorMemberStatusEnrolled).Find(&members).Error; err != nil {
		s.Log.Error("door authorized slot lookup failed", "device_id", device.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load authorized slots")
		return
	}
	slots := make([]int, 0, len(members))
	for _, m := range members {
		slots = append(slots, m.Slot)
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"slots":   slots,
	})
}

func (s *Server) doorTerminalAccess(c *gin.Context) {
	device, ok := doorTerminalFromContext(c)
	if !ok {
		return
	}
	if !s.allowDoorDeviceRequest(c, device, "access", doorAccessRate, time.Minute) {
		return
	}
	var request accessRequest
	if !bindJSON(c, &request) {
		return
	}
	idempotencyKey := strings.TrimSpace(request.IdempotencyKey)
	if idempotencyKey == "" {
		fail(c, http.StatusUnprocessableEntity, "idempotency_key is required")
		return
	}
	if request.FingerprintSlot == nil ||
		*request.FingerprintSlot < doorSlotMin || *request.FingerprintSlot > doorSlotMax {
		fail(c, http.StatusUnprocessableEntity, "fingerprint_slot must be between 1 and 127")
		return
	}
	capturedAt := strings.TrimSpace(request.CapturedAt)
	now := time.Now().UTC()
	captured := now
	if capturedAt != "" {
		parsed, err := time.Parse(time.RFC3339, capturedAt)
		if err == nil && !parsed.After(now.Add(doorSlotSkew)) {
			captured = parsed.UTC()
		}
	}
	var existingLog models.DoorAccessLog
	err := s.DB.WithContext(c.Request.Context()).
		Where("idempotency_key = ?", idempotencyKey).First(&existingLog).Error
	if err == nil {
		c.JSON(http.StatusOK, gin.H{
			"success": true,
			"outcome": "duplicate",
		})
		return
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		s.Log.Error("door access idempotency check failed", "device_id", device.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to process door access")
		return
	}
	var member models.DoorMember
	err = s.DB.WithContext(c.Request.Context()).
		Where("slot = ? AND is_active = true AND status = ?", *request.FingerprintSlot, doorMemberStatusEnrolled).
		First(&member).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(http.StatusOK, gin.H{
			"success": true,
			"outcome": "unknown_slot",
		})
		return
	}
	if err != nil {
		s.Log.Error("door access member lookup failed", "device_id", device.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to process door access")
		return
	}
	memberID := member.ID
	entry := models.DoorAccessLog{
		MemberID:       &memberID,
		Slot:           member.Slot,
		NameSnapshot:   member.Name,
		USNSnapshot:    member.USN,
		OccurredAt:     captured,
		ReceivedAt:     now,
		IdempotencyKey: idempotencyKey,
		DeviceID:       device.ID,
	}
	if err := s.DB.WithContext(c.Request.Context()).Create(&entry).Error; err != nil {
		if isDoorDuplicateKeyError(err) {
			c.JSON(http.StatusOK, gin.H{
				"success": true,
				"outcome": "duplicate",
			})
			return
		}
		s.Log.Error("door access log creation failed", "device_id", device.ID, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to process door access")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"outcome": "granted",
	})
}

type doorImportMember struct {
	Slot  int    `json:"slot"`
	Name  string `json:"name"`
	USN   string `json:"usn"`
	Year  string `json:"year"`
	Email string `json:"email"`
}

type doorImportRequest struct {
	Members []doorImportMember `json:"members"`
}

func parseDoorImportYear(value string) *int {
	for _, char := range strings.TrimSpace(value) {
		if char >= '1' && char <= '4' {
			year := int(char - '0')
			return &year
		}
	}
	return nil
}

func (s *Server) doorTerminalImport(c *gin.Context) {
	device, ok := doorTerminalFromContext(c)
	if !ok {
		return
	}
	if !s.allowDoorDeviceRequest(c, device, "import", doorAccessRate, time.Minute) {
		return
	}
	var request doorImportRequest
	if !bindJSON(c, &request) {
		return
	}
	if len(request.Members) == 0 {
		fail(c, http.StatusUnprocessableEntity, "members is required")
		return
	}
	if len(request.Members) > 10 {
		fail(c, http.StatusUnprocessableEntity, "at most 10 members can be imported per request")
		return
	}
	ctx := c.Request.Context()
	now := time.Now().UTC()
	imported := 0
	skipped := 0
	for _, item := range request.Members {
		slot := item.Slot
		name := strings.TrimSpace(item.Name)
		usn := strings.TrimSpace(item.USN)
		email := strings.TrimSpace(item.Email)
		if slot < doorSlotMin || slot > doorSlotMax || name == "" || usn == "" {
			skipped++
			continue
		}
		if _, message := validateDoorMemberEmail(email); message != "" {
			skipped++
			continue
		}
		year := parseDoorImportYear(item.Year)
		err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			var existing models.DoorMember
			existingErr := tx.Where("slot = ?", slot).First(&existing).Error
			if existingErr != nil && !errors.Is(existingErr, gorm.ErrRecordNotFound) {
				return existingErr
			}
			if existingErr == nil {
				var owner models.DoorMember
				ownerErr := tx.Where("LOWER(usn) = ? AND id <> ?", strings.ToLower(usn), existing.ID).
					First(&owner).Error
				if ownerErr == nil {
					return errDoorImportSkip
				}
				if !errors.Is(ownerErr, gorm.ErrRecordNotFound) {
					return ownerErr
				}
				if err := tx.Model(&models.DoorMember{}).Where("id = ?", existing.ID).
					Updates(map[string]any{
						"name":       name,
						"usn":        usn,
						"year":       year,
						"email":      email,
						"status":     doorMemberStatusEnrolled,
						"is_active":  true,
						"updated_at": now,
					}).Error; err != nil {
					return err
				}
				return tx.Model(&models.DoorEnrollmentSession{}).
					Where("member_id = ? AND is_active = true", existing.ID).
					Updates(map[string]any{
						"is_active":    false,
						"status":       doorSessionStatusCancelled,
						"completed_at": now,
						"updated_at":   now,
					}).Error
			}
			var owner models.DoorMember
			ownerErr := tx.Where("LOWER(usn) = ?", strings.ToLower(usn)).First(&owner).Error
			if ownerErr == nil {
				return errDoorImportSkip
			}
			if !errors.Is(ownerErr, gorm.ErrRecordNotFound) {
				return ownerErr
			}
			member := models.DoorMember{
				Slot:     slot,
				Name:     name,
				USN:      usn,
				Year:     year,
				Email:    email,
				IsActive: true,
				Status:   doorMemberStatusEnrolled,
			}
			return tx.Create(&member).Error
		})
		if err == nil {
			imported++
			continue
		}
		if errors.Is(err, errDoorImportSkip) || isDoorDuplicateKeyError(err) {
			skipped++
			continue
		}
		s.Log.Error("door member import failed", "device_id", device.ID, "slot", slot, "error", err)
		fail(c, http.StatusInternalServerError, "Unable to import door members")
		return
	}
	s.writeDeviceAudit(c, "door_members_imported", "DeviceRegistration", &device.ID, gin.H{
		"imported": imported,
		"skipped":  skipped,
	})
	c.JSON(http.StatusOK, gin.H{
		"success":  true,
		"imported": imported,
		"skipped":  skipped,
	})
}
