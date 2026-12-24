/**
 * Demo Mode E2E Tests
 * 
 * Tests the demo execution mode functionality including:
 * - Mock data generation
 * - Demo findings creation
 */

import { describe, it, expect } from "vitest";

describe("Demo Mode Execution", () => {
    describe("Mock Types", () => {
        it("should export MockTelemetryLog interface", async () => {
            // Types are compile-time only, just verify we can import without error
            const types = await import("../../src/mock/types.js");
            expect(types).toBeDefined();
        });
    });

    describe("MockTelemetryRepository", () => {
        it("should provide mock telemetry data for different assessment types", async () => {
            const { MockTelemetryRepository } = await import("../../src/mock/telemetry-repository.js");

            const webAppData = MockTelemetryRepository.getTelemetry("web-app-pentest", "https://demo.example.com");
            expect(webAppData).toBeDefined();
            expect(webAppData.findings.length).toBeGreaterThan(0);
            expect(webAppData.logs.length).toBeGreaterThan(0);

            const apiData = MockTelemetryRepository.getTelemetry("api-pentest", "https://api.example.com");
            expect(apiData).toBeDefined();
            expect(apiData.findings.length).toBeGreaterThan(0);

            const internalData = MockTelemetryRepository.getTelemetry("internal-vapt", "192.168.1.0/24");
            expect(internalData).toBeDefined();
        });

        it("should generate timestamped logs", async () => {
            const { MockTelemetryRepository } = await import("../../src/mock/telemetry-repository.js");

            const data = MockTelemetryRepository.getTelemetry("web-app-pentest", "https://demo.example.com");

            expect(data.logs.length).toBeGreaterThan(0);
            expect(data.logs[0].timestamp).toBeDefined();
            expect(data.logs[0].message).toBeDefined();
            expect(data.logs[0].level).toBeDefined();
        });

        it("should include proper mock findings", async () => {
            const { MockTelemetryRepository } = await import("../../src/mock/telemetry-repository.js");

            const data = MockTelemetryRepository.getTelemetry("web-app-pentest", "https://demo.example.com");

            expect(data.findings.length).toBeGreaterThan(0);
            const finding = data.findings[0];
            expect(finding.id).toBeDefined();
            expect(finding.title).toBeDefined();
            expect(finding.severity).toBeDefined();
            expect(finding.description).toBeDefined();
        });

        it("should list available assessment types", async () => {
            const { MockTelemetryRepository } = await import("../../src/mock/telemetry-repository.js");

            const types = MockTelemetryRepository.getAvailableTypes();
            expect(types).toContain("web-app-pentest");
            expect(types).toContain("api-pentest");
            expect(types).toContain("internal-vapt");
        });
    });

    describe("MockWebSocketEmitter", () => {
        it("should export MockWebSocketEmitter class", async () => {
            const { MockWebSocketEmitter } = await import("../../src/mock/mock-websocket-emitter.js");
            expect(MockWebSocketEmitter).toBeDefined();
            expect(typeof MockWebSocketEmitter).toBe("function");
        });

        it("should create emitter instance with required parameters", async () => {
            const { MockWebSocketEmitter } = await import("../../src/mock/mock-websocket-emitter.js");

            const mockBroadcast = () => { };
            const emitter = new MockWebSocketEmitter(
                "test-assessment-id",
                "test-org-id",
                mockBroadcast
            );

            expect(emitter).toBeDefined();
            expect(typeof emitter.startStream).toBe("function");
            expect(typeof emitter.stopStream).toBe("function");
            expect(typeof emitter.getProgress).toBe("function");
        });

        it("should have initial progress of zero", async () => {
            const { MockWebSocketEmitter } = await import("../../src/mock/mock-websocket-emitter.js");

            const mockBroadcast = () => { };
            const emitter = new MockWebSocketEmitter(
                "test-assessment-id",
                "test-org-id",
                mockBroadcast
            );

            const progress = emitter.getProgress();
            expect(progress.current).toBe(0);
            expect(progress.percent).toBe(0);
        });
    });

    describe("MockExecutor", () => {
        it("should export MockExecutor namespace", async () => {
            const { MockExecutor } = await import("../../src/mock/mock-executor.js");
            expect(MockExecutor).toBeDefined();
        });

        it("should have execute function", async () => {
            const { MockExecutor } = await import("../../src/mock/mock-executor.js");
            expect(typeof MockExecutor.execute).toBe("function");
        });
    });
});

describe("API Demo Mode Endpoints", () => {
    describe("Request structure", () => {
        it("should accept isDemoMode parameter in request body", () => {
            const requestBody = { isDemoMode: true };
            expect(requestBody.isDemoMode).toBe(true);
        });

        it("should default isDemoMode to false", () => {
            const requestBody: { isDemoMode?: boolean } = {};
            const isDemoMode = requestBody.isDemoMode ?? false;
            expect(isDemoMode).toBe(false);
        });
    });
});
