package api

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

var (
	loginIDPattern  = regexp.MustCompile(`^[\w.-]+$`)
	usnPattern      = regexp.MustCompile(`^[A-Z0-9]{6,15}$`)
	rollPattern     = regexp.MustCompile(`^[\w-]+$`)
	emailPattern    = regexp.MustCompile(`^[\w+\-.]+@[a-z\d\-]+(\.[a-z\d\-]+)*\.[a-z]+$`)
	memberPhoneExpr = regexp.MustCompile(`^\+?[1-9]\d{7,14}$`)
)

func isGmailAddress(email string) bool {
	email = strings.ToLower(strings.TrimSpace(email))
	if !emailPattern.MatchString(email) {
		return false
	}
	local, domain, found := strings.Cut(email, "@")
	return found && local != "" && domain == "gmail.com"
}

func normalizeMemberIdentifier(identifierType, usn, roll string) (string, string, string, []string) {
	identifierType = strings.ToLower(strings.TrimSpace(identifierType))
	usn = strings.ToUpper(strings.TrimSpace(usn))
	roll = strings.TrimSpace(roll)

	validationErrors := []string{}
	switch identifierType {
	case "":
		switch {
		case usn == "" && roll == "":
			validationErrors = append(validationErrors, "Select USN or Roll Number and enter the identifier")
		case usn != "" && roll != "":
			validationErrors = append(validationErrors, "Provide either a USN or a Roll Number, not both")
		case usn != "":
			identifierType = "usn"
		default:
			identifierType = "roll_number"
		}
	case "usn":
		if usn == "" {
			validationErrors = append(validationErrors, "USN is required")
		}
		if roll != "" {
			validationErrors = append(validationErrors, "Roll Number cannot be used when USN is selected")
		}
	case "roll", "roll_number":
		identifierType = "roll_number"
		if roll == "" {
			validationErrors = append(validationErrors, "Roll Number is required")
		}
		if usn != "" {
			validationErrors = append(validationErrors, "USN cannot be used when Roll Number is selected")
		}
	default:
		validationErrors = append(validationErrors, "Identifier type must be either USN or Roll Number")
	}
	if usn != "" && !usnPattern.MatchString(usn) {
		validationErrors = append(validationErrors, "USN must be 6-15 letters and digits")
	}
	if roll != "" && !rollPattern.MatchString(roll) {
		validationErrors = append(validationErrors, "Roll number contains invalid characters")
	}
	return identifierType, usn, roll, validationErrors
}

type createMemberRequest struct {
	Name                 string `json:"name"`
	IdentifierType       string `json:"identifier_type"`
	USN                  string `json:"usn"`
	RollNumber           string `json:"roll_number"`
	AcademicYear         int    `json:"academic_year"`
	Branch               string `json:"branch"`
	Section              string `json:"section"`
	Email                string `json:"email"`
	Phone                string `json:"phone"`
	Password             string `json:"password"`
	PasswordConfirmation string `json:"password_confirmation"`
	LoginID              string `json:"login_id"`
}

func (s *Server) listMembers(c *gin.Context) {
	s.autoCloseBeforeQueries(c.Request.Context())
	query := s.DB.WithContext(c.Request.Context()).Model(&models.Member{})

	if status := strings.TrimSpace(c.Query("status")); status != "" {
		query = query.Where("status = ?", status)
	}
	if academicYear := strings.TrimSpace(c.Query("academic_year")); academicYear != "" {
		if academicYear == "other" {
			query = query.Where("academic_year IS NULL OR academic_year < 1 OR academic_year > 4")
		} else {
			query = query.Where("academic_year = ?", academicYear)
		}
	}
	if branch := strings.TrimSpace(c.Query("branch")); branch != "" {
		query = query.Where("branch = ?", branch)
	}
	if search := strings.TrimSpace(c.Query("search")); search != "" {
		pattern := "%" + search + "%"
		if c.Query("search_field") == "login_id" {
			query = query.Where("login_id ILIKE ? OR usn ILIKE ? OR roll_number ILIKE ?", pattern, pattern, pattern)
		} else {
			query = query.Where("name ILIKE ? OR login_id ILIKE ? OR email ILIKE ? OR usn ILIKE ? OR roll_number ILIKE ?", pattern, pattern, pattern, pattern, pattern)
		}
	}

	page, perPage := pagination(c, 20)
	var total int64
	if err := query.Count(&total).Error; err != nil {
		s.Log.Error("member count failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load members")
		return
	}

	var members []models.Member
	if err := query.Order("created_at DESC").Offset(offsetFor(page, perPage)).Limit(perPage).Find(&members).Error; err != nil {
		s.Log.Error("member list failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load members")
		return
	}
	s.attachEnrollmentStatuses(c.Request.Context(), members)

	memberIDs := make([]int64, 0, len(members))
	for i := range members {
		memberIDs = append(memberIDs, members[i].ID)
	}
	totals, err := s.memberTotalSeconds(c.Request.Context(), memberIDs)
	if err != nil {
		s.Log.Error("member total seconds failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load member hours")
		return
	}

	items := make([]gin.H, 0, len(members))
	for i := range members {
		item := serializeManagedMemberSummary(&members[i])
		item["total_seconds"] = totals[members[i].ID]
		items = append(items, item)
	}

	c.JSON(http.StatusOK, gin.H{
		"success":    true,
		"members":    items,
		"pagination": makePagination(page, perPage, total),
	})
}

