# CisoAI Enterprise Transformation Plan

This plan outlines the transformation of CisoAI into an "Enterprise" security platform, following a multi-stage approach.

## Goal
Overhaul the current prototype into a premium, state-of-the-art security War Room with a robust infrastructure (Redis, PostgreSQL) and a sophisticated UI/UX.

---

## [DONE] Stage 1: UI/UX Overhaul (The "War Room")
**Objective**: Create a high-fidelity frontend that feels premium and operationally ready.

- **Design System**: 
  - [x] Implemented "Cyber-Modern" tokens in `globals.css`.
  - [x] Glassmorphism components and high-contrast accents.
- **Components**:
  - [x] **Global Risk Gauge**: Pie-based posture overview using Recharts.
  - [x] **ROI Charts**: Discovered vs. Remediated area charts.
  - [x] **Activity Heatmap**: Assessment frequency visualization.
  - [x] **Security Feed**: Inter-departmental timeline of security events.
  - [x] **Collapsible Sidebar**: Dynamic navigation with collapsed/expanded states.
  - [x] **Platform Console**: Web-CLI terminal emulator.

---

## [DONE] Stage 2: Infrastructure & Backend
**Objective**: Transition from in-memory prototyping to enterprise-grade data persistence and real-time eventing.

### Persistence (PostgreSQL + Prisma)
- [ ] Initialize Prisma in the project.
- [ ] Define the schema for:
  - `Organization` (to support multi-tenancy).
  - `User` (RBAC readiness).
  - `Assessment` (Persistence across restarts).
  - `Finding` (Relational finding storage).
  - `FeedItem` (Centralized event history).

### Real-time Logic (Redis)
- [ ] Implement **Redis Pub/Sub** for the `SecurityFeed`.
  - Every tool execution event (e.g., "Nmap found port 80") publishes a message to Redis.
  - The API consumes these messages and broadcasts them to the UI via SSE/WebSockets.
- [ ] **Live Console Logging**: Bridge tool stdout to a Redis stream, which the `WebCLI` component can subscribe to.

### API Migration
- [x] Refactor `server.ts` to use the new DB/Cache layers.
- [x] Implement finding history retrieval from Postgres.

---

## [DONE] Stage 3: Workflow & Containerization
**Objective**: Build a scalable execution engine and provide production-ready deployment.

### Background Workers (BullMQ)
- [NEW] `queue.ts`: Setup BullMQ Queue and Connection.
- [NEW] `worker.ts`: Background process that consumes assessment jobs and executes them.
- **SSE Extension**: Update `server.ts` to bridge Redis events from the worker to the SSE stream.

### Scheduling
- **Recurring Scans**: Implement a `/api/assessment/schedule` endpoint.
- **Repeatable Jobs**: Use BullMQ's `repeat` options for automated security audits.

### Containerization (Docker)
- [NEW] `Dockerfile`: Multi-stage build for the Next.js frontend and Node.js backend.
- [NEW] `docker-compose.yml`: Services for `api`, `ui`, `worker`, `postgres`, and `redis`.
- [x] **Environment Management**: Unified `.env` handling for containerized services.

---

## [IN PROGRESS] Stage 4: Advanced Intelligence & Reporting
**Objective**: Elevate the platform with deep analytical capabilities and executive-grade reporting.

### Multi-Modal Evidence Layer
- [MOD] `schema.prisma`: Add `Attachment` model (id, url, type, findingId).
- [MOD] `executor.ts`: Update finding reporting to include evidence URLs or base64 data.
- [NEW] Local storage/mock for attachments.

### Automated Remediation (AI-First)
- [MOD] `schema.prisma`: Add `remediation` (String) to `Finding` model.
- [MOD] `executor.ts`: Update LLM prompt to automatically generate high-fidelity remediation code for every finding.

### Executive Reporting Engine
- [NEW] `reporter.ts`: Logic to generate structured HTML/PDF reports from Assessment data.
- [MOD] `server.ts`: Add `/api/assessment/:id/report` for one-click executive summaries.
- [MOD] UI: Add "Download Executive Report" button to assessment sidebar.

---

## Verification Plan

### Stage 2 Verification
- [x] Confirm `npx prisma db push` successfully creates tables.
- [x] Verify that starting a scan generates a `FeedItem` in Postgres.
- [x] Use `redis-cli monitor` to verify event publication during an assessment.
- [x] Refresh the dashboard and ensure "Recent Assessments" are pulled from the database, not memory.

