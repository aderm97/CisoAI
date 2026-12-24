/**
 * Mock WebSocket Emitter
 * 
 * Simulates real-time log and finding streams for demo mode.
 * Uses same event schema as MedusaXWebSocketServer.broadcastToDashboard.
 */

import { EventEmitter } from "events";
import type { MockTelemetryData, MockFinding } from "./types.js";
import { logger } from "../lib/logger.js";

export interface MockStreamOptions {
    /** Speed multiplier (1.0 = normal, 2.0 = 2x speed) */
    speedMultiplier?: number;
    /** Callback when stream completes */
    onComplete?: () => void;
    /** Callback when finding is emitted */
    onFinding?: (finding: MockFinding) => void;
}

export class MockWebSocketEmitter extends EventEmitter {
    private intervalId: NodeJS.Timeout | null = null;
    private isStreaming = false;
    private currentIndex = 0;
    private data: MockTelemetryData | null = null;
    private options: MockStreamOptions = {};

    private readonly assessmentId: string;
    private readonly organizationId: string;
    private readonly broadcastFn: (orgId: string, event: any) => void;

    constructor(
        assessmentId: string,
        organizationId: string,
        broadcastFn: (orgId: string, event: any) => void
    ) {
        super();
        this.assessmentId = assessmentId;
        this.organizationId = organizationId;
        this.broadcastFn = broadcastFn;
    }

    /**
     * Start streaming mock telemetry data
     */
    startStream(data: MockTelemetryData, options: MockStreamOptions = {}): void {
        if (this.isStreaming) {
            logger.warn({ assessmentId: this.assessmentId }, "Mock stream already running");
            return;
        }

        this.data = data;
        this.options = options;
        this.currentIndex = 0;
        this.isStreaming = true;

        const speedMultiplier = options.speedMultiplier ?? 1.0;
        const intervalMs = Math.max(50, data.streamDelayMs / speedMultiplier);

        logger.info(
            { assessmentId: this.assessmentId, logCount: data.logs.length, findingCount: data.findings.length },
            "Starting mock telemetry stream"
        );

        // Emit initial status
        this.broadcastEvent({
            type: "assessment:status",
            assessmentId: this.assessmentId,
            status: "RUNNING",
            phase: "reconnaissance",
            isDemoMode: true,
        });

        // Start log streaming
        this.intervalId = setInterval(() => this.emitNextLog(), intervalMs);
    }

    /**
     * Stop the stream prematurely
     */
    stopStream(): void {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
        this.isStreaming = false;
        this.emit("stopped");
        logger.info({ assessmentId: this.assessmentId }, "Mock stream stopped");
    }

    /**
     * Pause the stream
     */
    pause(): void {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
        this.emit("paused");
    }

    /**
     * Resume the stream
     */
    resume(): void {
        if (!this.isStreaming || !this.data) return;

        const speedMultiplier = this.options.speedMultiplier ?? 1.0;
        const intervalMs = Math.max(50, this.data.streamDelayMs / speedMultiplier);
        this.intervalId = setInterval(() => this.emitNextLog(), intervalMs);
        this.emit("resumed");
    }

    /**
     * Get stream progress
     */
    getProgress(): { current: number; total: number; percent: number } {
        const total = this.data?.logs.length ?? 0;
        return {
            current: this.currentIndex,
            total,
            percent: total > 0 ? Math.round((this.currentIndex / total) * 100) : 0,
        };
    }

    private emitNextLog(): void {
        if (!this.data || this.currentIndex >= this.data.logs.length) {
            this.completeStream();
            return;
        }

        const log = this.data.logs[this.currentIndex];
        this.currentIndex++;

        // Broadcast log event
        this.broadcastEvent({
            type: "assessment:log",
            assessmentId: this.assessmentId,
            log: {
                timestamp: new Date().toISOString(),
                level: log.level,
                phase: log.phase,
                tool: log.tool,
                message: log.message,
                metadata: log.metadata,
            },
        });

        // Emit phase change if detected
        if (this.currentIndex > 0 && this.data.logs[this.currentIndex - 1]?.phase !== log.phase) {
            this.broadcastEvent({
                type: "assessment:phase",
                assessmentId: this.assessmentId,
                phase: log.phase,
            });
        }

        // Check if we should emit a finding
        const findingTriggerPoints = [5, 8, 12, 15]; // Emit findings at these log indices
        if (findingTriggerPoints.includes(this.currentIndex)) {
            const findingIndex = findingTriggerPoints.indexOf(this.currentIndex);
            if (findingIndex < this.data.findings.length) {
                this.emitFinding(this.data.findings[findingIndex]);
            }
        }

        this.emit("log", log);
    }

    private emitFinding(finding: MockFinding): void {
        this.broadcastEvent({
            type: "assessment:finding",
            assessmentId: this.assessmentId,
            finding: {
                id: finding.id,
                title: finding.title,
                severity: finding.severity,
                category: finding.category,
                asset: finding.asset,
                description: finding.description,
                evidence: finding.evidence,
                remediation: finding.remediation,
                cvss: finding.cvss,
                cwe: finding.cwe,
                createdAt: new Date().toISOString(),
            },
        });

        this.options.onFinding?.(finding);
        this.emit("finding", finding);
    }

    private completeStream(): void {
        this.stopStream();

        // Emit all remaining findings if any
        if (this.data) {
            const emittedCount = Math.min(4, this.data.findings.length);
            for (let i = emittedCount; i < this.data.findings.length; i++) {
                this.emitFinding(this.data.findings[i]);
            }
        }

        // Broadcast completion
        this.broadcastEvent({
            type: "assessment:status",
            assessmentId: this.assessmentId,
            status: "COMPLETED",
            phase: "complete",
            isDemoMode: true,
        });

        this.options.onComplete?.();
        this.emit("complete");
        logger.info({ assessmentId: this.assessmentId }, "Mock telemetry stream complete");
    }

    private broadcastEvent(event: any): void {
        try {
            this.broadcastFn(this.organizationId, event);
        } catch (error) {
            // If WebSocket not available, just log locally
            logger.debug({ event }, "Mock event (no WebSocket)");
        }
    }
}

export default MockWebSocketEmitter;