func generateTemporaryMemberPassword() (string, error) {
	buffer := make([]byte, 18)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buffer), nil
}

func (s *Server) createMember(c *gin.Context) {
	var request createMemberRequest
	if !bindJSON(c, &request) {
		return
	}

	requestedByID := int64(0)
	actorEmail := ""
	if user := currentUser(c); user != nil {
		requestedByID = user.ID
		actorEmail = user.Email
	}

	result, err := s.createMemberAccount(c.Request.Context(), memberCreationInput{
		Name:                 request.Name,
		IdentifierType:       request.IdentifierType,
		USN:                  request.USN,
		RollNumber:           request.RollNumber,
		AcademicYear:         request.AcademicYear,
		Branch:               request.Branch,
		Section:              request.Section,
		Email:                request.Email,
		Phone:                request.Phone,
		Password:             request.Password,
		PasswordConfirmation: request.PasswordConfirmation,
		LoginID:              request.LoginID,
	}, requestedByID)
	if err != nil {
		s.respondMemberCreationError(c, err)
		return
	}

	s.audit(c, "member_registration_started", "Member", &result.Member.ID, gin.H{
		"login_id":          result.Member.LoginID,
		"academic_year":     result.Member.AcademicYear,
		"created_by":        actorEmail,
		"registration_step": "pending_fingerprint_enrollment",
		"session_uid":       result.EnrollmentSession.SessionUID,
	})
	c.JSON(http.StatusCreated, gin.H{
		"success":    true,
		"message":    "Member details saved. Complete fingerprint enrollment to activate the account.",
		"member":     serializeManagedMemberFull(&result.Member, &result.User),
		"enrollment": serializeEnrollmentSession(&result.EnrollmentSession, &result.Member, nil),
	})
}

func (s *Server) showMember(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var member models.Member
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Record not found")
		return
	}
	var user models.User
	if err := s.DB.WithContext(c.Request.Context()).First(&user, member.UserID).Error; err != nil {
		fail(c, http.StatusNotFound, "Record not found")
		return
	}

	var enrollment any
	session, err := s.latestEnrollmentSession(c.Request.Context(), member.ID)
	if err == nil {
		if member.Status == memberStatusPendingEnrollment {
			member.EnrollmentStatus = session.Status
		}
		device := s.loadEnrollmentDevice(c.Request.Context(), session.DeviceRegistrationID)
		enrollment = serializeEnrollmentSession(session, &member, device)
	} else if member.Status == memberStatusPendingEnrollment {
		member.EnrollmentStatus = enrollmentStatusPendingDetails
	}

	var registrationEmail any
	if item, emailErr := s.loadRegistrationEmail(c.Request.Context(), member.ID); emailErr == nil {
		registrationEmail = serializeRegistrationEmail(item)
	}

	c.JSON(http.StatusOK, gin.H{
		"success":            true,
		"member":             serializeManagedMemberFull(&member, &user),
		"enrollment":         enrollment,
		"registration_email": registrationEmail,
	})
}

func (s *Server) updateMemberStatus(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var request struct {
		Status string `json:"status"`
	}
	if !bindJSON(c, &request) {
		return
	}
	newStatus := strings.ToLower(strings.TrimSpace(request.Status))
	if newStatus != "active" && newStatus != "inactive" && newStatus != "deactivated" {
		fail(c, http.StatusUnprocessableEntity, "Invalid status. Must be one of: active, inactive, deactivated")
		return
	}

	var member models.Member
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Record not found")
		return
	}
	if member.Status == memberStatusPendingEnrollment {
		fail(c, http.StatusUnprocessableEntity, "Complete or cancel fingerprint enrollment before changing this member's status")
		return
	}
	if member.Status == newStatus {
		fail(c, http.StatusUnprocessableEntity, "Member already has this status")
		return
	}
	previous := member.Status

	ctx := c.Request.Context()
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Member{}).Where("id = ?", member.ID).Update("status", newStatus).Error; err != nil {
			return err
		}
		if newStatus == "active" {
			return tx.Model(&models.User{}).Where("id = ?", member.UserID).Update("active", true).Error
		}
		if err := tx.Model(&models.User{}).Where("id = ?", member.UserID).Update("active", false).Error; err != nil {
			return err
		}
		return tx.Where("user_id = ?", member.UserID).Delete(&models.Session{}).Error
	})
	if err != nil {
		fail(c, http.StatusInternalServerError, "Unable to update member status")
		return
	}

	s.audit(c, "member_status_changed", "Member", &member.ID, gin.H{"from": previous, "to": newStatus})
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Member status updated to " + newStatus,
		"member": gin.H{
			"id":              member.ID,
			"login_id":        member.LoginID,
			"name":            member.Name,
			"email":           member.Email,
			"status":          newStatus,
			"previous_status": previous,
		},
	})
}

