package api

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"github.com/sanithrshetty15/edwinslab/backend/internal/models"
)

// parseRange parses a range query and returns the start/end dates in the lab timezone.
// Supported values: "7d", "30d", "90d", "all", default "30d"
func parseRange(rangeParam string, now time.Time) (from, to time.Time) {
	switch rangeParam {
	case "7d":
		from = now.AddDate(0, 0, -7)
		to = now
	case "30d":
		from = now.AddDate(0, 0, -30)
		to = now
	case "90d":
		from = now.AddDate(0, 0, -90)
		to = now
	case "all":
		from = time.Time{}
		to = time.Time{}
	default:
		// Default to 30 days
		from = now.AddDate(0, 0, -30)
		to = now
	}
	// Ensure from is not zero time for clipping logic
	if from.IsZero() {
		from = now.AddDate(0, 0, -30)
	}
	return
}

// clipSeconds returns the number of whole seconds of overlap between [start, end)
// and the window [windowStart, windowEnd). Returns 0 if there is no overlap.
func clipSeconds(start, end, windowStart, windowEnd time.Time) int64 {
	if end.IsZero() || start.After(end) || windowStart.After(windowEnd) {
		return 0
	}
	if start.Before(windowStart) {
		start = windowStart
	}
	if end.After(windowEnd) {
		end = windowEnd
	}
	if start.After(end) {
		return 0
	}
	return int64(end.Sub(start).Seconds())
}

// splitByDay splits the interval [start, end) at lab timezone midnight boundaries.
// It returns a list of day boundary times (start of each day segment).
func splitByDay(start, end time.Time, loc *time.Location) []time.Time {
	if start.After(end) || start.IsZero() {
		return nil
	}

	var boundaries []time.Time

	// Find the first midnight at or after start
	firstMidnight := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, loc)
	if !start.Equal(firstMidnight) {
		boundaries = append(boundaries, firstMidnight)
	}

	// Add subsequent midnights until we pass end
	for {
		nextMidnight := firstMidnight.AddDate(0, 0, 1)
		if nextMidnight.After(end) {
			break
		}
		boundaries = append(boundaries, nextMidnight)
		firstMidnight = nextMidnight
	}

	return boundaries
}

// attendanceSessionRow is a lightweight row type for attendance_logs queries.
type attendanceSessionRow struct {
	EntryTime time.Time
	ExitTime  *time.Time
	Source    string
}