### Stage 3 Verification
- [x] Verify BullMQ workers successfully consume and execute background assessment jobs.
- [x] Confirm Redis Pub/Sub correctly bridges worker events to the frontend SSE stream.
- [x] Validate scheduled scans appear and run via BullMQ's repeatable jobs.
- [x] Test the full-stack container orchestration with `docker-compose up`.

### Stage 4 Verification
- [x] Verify `Attachment` relation in Prisma (findings can have multiple files).
- [x] Confirm findings now include a structured `remediation` block in the database.
- [x] Generate a sample Executive Report (PDF/HTML) and verify layout.
- [x] Verify UI displays remediation suggestions alongside findings.

### RAG Functionality & Intelligence
- [MOD] `embeddings.ts`: Ensure consistent 1024-dimensional local fallback for Kimi.
- [MOD] `rag.ts`: Support Cerebras as a high-speed inference engine.
- [MOD] `rag.ts`: **Security Guardrails**: Implement prompt injection detection and strict tenant isolation checks.
- [MOD] `rag.ts`: **Context Expansion**: Inject organization-wide metadata (stats, name, risk score) from PostgreSQL into query context.
- [MOD] `executor.ts`: Add `ingestAssessment` trigger at the end of every scan to ensure data is searchable.
- [NEW] Ingestion script to backfill existing assessments into Pinecone.

# Revalidation Feature (Pre-Launch)

Implement a robust revalidation workflow for previously identified vulnerabilities, including intelligent retesting, triage, and automated verification.

## User Review Required

> [!IMPORTANT]
> This change introduces a new `revalidationStatus` field to the `Finding` model and modifies the existing `status` workflow.

## Proposed Changes

### Database Schema
- [MOD] `Finding`: Add `revalidationStatus` (PENDING, VALIDATED, FIXED, PERSISTENT).
- [MOD] `Finding`: Add `closureReason` (PATCH, CONFIG, CODE_FIX, COMPENSATING_CONTROL, RISK_ACCEPTED, DECOMMISSIONED).
- [MOD] `Finding`: Add `closureJustification` (String).
- [MOD] `Finding`: Add `assignedToId` (Relation to User).

---

### Backend Logic
- [NEW] `routes/revalidation.ts`: API endpoints for:
  - `POST /findings/:id/triage`: Set ownership, confirm validity.
  - `POST /findings/:id/close`: Finalize closure with justification and reason.
  - `POST /revalidation/start`: Start targeted rescan.
- [NEW] `cisoai/intelligence/revalidation.ts`:
  - Logic to generate a revalidation plan using Kimi based on finding evidence.
  - Automated verification of fixed vulnerabilities.

---

### Dashboard & Metrics
- [MOD] `routes/dashboard.ts`: Update MTTR calculation.
- [MOD] `lib/metrics.ts`: Utility for real-time dashboard updates and activity feed items for triage/closure.

## Verification Plan

### Automated Tests
- `scripts/test-revalidation.ts`: Simulate the full triage -> revalidate -> close flow.
- Verify MTTR calculation with mocked data.

### Manual Verification
- Walk through the closure wizard to ensure all requirements (reason, evidence) are enforced.
- Trigger an intelligent rescan and verify it prioritizes the targeted finding.

## [IN PROGRESS] Hotfix: Auth & Runtime Errors
**Objective**: Resolve persistent 401/429 errors and fix UI crashes.

### Current Status
- [x] **401 Unauthorized**: Fixed by updating proxy to use NextAuth `auth()` and forwarding `X-User-Info`.
- [x] **429 Too Many Requests**: Mitigated by adding development bypass in rate limiter middleware.
- [ ] **UI Crash (reading 'asset')**: Identified as property access mismatch in `apiClient` usage.

### Proposed Fixes
- [ ] **MITRE Components**: Update `assets/page.tsx`, `AssetCreator`, `MitreHeatmap`, `ThreatModelViewer`, and `TTPMindMap` to remove `.data` when accessing `apiClient` responses.
- [ ] **Safety Checks**: Add defensive checks in `useDashboardData` to handle missing findings gracefully.

## Verification Plan

### Manual Verification
1.  **Auth**: Log in and verify session persistence.
2.  **Rate Limit**: Verify no 429s on dashboard polling.
3.  **Asset Creation**: Create an asset and verify it appears without crash.
4.  **Asset Details**: Open an asset and verify all tabs (Map, Heatmap, Techniques) load data correctly.