func (s *Server) updateMemberFields(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var request struct {
		Name         *string `json:"name"`
		USN          *string `json:"usn"`
		RollNumber   *string `json:"roll_number"`
		AcademicYear *int    `json:"academic_year"`
		Branch       *string `json:"branch"`
		Section      *string `json:"section"`
		Phone        *string `json:"phone"`
	}
	if !bindJSON(c, &request) {
		return
	}

	var member models.Member
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Record not found")
		return
	}

	updates := map[string]any{}
	userUpdates := map[string]any{}
	changes := gin.H{}
	validationErrors := []string{}
	ctx := c.Request.Context()

	if request.Name != nil && strings.TrimSpace(*request.Name) != "" && member.Name != strings.TrimSpace(*request.Name) {
		name := strings.TrimSpace(*request.Name)
		updates["name"] = name
		changes["name"] = gin.H{"from": member.Name, "to": name}
	}
	if request.USN != nil {
		usn := strings.ToUpper(strings.TrimSpace(*request.USN))
		if usn != "" && stringOrEmpty(member.USN) != usn {
			if !usnPattern.MatchString(usn) {
				validationErrors = append(validationErrors, "USN must be 6-15 letters and digits")
			} else {
				var count int64
				if err := s.DB.WithContext(ctx).Model(&models.Member{}).Where("usn = ? AND id <> ?", usn, member.ID).Count(&count).Error; err != nil {
					fail(c, http.StatusInternalServerError, "Unable to update member")
					return
				}
				if count > 0 {
					fail(c, http.StatusUnprocessableEntity, "This USN is already in use by another member")
					return
				}
				updates["usn"] = usn
				changes["usn"] = gin.H{"from": member.USN, "to": usn}
			}
		}
	}
	if request.RollNumber != nil {
		roll := strings.TrimSpace(*request.RollNumber)
		if roll != "" && stringOrEmpty(member.RollNumber) != roll {
			if !rollPattern.MatchString(roll) {
				validationErrors = append(validationErrors, "Roll number contains invalid characters")
			} else {
				var count int64
				if err := s.DB.WithContext(ctx).Model(&models.Member{}).Where("roll_number = ? AND id <> ?", roll, member.ID).Count(&count).Error; err != nil {
					fail(c, http.StatusInternalServerError, "Unable to update member")
					return
				}
				if count > 0 {
					fail(c, http.StatusUnprocessableEntity, "This roll number is already in use by another member")
					return
				}
				updates["roll_number"] = roll
				changes["roll_number"] = gin.H{"from": member.RollNumber, "to": roll}
			}
		}
	}
	if request.AcademicYear != nil && member.AcademicYear != *request.AcademicYear {
		if *request.AcademicYear < 1 || *request.AcademicYear > 8 {
			validationErrors = append(validationErrors, "Academic year must be between 1 and 8")
		} else {
			updates["academic_year"] = *request.AcademicYear
			changes["academic_year"] = gin.H{"from": member.AcademicYear, "to": *request.AcademicYear}
		}
	}
	if request.Branch != nil {
		branch := strings.TrimSpace(*request.Branch)
		if branch != "" && member.Branch != branch {
			updates["branch"] = branch
			changes["branch"] = gin.H{"from": member.Branch, "to": branch}
		}
	}
	if request.Section != nil {
		section := strings.TrimSpace(*request.Section)
		if stringOrEmpty(member.Section) != section {
			updates["section"] = nullableString(section)
			changes["section"] = gin.H{"from": member.Section, "to": section}
		}
	}
	if request.Phone != nil {
		phoneValue := strings.TrimSpace(*request.Phone)
		if phoneValue != "" && member.Phone != phoneValue {
			if !memberPhoneExpr.MatchString(phoneValue) {
				validationErrors = append(validationErrors, "Invalid phone number format")
			} else {
				var count int64
				if err := s.DB.WithContext(ctx).Model(&models.User{}).Where("phone = ? AND id <> ?", phoneValue, member.UserID).Count(&count).Error; err != nil {
					fail(c, http.StatusInternalServerError, "Unable to update member")
					return
				}
				if count > 0 {
					fail(c, http.StatusUnprocessableEntity, "This phone number is already in use")
					return
				}
				updates["phone"] = phoneValue
				userUpdates["phone"] = phoneValue
				changes["phone"] = gin.H{"from": member.Phone, "to": phoneValue}
			}
		}
	}

	if len(validationErrors) > 0 {
		failValidation(c, strings.Join(validationErrors, ", "), validationErrors)
		return
	}
	if len(updates) == 0 {
		fail(c, http.StatusUnprocessableEntity, "No changes provided")
		return
	}

	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Member{}).Where("id = ?", member.ID).Updates(updates).Error; err != nil {
			return err
		}
		if len(userUpdates) > 0 {
			if err := tx.Model(&models.User{}).Where("id = ?", member.UserID).Updates(userUpdates).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		s.Log.Error("member field update failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to update member")
		return
	}

	var updated models.Member
	if err := s.DB.WithContext(ctx).First(&updated, member.ID).Error; err != nil {
		fail(c, http.StatusInternalServerError, "Unable to load member")
		return
	}

	s.audit(c, "official_fields_updated", "Member", &member.ID, changes)
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Official fields updated successfully",
		"member":  serializeManagedMember(&updated),
	})
}