// computeAttendanceSummary computes the full attendance summary in pure Go.
// It takes the member's closed attendance sessions and does all maths in memory,
// so it can be tested directly without database access.
//
// Design per spec:
// - clipSeconds returns overlap in whole seconds
// - splitByDay splits an interval at lab-timezone midnights into per day pieces
// - Today, this week (Monday to Sunday), this month, all time and range_total are sums of clipped overlaps with their window
// - The days series is the sum of the per day pieces for each day in the range, including zero days
// - Visits in a range are the sessions whose entry_time falls in the range
// - Average and longest are over whole sessions in the range
// - Sessions with exit before entry or zero length are excluded and counted in excluded_invalid_sessions
// - An open session is never added to totals; it is returned as current_session
func computeAttendanceSummary(
	sessions []attendanceSessionRow,
	openStart *time.Time,
	now time.Time,
	loc *time.Location,
	rangeStart, rangeEnd time.Time,
	resetAt *time.Time,
) attendanceSummary {

	summary := attendanceSummary{
		DaySecondsPerDay: make(map[string]int64),
	}

	// Collect whole (closed) sessions, excluding invalid ones
	type wholeSession struct {
		EntryTime time.Time
		ExitTime  time.Time
		Duration  int64
	}

	var wholeSessions []wholeSession
	var excludedInvalidCount int64

	for _, s := range sessions {
		// Skip zero-length or exit-before-entry sessions
		if s.ExitTime == nil || s.EntryTime.After(*s.ExitTime) {
			excludedInvalidCount++
			continue
		}
		entryTime := s.EntryTime
		exitTime := *s.ExitTime
		if !s.EntryTime.Before(exitTime) {
			excludedInvalidCount++
			continue
		}
		// A reset marker zeroes hours before it: clip the session start to the
		// latest reset_at so only the part after the reset counts.
		if resetAt != nil && !resetAt.IsZero() && resetAt.After(entryTime) {
			entryTime = *resetAt
		}
		if !entryTime.Before(exitTime) {
			continue
		}
		duration := exitTime.Sub(entryTime).Seconds()
		if duration <= 0 {
			continue
		}
		wholeSessions = append(wholeSessions, wholeSession{
			EntryTime: entryTime,
			ExitTime:  exitTime,
			Duration:  int64(duration),
		})
	}

	// All time total = sum of all whole session durations
	var allTimeSeconds int64
	var longestSessionSeconds int64
	for _, s := range wholeSessions {
		allTimeSeconds += s.Duration
		if s.Duration > longestSessionSeconds {
			longestSessionSeconds = s.Duration
		}
	}
	summary.AllTimeSeconds = allTimeSeconds
	summary.LongestSessionSeconds = longestSessionSeconds
	summary.ExcludedInvalidCount = excludedInvalidCount

	// Today total = clip to today window
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)
	todayEnd := todayStart.Add(24 * time.Hour)
	var todaySeconds int64
	for _, s := range wholeSessions {
		todaySeconds += clipSeconds(s.EntryTime, s.ExitTime, todayStart, todayEnd)
	}
	summary.TodaySeconds = todaySeconds

	// This week total = clip to week window (Monday to Sunday)
	startOfWeek := now
	for startOfWeek.Weekday() != time.Monday {
		startOfWeek = startOfWeek.AddDate(0, 0, -1)
	}
	startOfWeek = time.Date(startOfWeek.Year(), startOfWeek.Month(), startOfWeek.Day(), 0, 0, 0, 0, loc)
	endOfWeek := startOfWeek.AddDate(0, 0, 7)

	var thisWeekSeconds int64
	for _, s := range wholeSessions {
		thisWeekSeconds += clipSeconds(s.EntryTime, s.ExitTime, startOfWeek, endOfWeek)
	}
	summary.ThisWeekSeconds = thisWeekSeconds

	// This month total = clip to month window
	startOfMonth := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, loc)
	endOfMonth := startOfMonth.AddDate(0, 1, 0)

	var thisMonthSeconds int64
	for _, s := range wholeSessions {
		thisMonthSeconds += clipSeconds(s.EntryTime, s.ExitTime, startOfMonth, endOfMonth)
	}
	summary.ThisMonthSeconds = thisMonthSeconds

	// Range total = clip to [rangeStart, rangeEnd)
	var rangeTotalSeconds int64
	if !rangeStart.IsZero() && !rangeEnd.IsZero() {
		for _, s := range wholeSessions {
			rangeTotalSeconds += clipSeconds(s.EntryTime, s.ExitTime, rangeStart, rangeEnd)
		}
	}
	summary.RangeTotalSeconds = rangeTotalSeconds

	// Per-day pieces: for each whole session, split at lab timezone midnights
	// and add each piece to its day bucket
	dayMap := make(map[string]int64) // "2006-01-02" -> seconds

	// First, ensure all days in the range are in the map
	currentDate := rangeStart
	for !currentDate.After(rangeEnd) {
		dayKey := currentDate.Format("2006-01-02")
		if _, ok := dayMap[dayKey]; !ok {
			dayMap[dayKey] = 0
		}
		currentDate = currentDate.AddDate(0, 0, 1)
	}

	// Now overlay the clipped session data per day
	for _, s := range wholeSessions {
		dayBoundaries := splitByDay(s.EntryTime, s.ExitTime, loc)

		prev := s.EntryTime
		for idx := 0; idx < len(dayBoundaries); idx++ {
			boundary := dayBoundaries[idx]
			if boundary.After(prev) {
				segmentEnd := boundary
				clipped := clipSeconds(prev, segmentEnd, rangeStart, rangeEnd)
				if clipped > 0 {
					segDate := boundary.Format("2006-01-02")
					dayMap[segDate] += clipped
				}
			}
			prev = boundary
		}
		if prev.Before(s.ExitTime) {
			segmentEnd := s.ExitTime
			clipped := clipSeconds(prev, segmentEnd, rangeStart, rangeEnd)
			if clipped > 0 {
				segDate := prev.Format("2006-01-02")
				dayMap[segDate] += clipped
			}
		}
	}

	// Convert dayMap to sorted day boundaries (the DayPieces field)
	var dayPieces []time.Time
	currentDate = rangeStart
	for !currentDate.After(rangeEnd) {
		dayPieces = append(dayPieces, currentDate)
		currentDate = currentDate.AddDate(0, 0, 1)
	}
	summary.DayPieces = dayPieces
	summary.DaySecondsPerDay = dayMap

	// Average session seconds (over whole sessions)
	var averageSessionSeconds float64
	if len(wholeSessions) > 0 {
		averageSessionSeconds = float64(allTimeSeconds) / float64(len(wholeSessions))
	}
	summary.AverageSessionSeconds = averageSessionSeconds

	// Range average session seconds
	var rangeAverageSessionSeconds float64
	if len(wholeSessions) > 0 && rangeTotalSeconds > 0 {
		var rangeSessionCount int
		for _, s := range wholeSessions {
			if !s.EntryTime.Before(rangeStart) && !s.EntryTime.After(rangeEnd) {
				rangeSessionCount++
			}
		}
		if rangeSessionCount > 0 {
			rangeAverageSessionSeconds = float64(rangeTotalSeconds) / float64(rangeSessionCount)
		}
	}
	summary.RangeAverageSessionSeconds = rangeAverageSessionSeconds

	// First visit at = earliest entry_time of whole sessions
	var firstVisitAt time.Time
	if len(wholeSessions) > 0 {
		firstVisitAt = wholeSessions[0].EntryTime
		for _, s := range wholeSessions {
			if s.EntryTime.Before(firstVisitAt) {
				firstVisitAt = s.EntryTime
			}
		}
	}
	summary.FirstVisitAt = firstVisitAt

	// Last seen at = latest exit_time of whole sessions
	var lastSeenAt time.Time
	if len(wholeSessions) > 0 {
		lastSeenAt = wholeSessions[0].ExitTime
		for _, s := range wholeSessions {
			if s.ExitTime.After(lastSeenAt) {
				lastSeenAt = s.ExitTime
			}
		}
	}
	summary.LastSeenAt = lastSeenAt

	// Current session = open session if there is one
	var currentSession *gin.H
	if openStart != nil && !openStart.IsZero() {
		currentSession = &gin.H{
			"started_at": *openStart,
		}
	}
	summary.CurrentSession = currentSession

	return summary
}

