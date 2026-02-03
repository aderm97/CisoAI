/**
 * Schedule Routes
 * 
 * CRUD endpoints for scheduled assessments with BullMQ integration
 */

import { Hono } from "hono";
import { prisma } from "../../core/db.js";
import { getUser, sendError, ApiError, type AuthUser } from "./_shared.js";
import { logger } from "../../lib/logger.js";
import { assessmentQueue } from "../../core/queue.js";

declare module 'hono' {
    interface ContextVariableMap {
        user: AuthUser;
    }
}

const schedule = new Hono();

// =============================================================================
// Helper: Calculate next run date from cron expression
// =============================================================================

function getNextRunDate(cronExpression: string): Date {
    // Simple cron parser for common patterns
    const now = new Date();
    const next = new Date(now);

    // Handle common cron patterns
    if (cronExpression === "0 0 * * *") {
        // Daily at midnight
        next.setDate(next.getDate() + 1);
        next.setHours(0, 0, 0, 0);
    } else if (cronExpression === "0 0 * * 0") {
        // Weekly on Sunday
        const daysUntilSunday = (7 - next.getDay()) % 7 || 7;
        next.setDate(next.getDate() + daysUntilSunday);
        next.setHours(0, 0, 0, 0);
    } else if (cronExpression === "0 0 1 * *") {
        // Monthly on 1st
        next.setMonth(next.getMonth() + 1, 1);
        next.setHours(0, 0, 0, 0);
    } else if (cronExpression.startsWith("*/15")) {
        // Every 15 minutes
        const minutes = Math.ceil(next.getMinutes() / 15) * 15;
        next.setMinutes(minutes, 0, 0);
        if (next <= now) {
            next.setMinutes(next.getMinutes() + 15);
        }
    } else {
        // Default to tomorrow
        next.setDate(next.getDate() + 1);
        next.setHours(0, 0, 0, 0);
    }

    return next;
}

// Convert cron to BullMQ repeat options
function cronToRepeatOptions(cronExpression: string): { pattern: string } | { every: number } {
    if (cronExpression.startsWith("*/15")) {
        return { every: 15 * 60 * 1000 }; // 15 minutes in ms
    }
    return { pattern: cronExpression };
}

// =============================================================================
// GET /api/schedules - List all schedules for organization
// =============================================================================

schedule.get("/", async (c) => {
    const user = getUser(c);

    try {
        const schedules = await prisma.scheduledAssessment.findMany({
            where: { organizationId: user.organizationId },
            orderBy: { nextRunAt: "asc" }
        });

        return c.json(schedules);
    } catch (err) {
        logger.error({ err }, "Failed to fetch schedules");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to fetch schedules");
    }
});

// =============================================================================
// GET /api/schedules/calendar - Get calendar events format
// =============================================================================

