package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
)

const attendanceSessionsCTE = `
WITH ordered_logs AS (
	SELECT
		al.id,
		al.member_id,
		al.entry_date,
		al.entry_time,
		al.exit_time,
		al.source,
		al.auto_closed,
		LEAD(al.entry_time) OVER (PARTITION BY al.member_id ORDER BY al.entry_time, al.id) AS next_entry_time,
		LEAD(al.auto_closed) OVER (PARTITION BY al.member_id ORDER BY al.entry_time, al.id) AS next_auto_closed,
		LAG(al.auto_closed) OVER (PARTITION BY al.member_id ORDER BY al.entry_time, al.id) AS prev_auto_closed,
		LAG(al.exit_time) OVER (PARTITION BY al.member_id ORDER BY al.entry_time, al.id) AS prev_exit_time
	FROM public.attendance_logs al
),
paired_sessions AS (
	SELECT
		ol.id,
		ol.member_id,
		ol.entry_date,
		ol.entry_time,
		ol.source,
		CASE
			WHEN ol.exit_time IS NOT NULL THEN ol.exit_time
			WHEN ol.next_auto_closed THEN ol.next_entry_time
			ELSE NULL
		END AS exited_time,
		CASE
			WHEN ol.exit_time IS NOT NULL THEN ol.auto_closed
			ELSE COALESCE(ol.next_auto_closed, false)
		END AS auto_closed
	FROM ordered_logs ol
	WHERE ol.auto_closed = false
		OR (ol.auto_closed = true AND ol.exit_time IS NOT NULL AND ol.exit_time <> ol.entry_time)
		OR (
			ol.auto_closed = true
			AND ol.exit_time IS NOT NULL
			AND ol.exit_time = ol.entry_time
			AND (ol.prev_auto_closed IS NULL OR ol.prev_auto_closed = true OR ol.prev_exit_time IS NOT NULL)
		)
)`

const attendanceSecondsSpentSQL = `CASE
	WHEN p.exited_time IS NULL THEN NULL
	WHEN p.auto_closed THEN 0::bigint
	ELSE GREATEST(EXTRACT(EPOCH FROM (p.exited_time - p.entry_time)), 0)::bigint
END`

type attendanceSessionItem struct {
	ID           int64   `gorm:"column:id" json:"id"`
	MemberID     int64   `gorm:"column:member_id" json:"member_id"`
	MemberName   string  `gorm:"column:member_name" json:"member_name"`
	Name         string  `gorm:"column:name" json:"name"`
	USN          string  `gorm:"column:usn" json:"usn"`
	Date         string  `gorm:"column:date" json:"date"`
	EnteredAt    string  `gorm:"column:entered_at" json:"entered_at"`
	ExitedAt     *string `gorm:"column:exited_at" json:"exited_at"`
	SecondsSpent *int64  `gorm:"column:seconds_spent" json:"seconds_spent"`
	AutoClosed   bool    `gorm:"column:auto_closed" json:"auto_closed"`
	Source       string  `gorm:"column:source" json:"source"`
}

func attendanceSessionPaging(c *gin.Context) (int, int, bool) {
	page := 1
	if raw := strings.TrimSpace(c.Query("page")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			fail(c, http.StatusUnprocessableEntity, "page must be a positive integer")
			return 0, 0, false
		}
		page = parsed
	}
	pageSize := 10
	if raw := strings.TrimSpace(c.Query("page_size")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil {
			fail(c, http.StatusUnprocessableEntity, "page_size must be one of 10, 25, 50, 100")
			return 0, 0, false
		}
		switch parsed {
		case 10, 25, 50, 100:
			pageSize = parsed
		default:
			fail(c, http.StatusUnprocessableEntity, "page_size must be one of 10, 25, 50, 100")
			return 0, 0, false
		}
	}
	return page, pageSize, true
}

func attendanceSessionSort(c *gin.Context, allowMemberColumns bool) (string, bool) {
	rawSort := strings.TrimSpace(c.Query("sort"))
	if rawSort == "" {
		rawSort = strings.TrimSpace(c.Query("sort_by"))
	}
	direction := strings.ToLower(strings.TrimSpace(c.Query("direction")))
	if direction == "" {
		direction = strings.ToLower(strings.TrimSpace(c.Query("order")))
	}
	if direction == "" {
		direction = strings.ToLower(strings.TrimSpace(c.Query("sort_dir")))
	}
	if fields := strings.Fields(rawSort); len(fields) > 1 {
		rawSort = fields[0]
		if direction == "" {
			direction = strings.ToLower(fields[1])
		}
	}
	if parts := strings.Split(rawSort, ":"); len(parts) > 1 {
		rawSort = strings.TrimSpace(parts[0])
		if direction == "" {
			direction = strings.ToLower(strings.TrimSpace(parts[1]))
		}
	}
	if rawSort == "" {
		rawSort = "entered_at"
	}
	if direction == "" {
		direction = "desc"
	}
	if direction != "asc" && direction != "desc" {
		fail(c, http.StatusUnprocessableEntity, "direction must be asc or desc")
		return "", false
	}
	key := strings.ToLower(strings.TrimSpace(rawSort))
	var expression string
	switch key {
	case "date", "entry_date":
		expression = "p.entry_date"
	case "entered_at", "entry_time", "entered_time":
		expression = "p.entry_time"
	case "exited_at", "exit_time", "exited_time":
		expression = "p.exited_time"
	case "seconds_spent", "duration":
		expression = attendanceSecondsSpentSQL
	case "auto_closed":
		expression = "p.auto_closed"
	case "source":
		expression = "p.source"
	case "member_name", "name":
		if !allowMemberColumns {
			fail(c, http.StatusUnprocessableEntity, "Invalid sort column")
			return "", false
		}
		expression = "m.name"
	case "usn":
		if !allowMemberColumns {
			fail(c, http.StatusUnprocessableEntity, "Invalid sort column")
			return "", false
		}
		expression = "COALESCE(m.usn, '')"
	default:
		fail(c, http.StatusUnprocessableEntity, "Invalid sort column")
		return "", false
	}
	directionSQL := "DESC"
	if direction == "asc" {
		directionSQL = "ASC"
	}
	if key == "date" || key == "entry_date" {
		return expression + " " + directionSQL + " NULLS LAST, p.entry_time " + directionSQL + ", p.id " + directionSQL, true
	}
	return expression + " " + directionSQL + " NULLS LAST, p.id " + directionSQL, true
}