// attendanceSummary is the complete summary returned by computeAttendanceSummary
type attendanceSummary struct {
	AllTimeSeconds             int64
	TodaySeconds               int64
	ThisWeekSeconds            int64
	ThisMonthSeconds           int64
	RangeTotalSeconds          int64
	DaySecondsPerDay           map[string]int64 // "2006-01-02" -> seconds
	DayPieces                  []time.Time      // day boundary times
	LongestSessionSeconds      int64
	AverageSessionSeconds      float64
	RangeAverageSessionSeconds float64
	FirstVisitAt               time.Time
	LastSeenAt                 time.Time
	CurrentSession             *gin.H
	ExcludedInvalidCount       int64
}

// memberAttendanceSummary returns the attendance summary for a member
func (s *Server) memberAttendanceSummary(c *gin.Context) {
	s.autoCloseBeforeQueries(c.Request.Context())
	id, ok := pathID(c, "id")
	if !ok {
		return
	}

	// Get the member to check admin status
	var member models.Member
	if err := s.DB.WithContext(c.Request.Context()).First(&member, id).Error; err != nil {
		fail(c, http.StatusNotFound, "Member not found")
		return
	}

	// Get the user from context to check admin status
	userVal, exists := c.Get("current_user")
	if !exists {
		fail(c, http.StatusUnauthorized, "Authentication required")
		return
	}
	user, ok := userVal.(*models.User)
	if !ok {
		fail(c, http.StatusUnauthorized, "Authentication required")
		return
	}
	if user.Role != "admin" {
		fail(c, http.StatusForbidden, "Admin access required")
		return
	}

	// Get range parameter
	rangeParam := c.Query("range")
	from, to := parseRange(rangeParam, time.Now())

	// Get the member's closed attendance sessions from attendance_logs table
	var rows []attendanceSessionRow
	s.DB.WithContext(c.Request.Context()).
		Raw("SELECT entry_time, exit_time, source FROM attendance_logs WHERE member_id = ? AND exit_time IS NOT NULL AND exit_time > entry_time AND auto_closed = false", member.ID).
		Scan(&rows)

	// Compute attendance summary, clipping sessions at the member's latest
	// reset marker if one exists.
	ctx := c.Request.Context()
	var reset models.LabHourReset
	resetErr := s.DB.WithContext(ctx).Model(&models.LabHourReset{}).
		Where("member_id = ?", member.ID).
		Order("reset_at DESC").
		Limit(1).
		Scan(&reset).Error
	loc := appLocation()
	var resetAt *time.Time
	if resetErr == nil && !reset.ResetAt.IsZero() {
		local := reset.ResetAt.In(loc)
		wall := time.Date(local.Year(), local.Month(), local.Day(), local.Hour(), local.Minute(), local.Second(), local.Nanosecond(), time.UTC)
		resetAt = &wall
	}

	now := time.Now()
	summary := computeAttendanceSummary(rows, nil, now, loc, from, to, resetAt)

	c.JSON(http.StatusOK, gin.H{
		"success":  true,
		"summary":  summary,
		"reset_at": resetAt,
	})
}