func (s *Server) forceMemberPasswordReset(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var member models.Member
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Record not found")
		return
	}

	ctx := c.Request.Context()
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Member{}).Where("id = ?", member.ID).Update("must_change_password", true).Error; err != nil {
			return err
		}
		return tx.Where("user_id = ?", member.UserID).Delete(&models.Session{}).Error
	})
	if err != nil {
		fail(c, http.StatusInternalServerError, "Unable to force password reset")
		return
	}

	s.audit(c, "password_reset_forced", "Member", &member.ID, gin.H{
		"member_login_id": member.LoginID,
		"member_name":     member.Name,
	})
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Member will be required to change password on next login",
	})
}

func (s *Server) deactivateMember(c *gin.Context) {
	id, ok := pathID(c, "id")
	if !ok {
		return
	}
	var member models.Member
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Record not found")
		return
	}
	if member.Status == memberStatusPendingEnrollment {
		fail(c, http.StatusUnprocessableEntity, "Cancel fingerprint enrollment before deactivating this member")
		return
	}

	now := time.Now().UTC()
	ctx := c.Request.Context()
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&models.Member{}).Where("id = ?", member.ID).Updates(map[string]any{
			"status":     "deactivated",
			"deleted_at": now,
		}).Error; err != nil {
			return err
		}
		if err := tx.Model(&models.User{}).Where("id = ?", member.UserID).Update("active", false).Error; err != nil {
			return err
		}
		return tx.Where("user_id = ?", member.UserID).Delete(&models.Session{}).Error
	})
	if err != nil {
		fail(c, http.StatusInternalServerError, "Unable to deactivate member")
		return
	}

	s.audit(c, "member_deleted", "Member", &member.ID, gin.H{
		"login_id": member.LoginID,
		"name":     member.Name,
		"email":    member.Email,
	})
	c.JSON(http.StatusOK, gin.H{"success": true, "message": "Member account deactivated successfully"})
}

type memberTotalSecondsRow struct {
	MemberID     int64 `json:"member_id"`
	TotalSeconds int64 `json:"total_seconds"`
}

// memberTotalSeconds returns the reset-aware all-time closed-session seconds
// for each of the given member IDs using a single aggregate query.
func (s *Server) memberTotalSeconds(ctx context.Context, memberIDs []int64) (map[int64]int64, error) {
	result := make(map[int64]int64, len(memberIDs))
	if len(memberIDs) == 0 {
		return result, nil
	}
	var rows []memberTotalSecondsRow
	err := s.DB.WithContext(ctx).Raw(`
		WITH latest_reset AS (
			SELECT member_id, MAX(reset_at) AS reset_at
			FROM lab_hour_resets
			GROUP BY member_id
		)
		SELECT m.id AS member_id,
		       COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (
		           a.exit_time - GREATEST(a.entry_time, COALESCE(lr.reset_at, a.entry_time))
		       ))))::bigint, 0) AS total_seconds
		FROM members m
		LEFT JOIN latest_reset lr ON lr.member_id = m.id
		LEFT JOIN attendance_logs a ON a.member_id = m.id
		    AND a.exit_time IS NOT NULL AND a.exit_time > a.entry_time AND a.auto_closed = false
		WHERE m.id = ANY($1)
		GROUP BY m.id
	`, memberIDs).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		result[row.MemberID] = row.TotalSeconds
	}
	return result, nil
}
