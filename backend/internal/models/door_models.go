package models

import "time"

type DoorMember struct {
	ID        int64     `gorm:"primaryKey" json:"id"`
	Slot      int       `gorm:"not null;uniqueIndex" json:"slot"`
	Name      string    `gorm:"not null" json:"name"`
	USN       string    `gorm:"not null;uniqueIndex:index_door_members_on_usn_lower" json:"usn"`
	Year      *int      `gorm:"column:year" json:"year,omitempty"`
	Email     string    `gorm:"not null" json:"email"`
	IsActive  bool      `gorm:"default:true;index" json:"is_active"`
	Status    string    `gorm:"default:'pending_enrollment'" json:"status"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func (DoorMember) TableName() string {
	return "door_members"
}

type DoorAccessLog struct {
	ID             int64     `gorm:"primaryKey" json:"id"`
	MemberID       *int64    `gorm:"index" json:"member_id,omitempty"`
	Slot           int       `gorm:"not null" json:"slot"`
	NameSnapshot   string    `gorm:"not null" json:"name_snapshot"`
	USNSnapshot    string    `gorm:"not null" json:"usn_snapshot"`
	OccurredAt     time.Time `gorm:"type:timestamptz" json:"occurred_at"`
	ReceivedAt     time.Time `gorm:"type:timestamptz" json:"received_at"`
	IdempotencyKey string    `gorm:"not null;uniqueIndex" json:"-"`
	DeviceID       int64     `gorm:"not null" json:"-"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

func (DoorAccessLog) TableName() string {
	return "door_access_logs"
}

type DoorEnrollmentSession struct {
	ID                   int64      `gorm:"primaryKey" json:"id"`
	SessionUID           string     `gorm:"not null;uniqueIndex" json:"session_uid"`
	MemberID             int64      `gorm:"not null;index" json:"member_id"`
	DeviceRegistrationID int64      `gorm:"not null;index" json:"device_registration_id"`
	Operation            string     `gorm:"not null;default:'enroll';size:24" json:"operation"`
	Status               string     `gorm:"not null;default:'pending';index" json:"status"`
	FingerprintSlot      *int       `json:"fingerprint_slot,omitempty"`
	ReaderKey            *string    `gorm:"size:32" json:"reader_key,omitempty"`
	DeviceUserID         *string    `json:"device_user_id,omitempty"`
	Attempts             int        `gorm:"not null;default:0" json:"attempts"`
	ErrorCode            *string    `json:"error_code,omitempty"`
	ErrorMessage         *string    `json:"error_message,omitempty"`
	CleanupRequired      bool       `gorm:"not null;default:false" json:"cleanup_required"`
	CleanupCompletedAt   *time.Time `json:"cleanup_completed_at,omitempty"`
	IsActive             bool       `gorm:"not null;default:true;index" json:"is_active"`
	ClaimedAt            *time.Time `json:"claimed_at,omitempty"`
	ClaimedByDeviceID    *int64     `json:"claimed_by_device_id,omitempty"`
	ExpiresAt            *time.Time `json:"expires_at,omitempty"`
	StartedAt            *time.Time `json:"started_at,omitempty"`
	CompletedAt          *time.Time `json:"completed_at,omitempty"`
	CreatedAt            time.Time  `json:"created_at"`
	UpdatedAt            time.Time  `json:"updated_at"`
}

func (DoorEnrollmentSession) TableName() string {
	return "door_enrollment_sessions"
}

type DoorBlockedSlot struct {
	Slot int `gorm:"primaryKey" json:"slot"`
}

func (DoorBlockedSlot) TableName() string {
	return "door_blocked_slots"
}
