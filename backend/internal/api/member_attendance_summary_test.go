package api

import (
	"testing"
	"time"
)

func TestComputeAttendanceSummary(t *testing.T) {
	loc, _ := time.LoadLocation("Asia/Kolkata")

	type testCase struct {
		name                   string
		sessions               []attendanceSessionRow
		openStart              *time.Time
		now                    time.Time
		rangeStart, rangeEnd   time.Time
		expectedAllTime        int64
		expectedToday          int64
		expectedThisWeek       int64
		expectedThisMonth      int64
		expectedRangeTotal     int64
		expectedLongest        int64
		expectedFirstVisit     time.Time
		expectedLastSeen       time.Time
		expectedExcludedInvalid int64
	}

	// Helper to create an attendanceSessionRow with pointer exit time
	makeSession := func(entry time.Time, exitTime time.Time) attendanceSessionRow {
		return attendanceSessionRow{EntryTime: entry, ExitTime: &exitTime}
	}

	// Helper for zero/exit-nil sessions
	makeNilSession := func() attendanceSessionRow {
		return attendanceSessionRow{EntryTime: time.Time{}, ExitTime: nil}
	}

	tests := []testCase{
		{
			name:                   "no sessions",
			sessions:               nil,
			expectedAllTime:        0,
			expectedToday:          0,
			expectedThisWeek:       0,
			expectedThisMonth:      0,
			expectedRangeTotal:     0,
			expectedLongest:        0,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "one closed session",
			sessions:               []attendanceSessionRow{makeSession(time.Date(2026, 11, 29, 10, 0, 0, 0, loc), time.Date(2026, 11, 29, 12, 0, 0, 0, loc))},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        7200,
			expectedToday:          7200,
			expectedThisWeek:       7200,
			expectedThisMonth:      7200,
			expectedRangeTotal:     7200,
			expectedLongest:        7200,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "several sessions",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 29, 9, 0, 0, 0, loc), time.Date(2026, 11, 29, 11, 0, 0, 0, loc)),
				makeSession(time.Date(2026, 11, 29, 13, 0, 0, 0, loc), time.Date(2026, 11, 29, 15, 0, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 16, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 16, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 16, 0, 0, 0, loc),
			expectedAllTime:        7200 + 7200,
			expectedToday:          7200 + 7200,
			expectedThisWeek:       7200 + 7200,
			expectedThisMonth:      7200 + 7200,
			expectedRangeTotal:     7200 + 7200,
			expectedLongest:        7200,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "open session - not added to totals",
			sessions:               []attendanceSessionRow{makeNilSession()},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        0,
			expectedExcludedInvalid: 1,
		},
		{
			name:                   "session crossing midnight 23:30 to 00:30 IST",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 28, 23, 30, 0, 0, loc), time.Date(2026, 11, 29, 0, 30, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        3600,
			expectedToday:          1800,
			expectedThisWeek:       3600,
			expectedThisMonth:      3600,
			expectedRangeTotal:     3600,
			expectedLongest:        3600,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "invalid sessions excluded",
			sessions: []attendanceSessionRow{
				makeNilSession(),                    // zero-length, exit nil
				makeNilSession(),                     // zero-length
				{EntryTime: time.Date(2026, 11, 28, 10, 0, 0, 0, loc), ExitTime: &time.Time{}}, // exit before entry (nil exit treated as invalid)
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        0,
			expectedExcludedInvalid: 3,
		},
		{
			name:                   "range filter",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 28, 10, 0, 0, 0, loc), time.Date(2026, 11, 28, 12, 0, 0, 0, loc)),
				makeSession(time.Date(2026, 11, 27, 10, 0, 0, 0, loc), time.Date(2026, 11, 27, 12, 0, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 28, 0, 0, 0, 0, loc),
			rangeEnd:               time.Date(2026, 11, 28, 23, 59, 59, 0, loc),
			expectedAllTime:        14400, // both 2h sessions counted in all_time
			expectedToday:          0,     // 27-28 Nov is not today (Nov 29)
			expectedThisWeek:       14400, // both sessions in week Mon Nov 23 - Mon Nov 30
			expectedThisMonth:      14400, // both sessions in November
			expectedRangeTotal:     7200,  // only 28 Nov session in range [28 00:00, 28 23:59]
			expectedLongest:        7200,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "midnight crossing mid week",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 28, 23, 30, 0, 0, loc), time.Date(2026, 11, 29, 0, 30, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        3600,
			expectedToday:          1800,
			expectedThisWeek:       3600,
			expectedThisMonth:      3600,
			expectedRangeTotal:     3600,
			expectedLongest:        3600,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "lab timezone vs UTC",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 29, 0, 30, 0, 0, loc), time.Date(2026, 11, 29, 1, 30, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        3600,
			expectedToday:          3600,
			expectedThisWeek:       3600,
			expectedThisMonth:      3600,
			expectedRangeTotal:     3600,
			expectedLongest:        3600,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "week boundary",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 29, 23, 30, 0, 0, loc), time.Date(2026, 11, 30, 0, 30, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 30, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 30, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 30, 12, 0, 0, 0, loc),
			expectedAllTime:        3600,
			expectedToday:          1800,
			expectedThisWeek:       1800, // only the Monday piece (30 min)
			expectedThisMonth:      3600,
			expectedRangeTotal:     3600,
			expectedLongest:        3600, // session duration is 1 hour
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "month boundary",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 30, 23, 30, 0, 0, loc), time.Date(2026, 12, 1, 0, 30, 0, 0, loc)),
			},
			now:                    time.Date(2026, 12, 1, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 12, 1, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 12, 1, 12, 0, 0, 0, loc),
			expectedAllTime:        3600,
			expectedToday:          1800,
			expectedThisMonth:      1800, // December
			expectedThisWeek:       3600, // Mon 30 Nov start
			expectedRangeTotal:     3600,
			expectedLongest:        3600, // session duration is 1 hour
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "range filter multi-day",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 26, 10, 0, 0, 0, loc), time.Date(2026, 11, 26, 12, 0, 0, 0, loc)),
				makeSession(time.Date(2026, 11, 9, 10, 0, 0, 0, loc), time.Date(2026, 11, 9, 12, 0, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 22, 12, 0, 0, 0, loc),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        14400, // both 2h sessions
			expectedToday:          0,     // sessions on 26 Nov and 9 Nov, not today
			expectedThisWeek:       7200,  // only 26 Nov session in week Mon Nov 23-Mon Nov 30
			expectedThisMonth:      14400, // both sessions in November
			expectedRangeTotal:     7200,  // only 26 Nov session in range [22 Nov 12:00, 29 Nov 12:00]
			expectedLongest:        7200,
			expectedExcludedInvalid: 0,
			expectedFirstVisit:     time.Date(2026, 11, 9, 10, 0, 0, 0, loc),
		},
		{
			name:                   "open session",
			sessions:               nil,
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        0,
			expectedToday:          0,
			expectedThisWeek:       0,
			expectedThisMonth:      0,
			expectedRangeTotal:     0,
			expectedExcludedInvalid: 0,
		},
		{
			name:                   "invalid sessions",
			sessions: []attendanceSessionRow{
				{EntryTime: time.Date(2026, 11, 28, 10, 0, 0, 0, loc), ExitTime: &time.Time{}}, // exit before entry
				makeNilSession(), // zero-length
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        0,
			expectedExcludedInvalid: 2,
		},
		{
			name:                   "three day session",
			sessions: []attendanceSessionRow{
				makeSession(time.Date(2026, 11, 27, 22, 0, 0, 0, loc), time.Date(2026, 11, 29, 2, 0, 0, 0, loc)),
			},
			now:                    time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			rangeStart:             time.Date(2026, 11, 29, 12, 0, 0, 0, loc).AddDate(0, 0, -30),
			rangeEnd:               time.Date(2026, 11, 29, 12, 0, 0, 0, loc),
			expectedAllTime:        100800, // 28 hours
			expectedToday:          7200,   // 2h on 29 Nov
			expectedThisWeek:       100800, // spans Mon 23-Nov to Mon 30-Nov
			expectedThisMonth:      100800, // November
			expectedRangeTotal:     100800,
			expectedLongest:        100800,
			expectedExcludedInvalid: 0,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// Capture loop variables for closure
			tt := tt
			summary := computeAttendanceSummary(
				tt.sessions,
				nil,
				tt.now,
				loc,
				tt.rangeStart,
				tt.rangeEnd,
				nil,
			)

			if summary.AllTimeSeconds != tt.expectedAllTime {
				t.Errorf("computeAttendanceSummary(%s).AllTimeSeconds = %v, want %v", tt.name, summary.AllTimeSeconds, tt.expectedAllTime)
			}
			if summary.TodaySeconds != tt.expectedToday {
				t.Errorf("computeAttendanceSummary(%s).TodaySeconds = %v, want %v", tt.name, summary.TodaySeconds, tt.expectedToday)
			}
			if summary.ThisWeekSeconds != tt.expectedThisWeek {
				t.Errorf("computeAttendanceSummary(%s).ThisWeekSeconds = %v, want %v", tt.name, summary.ThisWeekSeconds, tt.expectedThisWeek)
			}
			if summary.ThisMonthSeconds != tt.expectedThisMonth {
				t.Errorf("computeAttendanceSummary(%s).ThisMonthSeconds = %v, want %v", tt.name, summary.ThisMonthSeconds, tt.expectedThisMonth)
			}
			if summary.RangeTotalSeconds != tt.expectedRangeTotal {
				t.Errorf("computeAttendanceSummary(%s).RangeTotalSeconds = %v, want %v", tt.name, summary.RangeTotalSeconds, tt.expectedRangeTotal)
			}
			if summary.LongestSessionSeconds != tt.expectedLongest {
				t.Errorf("computeAttendanceSummary(%s).LongestSessionSeconds = %v, want %v", tt.name, summary.LongestSessionSeconds, tt.expectedLongest)
			}
			if summary.ExcludedInvalidCount != tt.expectedExcludedInvalid {
				t.Errorf("computeAttendanceSummary(%s).ExcludedInvalidCount = %v, want %v", tt.name, summary.ExcludedInvalidCount, tt.expectedExcludedInvalid)
			}
			if !tt.expectedFirstVisit.IsZero() && summary.FirstVisitAt != tt.expectedFirstVisit {
				t.Errorf("computeAttendanceSummary(%s).FirstVisitAt = %v, want %v", tt.name, summary.FirstVisitAt, tt.expectedFirstVisit)
			}
			if !tt.expectedLastSeen.IsZero() && summary.LastSeenAt != tt.expectedLastSeen {
				t.Errorf("computeAttendanceSummary(%s).LastSeenAt = %v, want %v", tt.name, summary.LastSeenAt, tt.expectedLastSeen)
			}
		})
	}
}
