package api

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

var errDoorCopyDryRun = errors.New("door copy dry run")

type doorMemberCopyRequest struct {
	DoorMemberIDs       []int64 `json:"door_member_ids"`
	Branch              string  `json:"branch"`
	Section             string  `json:"section"`
	DefaultAcademicYear int     `json:"default_academic_year"`
	IncludeInactive     bool    `json:"include_inactive"`
	DryRun              bool    `json:"dry_run"`
}

type doorMemberCopyResult struct {
	DoorMemberID int64  `json:"door_member_id"`
	USN          string `json:"usn"`
	Status       string `json:"status"`
	Reason       string `json:"reason,omitempty"`
	Warning      string `json:"warning,omitempty"`
	MemberID     int64  `json:"member_id,omitempty"`
	LoginID      string `json:"login_id,omitempty"`
}

type doorMemberCopyResponse struct {
	Success     bool                   `json:"success"`
	DryRun      bool                   `json:"dry_run"`
	Created     int                    `json:"created"`
	WouldCreate int                    `json:"would_create"`
	Skipped     int                    `json:"skipped"`
	Results     []doorMemberCopyResult `json:"results"`
}

func (s *Server) copyDoorMembersToAttendance(c *gin.Context) {
	var request doorMemberCopyRequest
	if !bindJSON(c, &request) {
		return
	}

	branch := strings.TrimSpace(request.Branch)
	section := strings.TrimSpace(request.Section)
	validationErrors := []string{}
	if branch == "" {
		validationErrors = append(validationErrors, "Branch is required")
	}
	if section == "" {
		validationErrors = append(validationErrors, "Section is required")
	}
	if request.DefaultAcademicYear != 0 && (request.DefaultAcademicYear < 1 || request.DefaultAcademicYear > 4) {
		validationErrors = append(validationErrors, "Default academic year must be between 1 and 4")
	}
	if len(validationErrors) > 0 {
		failValidation(c, strings.Join(validationErrors, ", "), validationErrors)
		return
	}
	request.Branch = branch
	request.Section = section

	restricted := len(request.DoorMemberIDs) > 0
	doorMemberIDs := make([]int64, 0, len(request.DoorMemberIDs))
	seenIDs := make(map[int64]bool, len(request.DoorMemberIDs))
	for _, id := range request.DoorMemberIDs {
		if id <= 0 || seenIDs[id] {
			continue
		}
		seenIDs[id] = true
		doorMemberIDs = append(doorMemberIDs, id)
	}

	ctx := c.Request.Context()
	query := s.DB.WithContext(ctx).Order("id ASC")
	if restricted {
		query = query.Where("id IN ?", doorMemberIDs)
	}
	var doorMembers []models.DoorMember
	if err := query.Find(&doorMembers).Error; err != nil {
		if s.Log != nil {
			s.Log.Error("door member copy lookup failed", "error", err)
		}
		fail(c, http.StatusInternalServerError, "Unable to load door members")
		return
	}

	requestedByID := int64(0)
	if user := currentUser(c); user != nil {
		requestedByID = user.ID
	}

	response := doorMemberCopyResponse{
		Success: true,
		DryRun:  request.DryRun,
		Results: make([]doorMemberCopyResult, 0, len(doorMembers)),
	}
	for i := range doorMembers {
		result := s.copyDoorMemberToAttendance(ctx, doorMembers[i], request, requestedByID)
		switch result.Status {
		case "created":
			response.Created++
		case "would_create":
			response.WouldCreate++
		case "skipped":
			response.Skipped++
		}
		response.Results = append(response.Results, result)
	}

	if !request.DryRun {
		s.audit(c, "door_members_copied_to_attendance", "DoorMember", nil, gin.H{
			"requested": len(doorMembers),
			"created":   response.Created,
			"skipped":   response.Skipped,
		})
	}
	c.JSON(http.StatusOK, response)
}

func (s *Server) copyDoorMemberToAttendance(ctx context.Context, door models.DoorMember, request doorMemberCopyRequest, requestedByID int64) doorMemberCopyResult {
	result := doorMemberCopyResult{
		DoorMemberID: door.ID,
		USN:          strings.TrimSpace(door.USN),
	}
	skip := func(reason string) doorMemberCopyResult {
		result.Status = "skipped"
		result.Reason = reason
		return result
	}

	name := strings.TrimSpace(door.Name)
	if name == "" || strings.HasPrefix(strings.ToLower(name), "unnamed slot") {
		return skip("unnamed_slot")
	}
	if !request.IncludeInactive && !door.IsActive {
		return skip("inactive")
	}

	usn := strings.ToUpper(strings.TrimSpace(door.USN))
	if usn == "" {
		return skip("missing_usn")
	}
	if !usnPattern.MatchString(usn) {
		return skip("invalid_usn")
	}

	email := strings.ToLower(strings.TrimSpace(door.Email))
	if email != "" && !emailPattern.MatchString(email) {
		return skip("invalid_email")
	}
	if email != "" && !isGmailAddress(email) {
		result.Warning = "Email is not a Gmail address"
	}

	academicYear := request.DefaultAcademicYear
	if door.Year != nil && *door.Year >= 1 && *door.Year <= 4 {
		academicYear = *door.Year
	}
	if academicYear < 1 || academicYear > 4 {
		return skip("missing_academic_year")
	}

	var created memberCreationResult
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var existing models.Member
		lookup := tx.Where("door_member_id = ?", door.ID).Limit(1).Find(&existing)
		if lookup.Error != nil {
			return lookup.Error
		}
		if lookup.RowsAffected > 0 {
			result.Status = "skipped"
			result.Reason = "already_imported"
			return nil
		}

		lookup = tx.Where("UPPER(usn) = ?", usn).Limit(1).Find(&existing)
		if lookup.Error != nil {
			return lookup.Error
		}
		if lookup.RowsAffected > 0 {
			result.Status = "skipped"
			result.Reason = "already_member"
			return nil
		}

		lookup = tx.Where("UPPER(login_id) = ?", usn).Limit(1).Find(&existing)
		if lookup.Error != nil {
			return lookup.Error
		}
		if lookup.RowsAffected > 0 {
			result.Status = "skipped"
			result.Reason = "login_id_taken"
			return nil
		}

		doorMemberID := door.ID
		input := memberCreationInput{
			Name:                door.Name,
			IdentifierType:      "usn",
			USN:                 door.USN,
			AcademicYear:        academicYear,
			Branch:              request.Branch,
			Section:             request.Section,
			Email:               door.Email,
			DoorMemberID:        &doorMemberID,
			SkipGmailValidation: true,
		}
		if err := s.createMemberAccountTx(tx, input, requestedByID, &created); err != nil {
			return err
		}
		if request.DryRun {
			return errDoorCopyDryRun
		}
		return nil
	})
	if errors.Is(err, errDoorCopyDryRun) {
		result.Status = "would_create"
		result.LoginID = created.Member.LoginID
		return result
	}
	if err != nil {
		var creationErr *memberCreationError
		if errors.As(err, &creationErr) {
			switch creationErr.Code {
			case "usn_taken":
				return skip("already_member")
			case "login_id_taken":
				return skip("login_id_taken")
			case "email_in_use":
				return skip("email_in_use")
			}
		}
		if s.Log != nil {
			s.Log.Error("door member copy failed", "door_member_id", door.ID, "error", err)
		}
		return skip("create_failed")
	}
	if result.Status == "skipped" {
		return result
	}

	result.Status = "created"
	result.MemberID = created.Member.ID
	result.LoginID = created.Member.LoginID
	return result
}
