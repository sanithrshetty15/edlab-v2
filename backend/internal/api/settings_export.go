package api

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
)

type attendanceExportRow struct {
	Name         string  `json:"name"`
	USN          *string `json:"usn"`
	TotalSeconds int64   `json:"total_seconds"`
}

func (s *Server) attendanceExport(c *gin.Context) {
	s.autoCloseBeforeQueries(c.Request.Context())
	user := currentUser(c)
	if user == nil || user.Role != "admin" {
		fail(c, http.StatusForbidden, "Admin access required")
		return
	}

	academicYear := c.Query("academic_year")
	dateFrom := c.Query("date_from")
	dateTo := c.Query("date_to")

	year, err := strconv.Atoi(academicYear)
	if err != nil || year < 1 || year > 8 {
		fail(c, http.StatusUnprocessableEntity, "Academic year must be between 1 and 8")
		return
	}

	loc := appLocation()
	var rangeStart, rangeEnd time.Time
	hasRange := false
	if dateFrom != "" {
		parsed, ok := parseDate(dateFrom)
		if !ok {
			fail(c, http.StatusUnprocessableEntity, "Invalid date_from")
			return
		}
		rangeStart = startOfDay(parsed)
		hasRange = true
	}
	if dateTo != "" {
		parsed, ok := parseDate(dateTo)
		if !ok {
			fail(c, http.StatusUnprocessableEntity, "Invalid date_to")
			return
		}
		rangeEnd = startOfDay(parsed).Add(24 * time.Hour)
		hasRange = true
	}
	if !hasRange {
		rangeStart = time.Date(1, 1, 1, 0, 0, 0, 0, loc)
		rangeEnd = time.Date(9999, 12, 31, 23, 59, 59, 0, loc)
	}

	var rows []attendanceExportRow
	err = s.DB.WithContext(c.Request.Context()).Raw(`
		SELECT m.name, m.usn,
		       COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (
		           LEAST(a.exit_time, $2) - GREATEST(a.entry_time, $1)
		       )))) FILTER (WHERE a.id IS NOT NULL), 0)::bigint AS total_seconds
		FROM members m
		LEFT JOIN attendance_logs a ON a.member_id = m.id
		    AND a.exit_time IS NOT NULL AND a.exit_time > a.entry_time AND a.auto_closed = false
		WHERE m.academic_year = $3
		GROUP BY m.id, m.name, m.usn
		ORDER BY m.name
	`, rangeStart, rangeEnd, year).Scan(&rows).Error
	if err != nil {
		s.Log.Error("attendance export failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to export attendance data")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"rows":    rows,
	})
}

func (s *Server) registerSettingsRoutes(api *gin.RouterGroup) {
	settings := api.Group("/settings")
	settings.Use(s.RequireAuth(), s.RequireAdmin())
	settings.GET("/attendance-export", s.attendanceExport)
}
