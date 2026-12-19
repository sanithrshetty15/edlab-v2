package api

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
	"github.com/sanithrshetty15/edwinslab/backend/internal/phone"
)

type memberCreationInput struct {
	Name                 string
	IdentifierType       string
	USN                  string
	RollNumber           string
	AcademicYear         int
	Branch               string
	Section              string
	Email                string
	Phone                string
	Password             string
	PasswordConfirmation string
	LoginID              string
	DoorMemberID         *int64
	SkipGmailValidation  bool
}

type memberCreationResult struct {
	Member            models.Member
	User              models.User
	EnrollmentSession models.MemberEnrollmentSession
}

type memberCreationError struct {
	Code    string
	Status  int
	Message string
	Details []string
	Err     error
}

func (e *memberCreationError) Error() string {
	return e.Message
}

func memberCreationInternalError(err error) *memberCreationError {
	return &memberCreationError{
		Code:    "internal",
		Status:  http.StatusInternalServerError,
		Message: "Unable to create member",
		Err:     err,
	}
}

func (s *Server) createMemberAccount(ctx context.Context, input memberCreationInput, requestedByID int64) (*memberCreationResult, error) {
	result := &memberCreationResult{}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return s.createMemberAccountTx(tx, input, requestedByID, result)
	})
	if err != nil {
		return nil, err
	}
	result.Member.EnrollmentStatus = enrollmentStatusPendingDetails
	return result, nil
}

