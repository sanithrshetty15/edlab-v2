package api

import "github.com/gin-gonic/gin"

func (s *Server) registerDoorTerminalRoutes(api *gin.RouterGroup) {
	device := api.Group("/door-terminal")
	device.Use(s.RequireDevice())
	device.POST("/heartbeat", s.doorTerminalHeartbeat)
	device.GET("/authorized-slots", s.doorTerminalAuthorizedSlots)
	device.POST("/access", s.doorTerminalAccess)
	device.POST("/import", s.doorTerminalImport)
	device.GET("/enrollment-session", s.claimDoorEnrollmentSession)
	device.GET("/enrollment-sessions/:uid", s.showDoorEnrollmentSessionForDevice)
	device.POST("/enrollment-sessions/:uid/claim", s.claimDoorEnrollmentCommand)
	device.POST("/enrollment-sessions/:uid/progress", s.updateDoorEnrollmentProgress)
	device.POST("/enrollment-sessions/:uid/complete", s.completeDoorEnrollmentSession)
	device.POST("/enrollment-sessions/:uid/fail", s.failDoorEnrollmentSession)
	device.POST("/enrollment-sessions/:uid/cleanup", s.acknowledgeDoorEnrollmentCleanup)

	admin := api.Group("/door-access")
	admin.Use(s.RequireAuth(), s.RequirePasswordChangeCompleted(), s.RequireAdmin())
	admin.GET("/members", s.listDoorAccessMembers)
	admin.POST("/members", s.createDoorAccessMember)
	admin.POST("/members/copy-to-attendance", s.copyDoorMembersToAttendance)
	admin.PATCH("/members/:id", s.updateDoorAccessMember)
	admin.DELETE("/members/:id", s.deleteDoorAccessMember)
	admin.GET("/members/:id/enrollment", s.doorEnrollmentStatus)
	admin.POST("/members/:id/enrollment", s.startDoorEnrollment)
	admin.POST("/members/:id/enrollment/cancel", s.cancelDoorEnrollment)
	admin.GET("/logs", s.doorAccessLogs)
}
