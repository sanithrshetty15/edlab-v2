package api

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

type resetLabHoursRequest struct {
	AcademicYear int     `json:"academic_year"`
	MemberIDs    []int64 `json:"member_ids"`
	ConfirmText  string  `json:"confirm_text"`
	DryRun       bool    `json:"dry_run"`
}

func (s *Server) resetLabHours(c *gin.Context) {
	var request resetLabHoursRequest
	if !bindJSON(c, &request) {
		return
	}
	if request.AcademicYear < 1 || request.AcademicYear > 8 {
		fail(c, http.StatusUnprocessableEntity, "Academic year must be between 1 and 8")
		return
	}
	if strings.TrimSpace(request.ConfirmText) != "RESET" {
		fail(c, http.StatusUnprocessableEntity, "Confirmation text must be exactly RESET")
		return
	}
	user := currentUser(c)
	if user == nil || user.Role != "admin" {
		fail(c, http.StatusForbidden, "Admin access required")
		return
	}

	ctx := c.Request.Context()
	s.autoCloseBeforeQueries(ctx)
	query := s.DB.WithContext(ctx).Model(&models.Member{}).
		Where("academic_year = ?", request.AcademicYear)
	if len(request.MemberIDs) > 0 {
		query = query.Where("id IN ?", request.MemberIDs)
	}
	var members []models.Member
	if err := query.Find(&members).Error; err != nil {
		s.Log.Error("reset lab hours member lookup failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load target members")
		return
	}

	totals, err := s.memberTotalSeconds(ctx, memberIDsFrom(members))
	if err != nil {
		s.Log.Error("reset lab hours total seconds failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to compute current hours")
		return
	}

	now := time.Now().UTC()

	if request.DryRun {
		c.JSON(http.StatusOK, gin.H{
			"success":  true,
			"dry_run":  true,
			"affected": len(members),
		})
		return
	}

	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for _, m := range members {
			reset := models.LabHourReset{
				MemberID:             m.ID,
				ResetAt:              now,
				ResetByID:            &user.ID,
				PreviousTotalSeconds: totals[m.ID],
				Note:                 nullableString(fmt.Sprintf("academic_year=%d", request.AcademicYear)),
			}
			if err := tx.Create(&reset).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		s.Log.Error("reset lab hours insert failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to record reset")
		return
	}

	s.audit(c, "lab_hours_reset", "LabHourReset", nil, gin.H{
		"academic_year": request.AcademicYear,
		"affected":      len(members),
		"member_ids":    memberIDsFrom(members),
		"reset_at":      now,
	})

	c.JSON(http.StatusOK, gin.H{
		"success":  true,
		"affected": len(members),
		"reset_at": now,
	})
}

func memberIDsFrom(members []models.Member) []int64 {
	ids := make([]int64, 0, len(members))
	for _, m := range members {
		ids = append(ids, m.ID)
	}
	return ids
}