schedule.get("/calendar", async (c) => {
    const user = getUser(c);

    try {
        const schedules = await prisma.scheduledAssessment.findMany({
            where: {
                organizationId: user.organizationId,
                isActive: true
            }
        });

        // Generate calendar events for next 3 months
        const events: any[] = [];
        const now = new Date();
        const threeMonthsLater = new Date(now);
        threeMonthsLater.setMonth(threeMonthsLater.getMonth() + 3);

        for (const schedule of schedules) {
            let eventDate = new Date(schedule.nextRunAt);
            let eventCount = 0;

            while (eventDate <= threeMonthsLater && eventCount < 50) {
                events.push({
                    id: `${schedule.id}-${eventDate.toISOString()}`,
                    title: schedule.name,
                    start: eventDate.toISOString(),
                    end: new Date(eventDate.getTime() + 2 * 60 * 60 * 1000).toISOString(), // 2 hour duration
                    backgroundColor: getEventColor(schedule.type),
                    borderColor: getEventColor(schedule.type),
                    extendedProps: {
                        scheduleId: schedule.id,
                        target: schedule.target,
                        type: schedule.type,
                        cronExpression: schedule.cronExpression
                    }
                });

                // Calculate next occurrence
                eventDate = getNextRunDate(schedule.cronExpression);
                eventDate.setTime(Math.max(eventDate.getTime(), new Date(events[events.length - 1].start).getTime() + 1));
                eventCount++;

                // For demonstration, break after first for non-repeating
                if (schedule.cronExpression === "0 0 * * *") {
                    for (let i = 0; i < 30 && eventDate <= threeMonthsLater; i++) {
                        eventDate.setDate(eventDate.getDate() + 1);
                        events.push({
                            id: `${schedule.id}-${eventDate.toISOString()}`,
                            title: schedule.name,
                            start: eventDate.toISOString(),
                            end: new Date(eventDate.getTime() + 2 * 60 * 60 * 1000).toISOString(),
                            backgroundColor: getEventColor(schedule.type),
                            borderColor: getEventColor(schedule.type),
                            extendedProps: {
                                scheduleId: schedule.id,
                                target: schedule.target,
                                type: schedule.type,
                                cronExpression: schedule.cronExpression
                            }
                        });
                    }
                    break;
                } else if (schedule.cronExpression === "0 0 * * 0") {
                    for (let i = 0; i < 12 && eventDate <= threeMonthsLater; i++) {
                        eventDate.setDate(eventDate.getDate() + 7);
                        events.push({
                            id: `${schedule.id}-${eventDate.toISOString()}`,
                            title: schedule.name,
                            start: eventDate.toISOString(),
                            end: new Date(eventDate.getTime() + 2 * 60 * 60 * 1000).toISOString(),
                            backgroundColor: getEventColor(schedule.type),
                            borderColor: getEventColor(schedule.type),
                            extendedProps: {
                                scheduleId: schedule.id,
                                target: schedule.target,
                                type: schedule.type,
                                cronExpression: schedule.cronExpression
                            }
                        });
                    }
                    break;
                } else {
                    break;
                }
            }
        }

        return c.json(events);
    } catch (err) {
        logger.error({ err }, "Failed to generate calendar events");
        return sendError(c, 500, "CALENDAR_ERROR", "Failed to generate calendar events");
    }
});

function getEventColor(type: string): string {
    const colors: Record<string, string> = {
        "web-app-pentest": "#00f2ff",
        "api-pentest": "#7c3aed",
        "external-vapt": "#ff3e3e",
        "internal-vapt": "#ff9d00",
        "cloud-audit": "#00ff9d",
        "code-review": "#3b82f6"
    };
    return colors[type] || "#00f2ff";
}

// =============================================================================
// POST /api/schedules - Create new schedule
// =============================================================================

schedule.post("/", async (c) => {
    const user = getUser(c);
    const body = await c.req.json();

    const { name, target, type, scope, cronExpression } = body;

    if (!name || !target || !cronExpression) {
        throw new ApiError(400, "INVALID_INPUT", "Name, target, and cronExpression are required");
    }

    try {
        const nextRunAt = getNextRunDate(cronExpression);

        const newSchedule = await prisma.scheduledAssessment.create({
            data: {
                name,
                target,
                type: type || "web-app-pentest",
                scope: scope || [],
                cronExpression,
                nextRunAt,
                organizationId: user.organizationId,
                createdById: user.id
            }
        });

        // Create BullMQ repeatable job
        try {
            const repeatOptions = cronToRepeatOptions(cronExpression);
            const job = await assessmentQueue.add(
                "scheduled-assessment",
                {
                    scheduleId: newSchedule.id,
                    name,
                    target,
                    type: type || "web-app-pentest",
                    scope: scope || [],
                    organizationId: user.organizationId,
                    createdById: user.id
                } as any,
                {
                    repeat: repeatOptions,
                    jobId: `schedule-${newSchedule.id}`
                }
            );

            // Update schedule with BullMQ job ID
            await prisma.scheduledAssessment.update({
                where: { id: newSchedule.id },
                data: { bullmqJobId: job.id || `schedule-${newSchedule.id}` }
            });

            logger.info({ scheduleId: newSchedule.id, jobId: job.id }, "Created scheduled assessment with BullMQ job");
        } catch (bullmqErr) {
            logger.warn({ err: bullmqErr, scheduleId: newSchedule.id }, "Failed to create BullMQ job, schedule saved without automation");
        }

        return c.json(newSchedule, 201);
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err }, "Failed to create schedule");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to create schedule");
    }
});