func (s *Server) createMemberAccountTx(tx *gorm.DB, input memberCreationInput, requestedByID int64, result *memberCreationResult) error {
	name := strings.TrimSpace(input.Name)
	loginID := strings.TrimSpace(input.LoginID)
	email := strings.ToLower(strings.TrimSpace(input.Email))
	identifierType, usn, roll, identifierErrors := normalizeMemberIdentifier(
		input.IdentifierType,
		input.USN,
		input.RollNumber,
	)
	branch := strings.TrimSpace(input.Branch)
	section := strings.TrimSpace(input.Section)
	normalized := ""
	if strings.TrimSpace(input.Phone) != "" {
		normalized = phone.Normalize(input.Phone)
	}
	password := input.Password
	academicYear := input.AcademicYear

	validationErrors := append([]string{}, identifierErrors...)
	if name == "" {
		validationErrors = append(validationErrors, "Name is required")
	}
	if academicYear < 1 || academicYear > 4 {
		validationErrors = append(validationErrors, "Academic year must be between 1 and 4")
	}
	if branch == "" {
		validationErrors = append(validationErrors, "Branch is required")
	}
	if section == "" {
		validationErrors = append(validationErrors, "Section is required")
	}
	if email != "" && !input.SkipGmailValidation && !isGmailAddress(email) {
		validationErrors = append(validationErrors, "Please provide a valid Gmail address ending in @gmail.com")
	}
	if loginID == "" {
		if identifierType == "roll_number" {
			loginID = roll
		} else {
			loginID = usn
		}
	}
	if loginID == "" {
		validationErrors = append(validationErrors, "Login ID is required")
	} else if !loginIDPattern.MatchString(loginID) {
		validationErrors = append(validationErrors, "Login ID can only contain letters, numbers, dots, and hyphens")
	}
	if normalized != "" && (!phone.IsValid(normalized) || !memberPhoneExpr.MatchString(normalized)) {
		validationErrors = append(validationErrors, "Please provide a valid phone number")
	}
	if password != "" && len(password) < 8 {
		validationErrors = append(validationErrors, "Password must be at least 8 characters")
	}
	if input.PasswordConfirmation != "" && input.PasswordConfirmation != password {
		validationErrors = append(validationErrors, "Password confirmation does not match")
	}
	if len(validationErrors) > 0 {
		return &memberCreationError{
			Code:    "validation",
			Status:  http.StatusUnprocessableEntity,
			Message: strings.Join(validationErrors, ", "),
			Details: validationErrors,
		}
	}
	if password == "" {
		generatedPassword, err := generateTemporaryMemberPassword()
		if err != nil {
			return &memberCreationError{
				Code:    "password_generation_failed",
				Status:  http.StatusInternalServerError,
				Message: "Unable to create member",
				Err:     err,
			}
		}
		password = generatedPassword
	}

	var duplicates struct {
		LoginIDTaken    bool `gorm:"column:login_id_taken"`
		USNTaken        bool `gorm:"column:usn_taken"`
		RollNumberTaken bool `gorm:"column:roll_number_taken"`
		EmailTaken      bool `gorm:"column:email_taken"`
		PhoneTaken      bool `gorm:"column:phone_taken"`
	}
	if err := tx.Raw(`
SELECT
  EXISTS(SELECT 1 FROM members WHERE login_id = ?) AS login_id_taken,
  EXISTS(SELECT 1 FROM members WHERE usn = NULLIF(?::text, '')) AS usn_taken,
  EXISTS(SELECT 1 FROM members WHERE roll_number = NULLIF(?::text, '')) AS roll_number_taken,
  EXISTS(SELECT 1 FROM users WHERE LOWER(email) = NULLIF(?::text, '')) AS email_taken,
  EXISTS(SELECT 1 FROM users WHERE phone = NULLIF(?::text, '')) AS phone_taken`,
		loginID, usn, roll, email, normalized,
	).Scan(&duplicates).Error; err != nil {
		return memberCreationInternalError(err)
	}
	if duplicates.LoginIDTaken {
		return &memberCreationError{
			Code:    "login_id_taken",
			Status:  http.StatusUnprocessableEntity,
			Message: "This login ID is already registered",
		}
	}
	if duplicates.USNTaken {
		return &memberCreationError{
			Code:    "usn_taken",
			Status:  http.StatusUnprocessableEntity,
			Message: "This USN is already registered",
		}
	}
	if duplicates.RollNumberTaken {
		return &memberCreationError{
			Code:    "roll_number_taken",
			Status:  http.StatusUnprocessableEntity,
			Message: "This roll number is already registered",
		}
	}
	if duplicates.EmailTaken {
		return &memberCreationError{
			Code:    "email_in_use",
			Status:  http.StatusUnprocessableEntity,
			Message: "An account with this email already exists",
		}
	}
	if duplicates.PhoneTaken {
		return &memberCreationError{
			Code:    "phone_in_use",
			Status:  http.StatusUnprocessableEntity,
			Message: "An account with this phone number already exists",
		}
	}

	hash, err := s.Security.GenerateHash(password)
	if err != nil {
		return &memberCreationError{
			Code:    "password_hash_failed",
			Status:  http.StatusInternalServerError,
			Message: "Unable to create member",
			Err:     err,
		}
	}

	sessionUID, err := generateEnrollmentSessionUID()
	if err != nil {
		return &memberCreationError{
			Code:    "session_uid_failed",
			Status:  http.StatusInternalServerError,
			Message: "Unable to create member",
			Err:     err,
		}
	}

	var userPhone *string
	if normalized != "" {
		userPhone = &normalized
	}

	var user models.User
	var member models.Member
	var enrollmentSession models.MemberEnrollmentSession

	err = func() error {
		user = models.User{
			Email:          email,
			Phone:          userPhone,
			PasswordDigest: &hash,
			Role:           "member",
			Active:         false,
		}
		if err := tx.Create(&user).Error; err != nil {
			return err
		}
		if err := tx.Model(&models.User{}).Where("id = ?", user.ID).Update("active", false).Error; err != nil {
			return err
		}
		user.Active = false
		member = models.Member{
			UserID:             user.ID,
			Name:               name,
			LoginID:            loginID,
			AcademicYear:       academicYear,
			Branch:             branch,
			Email:              email,
			Phone:              normalized,
			MustChangePassword: true,
			Status:             memberStatusPendingEnrollment,
			DoorMemberID:       input.DoorMemberID,
		}
		if usn != "" {
			member.USN = &usn
		}
		if roll != "" {
			member.RollNumber = &roll
		}
		if section != "" {
			member.Section = &section
		}
		if err := tx.Create(&member).Error; err != nil {
			return err
		}
		enrollmentSession = models.MemberEnrollmentSession{
			SessionUID:    sessionUID,
			MemberID:      member.ID,
			RequestedByID: requestedByID,
			Status:        enrollmentStatusPendingDetails,
			IsActive:      true,
		}
		return tx.Create(&enrollmentSession).Error
	}()
	if err != nil {
		if isDuplicateKeyError(err) {
			return &memberCreationError{
				Code:    "duplicate_key",
				Status:  http.StatusUnprocessableEntity,
				Message: "A member with the same login ID, email, USN, roll number, or phone already exists",
				Err:     err,
			}
		}
		return &memberCreationError{
			Code:    "create_failed",
			Status:  http.StatusUnprocessableEntity,
			Message: "Unable to create member",
			Err:     err,
		}
	}

	result.User = user
	result.Member = member
	result.EnrollmentSession = enrollmentSession
	return nil
}

func (s *Server) respondMemberCreationError(c *gin.Context, err error) {
	var creationErr *memberCreationError
	if errors.As(err, &creationErr) {
		if creationErr.Code == "validation" {
			failValidation(c, creationErr.Message, creationErr.Details)
			return
		}
		if creationErr.Err != nil && s.Log != nil {
			s.Log.Error("member creation failed", "error", creationErr.Err)
		}
		fail(c, creationErr.Status, creationErr.Message)
		return
	}
	if s.Log != nil {
		s.Log.Error("member creation failed", "error", err)
	}
	fail(c, http.StatusUnprocessableEntity, "Unable to create member")
}
