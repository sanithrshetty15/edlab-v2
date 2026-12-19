package api

import (
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/sanithrshetty15/edwinslab/backend/internal/httpx"
	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
	"gorm.io/datatypes"
)

const (
	contextUserKey    = "current_user"
	contextMemberKey  = "current_member"
	contextAdminKey   = "current_admin"
	contextDeviceKey  = "current_device"
	contextSessionKey = "current_session"
)

type authSessionRow struct {
	SessionID        int64      `gorm:"column:session_id"`
	SessionUserID    int64      `gorm:"column:session_user_id"`
	TokenDigest      string     `gorm:"column:token_digest"`
	IPAddress        *string    `gorm:"column:ip_address"`
	UserAgent        *string    `gorm:"column:user_agent"`
	LastActiveAt     time.Time  `gorm:"column:last_active_at"`
	ExpiresAt        *time.Time `gorm:"column:expires_at"`
	SessionCreatedAt time.Time  `gorm:"column:session_created_at"`
	SessionUpdatedAt time.Time  `gorm:"column:session_updated_at"`
	Email            string     `gorm:"column:email"`
	Phone            *string    `gorm:"column:phone"`
	PasswordDigest   *string    `gorm:"column:password_digest"`
	Role             string     `gorm:"column:role"`
	Active           bool       `gorm:"column:active"`
	UserCreatedAt    time.Time  `gorm:"column:user_created_at"`
	UserUpdatedAt    time.Time  `gorm:"column:user_updated_at"`
	AdminID          *int64     `gorm:"column:admin_id"`
	AdminUserID      *int64     `gorm:"column:admin_user_id"`
	AdminName        *string    `gorm:"column:admin_name"`
	AdminIsPrimary   *bool      `gorm:"column:admin_is_primary"`
	AdminCreatedAt   *time.Time `gorm:"column:admin_created_at"`
	AdminUpdatedAt   *time.Time `gorm:"column:admin_updated_at"`
}

func (s *Server) RequireAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		header := strings.TrimSpace(c.GetHeader("Authorization"))
		if !strings.HasPrefix(strings.ToLower(header), "bearer ") {
			httpx.Unauthorized(c, "Authentication token is required")
			c.Abort()
			return
		}
		token := strings.TrimSpace(header[7:])
		if token == "" {
			httpx.Unauthorized(c, "Authentication token is required")
			c.Abort()
			return
		}
		ctx := c.Request.Context()
		now := time.Now().UTC()
		digest := s.Security.TokenDigest(token)
		adminExpiry := now.Add(s.Config.SessionTTLAdmin)
		var row authSessionRow
		query := s.DB.WithContext(ctx).Raw(`
UPDATE sessions AS s
SET last_active_at = ?, expires_at = CASE WHEN u.role = 'admin' THEN ? ELSE s.expires_at END, updated_at = ?
FROM users AS u
LEFT JOIN admins AS a ON a.user_id = u.id
WHERE s.user_id = u.id
  AND s.token_digest = ?
  AND (s.expires_at IS NULL OR s.expires_at > ?)
  AND u.active = true
RETURNING
  s.id AS session_id,
  s.user_id AS session_user_id,
  s.token_digest,
  s.ip_address,
  s.user_agent,
  s.last_active_at,
  s.expires_at,
  s.created_at AS session_created_at,
  s.updated_at AS session_updated_at,
  u.email,
  u.phone,
  u.password_digest,
  u.role,
  u.active,
  u.created_at AS user_created_at,
  u.updated_at AS user_updated_at,
  a.id AS admin_id,
  a.user_id AS admin_user_id,
  a.name AS admin_name,
  a.is_primary AS admin_is_primary,
  a.created_at AS admin_created_at,
  a.updated_at AS admin_updated_at`,
			now, adminExpiry, now, digest, now,
		).Scan(&row)
		if query.Error != nil {
			s.Log.Error("session authentication failed", "error", query.Error)
			httpx.Error(c, http.StatusInternalServerError, "Unable to authenticate")
			c.Abort()
			return
		}
		if query.RowsAffected == 0 {
			var inactive struct {
				Active bool `gorm:"column:active"`
			}
			fallback := s.DB.WithContext(ctx).Raw(`
SELECT u.active
FROM sessions AS s
JOIN users AS u ON u.id = s.user_id
WHERE s.token_digest = ?
  AND (s.expires_at IS NULL OR s.expires_at > ?)
LIMIT 1`, digest, now).Scan(&inactive)
			if fallback.Error != nil {
				s.Log.Error("session fallback lookup failed", "error", fallback.Error)
				httpx.Error(c, http.StatusInternalServerError, "Unable to authenticate")
				c.Abort()
				return
			}
			if fallback.RowsAffected > 0 && !inactive.Active {
				httpx.Forbidden(c, "Account is inactive")
				c.Abort()
				return
			}
			httpx.Unauthorized(c, "Invalid or expired session")
			c.Abort()
			return
		}

		session := models.Session{
			ID:           row.SessionID,
			UserID:       row.SessionUserID,
			TokenDigest:  row.TokenDigest,
			IPAddress:    row.IPAddress,
			UserAgent:    row.UserAgent,
			LastActiveAt: row.LastActiveAt,
			ExpiresAt:    row.ExpiresAt,
			CreatedAt:    row.SessionCreatedAt,
			UpdatedAt:    row.SessionUpdatedAt,
		}
		user := models.User{
			ID:             row.SessionUserID,
			Email:          row.Email,
			Phone:          row.Phone,
			PasswordDigest: row.PasswordDigest,
			Role:           row.Role,
			Active:         row.Active,
			CreatedAt:      row.UserCreatedAt,
			UpdatedAt:      row.UserUpdatedAt,
		}
		c.Set(contextUserKey, &user)
		c.Set(contextSessionKey, &session)

		if user.Role == "member" {
			var member models.Member
			if err := s.DB.WithContext(ctx).Where("user_id = ? AND deleted_at IS NULL", user.ID).First(&member).Error; err == nil {
				c.Set(contextMemberKey, &member)
			}
		}
		if user.Role == "admin" && row.AdminID != nil {
			admin := models.Admin{
				ID:        *row.AdminID,
				UserID:    user.ID,
				Name:      *row.AdminName,
				IsPrimary: row.AdminIsPrimary != nil && *row.AdminIsPrimary,
			}
			if row.AdminUserID != nil {
				admin.UserID = *row.AdminUserID
			}
			if row.AdminCreatedAt != nil {
				admin.CreatedAt = *row.AdminCreatedAt
			}
			if row.AdminUpdatedAt != nil {
				admin.UpdatedAt = *row.AdminUpdatedAt
			}
			c.Set(contextAdminKey, &admin)
		}
		c.Next()
	}
}