// =============================================================================
// PUT /api/schedules/:id - Update schedule
// =============================================================================

schedule.put("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);
    const body = await c.req.json();

    try {
        // Verify ownership
        const existing = await prisma.scheduledAssessment.findFirst({
            where: { id, organizationId: user.organizationId }
        });

        if (!existing) {
            throw new ApiError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");
        }

        const { name, target, type, scope, cronExpression, isActive } = body;
        const nextRunAt = cronExpression ? getNextRunDate(cronExpression) : undefined;

        const updated = await prisma.scheduledAssessment.update({
            where: { id },
            data: {
                name,
                target,
                type,
                scope,
                cronExpression,
                nextRunAt,
                isActive
            }
        });

        // Update BullMQ job if cron changed
        if (cronExpression && cronExpression !== existing.cronExpression) {
            try {
                // Remove old job
                if (existing.bullmqJobId) {
                    await assessmentQueue.removeRepeatableByKey(existing.bullmqJobId);
                }

                // Create new job
                const repeatOptions = cronToRepeatOptions(cronExpression);
                await assessmentQueue.add(
                    "scheduled-assessment",
                    {
                        scheduleId: id,
                        name: updated.name,
                        target: updated.target,
                        type: updated.type,
                        scope: updated.scope,
                        organizationId: user.organizationId,
                        createdById: updated.createdById
                    } as any,
                    {
                        repeat: repeatOptions,
                        jobId: `schedule-${id}`
                    }
                );
            } catch (bullmqErr) {
                logger.warn({ err: bullmqErr }, "Failed to update BullMQ job");
            }
        }

        return c.json(updated);
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Failed to update schedule");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to update schedule");
    }
});

// =============================================================================
// DELETE /api/schedules/:id - Delete schedule
// =============================================================================

schedule.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    try {
        // Verify ownership
        const existing = await prisma.scheduledAssessment.findFirst({
            where: { id, organizationId: user.organizationId }
        });

        if (!existing) {
            throw new ApiError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");
        }

        // Remove BullMQ job
        if (existing.bullmqJobId) {
            try {
                await assessmentQueue.removeRepeatableByKey(existing.bullmqJobId);
            } catch (bullmqErr) {
                logger.warn({ err: bullmqErr }, "Failed to remove BullMQ job");
            }
        }

        await prisma.scheduledAssessment.delete({ where: { id } });

        return c.json({ success: true, message: "Schedule deleted" });
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Failed to delete schedule");
        return sendError(c, 500, "DATABASE_ERROR", "Failed to delete schedule");
    }
});

// =============================================================================
// POST /api/schedules/:id/run-now - Trigger immediate run
// =============================================================================

schedule.post("/:id/run-now", async (c) => {
    const id = c.req.param("id");
    const user = getUser(c);

    try {
        const existing = await prisma.scheduledAssessment.findFirst({
            where: { id, organizationId: user.organizationId }
        });

        if (!existing) {
            throw new ApiError(404, "SCHEDULE_NOT_FOUND", "Schedule not found");
        }

        // Trigger immediate job
        const job = await assessmentQueue.add(
            "scheduled-assessment-immediate",
            {
                scheduleId: id,
                name: existing.name,
                target: existing.target,
                type: existing.type,
                scope: existing.scope,
                organizationId: user.organizationId,
                createdById: user.id,
                immediate: true
            } as any,
            { priority: 1 }
        );

        // Update last run
        await prisma.scheduledAssessment.update({
            where: { id },
            data: { lastRunAt: new Date() }
        });

        logger.info({ scheduleId: id, jobId: job.id }, "Triggered immediate scheduled assessment run");

        return c.json({
            success: true,
            message: "Assessment triggered",
            jobId: job.id
        });
    } catch (err) {
        if (err instanceof ApiError) throw err;
        logger.error({ err, id }, "Failed to trigger immediate run");
        return sendError(c, 500, "JOB_ERROR", "Failed to trigger assessment");
    }
});

export default schedule;