func (s *Server) attendanceSessionFilter(c *gin.Context, scopedMemberID int64) (string, []any, error) {
	where := " WHERE 1 = 1"
	args := make([]any, 0, 10)
	if scopedMemberID > 0 {
		where += " AND p.member_id = ?"
		args = append(args, scopedMemberID)
		if search := strings.TrimSpace(c.Query("search")); search != "" {
			pattern := "%" + strings.ToLower(search) + "%"
			where += ` AND LOWER(CONCAT_WS(' ',
				COALESCE(p.entry_date::text, ''),
				to_char(p.entry_time, 'YYYY-MM-DD HH24:MI:SS'),
				COALESCE(to_char(p.exited_time, 'YYYY-MM-DD HH24:MI:SS'), ''),
				COALESCE(p.source, ''),
				CASE WHEN p.exited_time IS NULL THEN 'in lab' WHEN p.auto_closed THEN 'auto logout' ELSE '' END
			)) LIKE ?`
			args = append(args, pattern)
		}
		return where, args, nil
	}
	if raw := strings.TrimSpace(c.Query("date")); raw != "" {
		parsed, ok := parseDate(raw)
		if !ok {
			return "", nil, errors.New("invalid date format")
		}
		where += " AND p.entry_date = ?"
		args = append(args, startOfDay(parsed).Format(dateLayout))
	}
	if raw := strings.TrimSpace(c.Query("member_id")); raw != "" {
		memberID, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || memberID < 1 {
			return "", nil, errors.New("invalid member_id")
		}
		where += " AND p.member_id = ?"
		args = append(args, memberID)
	}
	if raw := strings.TrimSpace(c.Query("academic_year")); raw != "" {
		year, err := strconv.Atoi(raw)
		if err != nil || year < 1 {
			return "", nil, errors.New("invalid academic_year")
		}
		where += " AND m.academic_year = ?"
		args = append(args, year)
	}
	if raw := strings.TrimSpace(c.Query("source")); raw != "" {
		where += " AND p.source = ?"
		args = append(args, raw)
	}
	if search := strings.TrimSpace(c.Query("search")); search != "" {
		pattern := "%" + strings.ToLower(search) + "%"
		where += " AND (LOWER(m.name) LIKE ? OR LOWER(COALESCE(m.usn, '')) LIKE ?)"
		args = append(args, pattern, pattern)
	}
	return where, args, nil
}

func (s *Server) attendanceSessionRows(c *gin.Context, scopedMemberID int64) {
	page, pageSize, ok := attendanceSessionPaging(c)
	if !ok {
		return
	}
	orderBy, ok := attendanceSessionSort(c, scopedMemberID == 0)
	if !ok {
		return
	}
	where, filterArgs, err := s.attendanceSessionFilter(c, scopedMemberID)
	if err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	countSQL := attendanceSessionsCTE + `
SELECT COUNT(*)
FROM paired_sessions p
JOIN members m ON m.id = p.member_id` + where
	var total int64
	if err := s.DB.WithContext(c.Request.Context()).Raw(countSQL, filterArgs...).Scan(&total).Error; err != nil {
		s.Log.Error("attendance session count failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load attendance sessions")
		return
	}
	listSQL := attendanceSessionsCTE + `
SELECT
	p.id,
	p.member_id,
	m.name AS member_name,
	m.name AS name,
	COALESCE(m.usn, '') AS usn,
	p.entry_date::text AS date,
	to_char(p.entry_time, 'HH24:MI:SS') AS entered_at,
	CASE WHEN p.exited_time IS NULL THEN NULL ELSE to_char(p.exited_time, 'HH24:MI:SS') END AS exited_at,
	` + attendanceSecondsSpentSQL + ` AS seconds_spent,
	p.auto_closed,
	p.source
FROM paired_sessions p
JOIN members m ON m.id = p.member_id` + where + `
ORDER BY ` + orderBy + `
LIMIT ? OFFSET ?`
	queryArgs := append(append(make([]any, 0, len(filterArgs)+2), filterArgs...), pageSize, offsetFor(page, pageSize))
	items := make([]attendanceSessionItem, 0)
	if err := s.DB.WithContext(c.Request.Context()).Raw(listSQL, queryArgs...).Scan(&items).Error; err != nil {
		s.Log.Error("attendance session list failed", "error", err)
		fail(c, http.StatusInternalServerError, "Unable to load attendance sessions")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success":     true,
		"sessions":    items,
		"total_count": total,
		"total":       total,
		"page":        page,
		"page_size":   pageSize,
		"pagination":  makePagination(page, pageSize, total),
	})
}

func (s *Server) listAttendanceSessions(c *gin.Context) {
	s.attendanceSessionRows(c, 0)
}

func (s *Server) listMyAttendanceSessions(c *gin.Context) {
	member := currentMember(c)
	if member == nil {
		fail(c, http.StatusForbidden, "Member profile is unavailable")
		return
	}
	s.attendanceSessionRows(c, member.ID)
}