func (s *Server) RequireAdmin() gin.HandlerFunc {
	return func(c *gin.Context) {
		user := currentUser(c)
		if user == nil || user.Role != "admin" {
			httpx.Forbidden(c, "Administrator access is required")
			c.Abort()
			return
		}
		c.Next()
	}
}

// RequireDevice authenticates an ESP32/biometric device from X-Device-Token
// (or a raw X-Device-Api-Key) and stores it in the request context.
func (s *Server) RequireDevice() gin.HandlerFunc {
	return func(c *gin.Context) {
		device, ok := s.authenticateDeviceOrFail(c)
		if !ok {
			c.Abort()
			return
		}
		c.Set(contextDeviceKey, device)
		c.Next()
	}
}

// OptionalDevice authenticates a device when credentials are present but never
// rejects the request. It is used by routes that also support HMAC-only
// submissions without a device token.
func (s *Server) OptionalDevice() gin.HandlerFunc {
	return func(c *gin.Context) {
		if device, ok := s.authenticateDevice(c); ok {
			c.Set(contextDeviceKey, device)
		}
		c.Next()
	}
}

func (s *Server) RequireMember() gin.HandlerFunc {
	return func(c *gin.Context) {
		user := currentUser(c)
		if user == nil || user.Role != "member" {
			httpx.Forbidden(c, "Member access is required")
			c.Abort()
			return
		}
		if currentMember(c) == nil {
			httpx.Forbidden(c, "Member profile is unavailable")
			c.Abort()
			return
		}
		c.Next()
	}
}

func (s *Server) RequirePrimaryAdmin() gin.HandlerFunc {
	return func(c *gin.Context) {
		admin := currentAdmin(c)
		if admin == nil || !admin.IsPrimary {
			httpx.Forbidden(c, "Primary administrator access is required")
			c.Abort()
			return
		}
		c.Next()
	}
}

func (s *Server) RequirePasswordChangeCompleted() gin.HandlerFunc {
	return func(c *gin.Context) {
		user := currentUser(c)
		if user == nil || user.Role == "admin" {
			c.Next()
			return
		}
		member := currentMember(c)
		if member != nil && member.MustChangePassword {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"success":              false,
				"message":              "You must change your password before accessing this feature",
				"must_change_password": true,
			})
			return
		}
		c.Next()
	}
}

func (s *Server) RateLimit(key string, limit int, window time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		bucket := key + ":" + c.ClientIP()
		if !s.Limiter.Allow(bucket, limit, window) {
			c.Header("Retry-After", "60")
			httpx.Error(c, http.StatusTooManyRequests, "Too many requests. Please try again later.")
			c.Abort()
			return
		}
		c.Next()
	}
}

func currentUser(c *gin.Context) *models.User {
	value, exists := c.Get(contextUserKey)
	if !exists {
		return nil
	}
	user, _ := value.(*models.User)
	return user
}

func currentMember(c *gin.Context) *models.Member {
	value, exists := c.Get(contextMemberKey)
	if !exists {
		return nil
	}
	member, _ := value.(*models.Member)
	return member
}

func currentDevice(c *gin.Context) *models.DeviceRegistration {
	value, exists := c.Get(contextDeviceKey)
	if !exists {
		return nil
	}
	device, _ := value.(*models.DeviceRegistration)
	return device
}

func currentAdmin(c *gin.Context) *models.Admin {
	value, exists := c.Get(contextAdminKey)
	if !exists {
		return nil
	}
	admin, _ := value.(*models.Admin)
	return admin
}

func currentSession(c *gin.Context) *models.Session {
	value, exists := c.Get(contextSessionKey)
	if !exists {
		return nil
	}
	session, _ := value.(*models.Session)
	return session
}

func (s *Server) audit(c *gin.Context, action, resourceType string, resourceID *int64, details any) {
	user := currentUser(c)
	var userID *int64
	if user != nil {
		value := user.ID
		userID = &value
	}
	encoded, _ := json.Marshal(details)
	if len(encoded) == 0 {
		encoded = []byte("{}")
	}
	ip := c.ClientIP()
	entry := models.AuditLog{
		UserID:       userID,
		Action:       action,
		ResourceType: resourceType,
		ResourceID:   resourceID,
		Details:      datatypes.JSON(encoded),
		IPAddress:    &ip,
	}
	if err := s.DB.WithContext(c.Request.Context()).Create(&entry).Error; err != nil {
		s.Log.Error("audit log write failed", "action", action, "error", err)
	}
}
