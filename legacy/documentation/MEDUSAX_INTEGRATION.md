# MedusaX Platform Integration Guide

## Overview

This document describes the integration of MedusaX Platform features into the CisoAI security assessment system. The integration provides:

1. **AI Shell** - Natural language interface for security assessments
2. **Workspace Containers** - Isolated Docker environments per organization
3. **Executive Dashboard** - Real-time security posture visibility
4. **Scope Validation** - Automated target authorization
5. **Multi-tenancy** - Organization-level isolation

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Frontend (Next.js)                       │
│  ┌─────────────────────┐  ┌────────────────────────────────────┐ │
│  │ /shell/:id          │  │ /executive                         │ │
│  │ (AI Shell)          │  │ (Executive Dashboard)              │ │
│  └──────────┬──────────┘  └──────────────┬─────────────────────┘ │
└─────────────┼─────────────────────────────┼──────────────────────┘
              │ WebSocket                   │ WebSocket
              ▼                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                     API Server (Hono + Node.js)                  │
│                                                                  │
│  WebSocket Endpoints:                                           │
│  • /ws/shell/:assessmentId    - AI shell connections           │
│  • /ws/dashboard/:orgId       - Dashboard live updates         │
│                                                                  │
│  HTTP Endpoints:                                                │
│  • /api/assets               - Asset management                │
│  • /api/workspace/:orgId/*   - Workspace operations            │
│  • /api/dashboard/*          - Dashboard metrics               │
│                                                                  │
│  Core Modules:                                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │ ShellHandler │  │ Workspace    │  │ ScopeValidator       │  │
│  │              │  │ Orchestrator │  │                      │  │
│  └──────────────┘  └──────────────┘  └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
              │                     │
              │ Docker SDK          │ Redis PubSub
              ▼                     ▼
┌────────────────────────────┐  ┌──────────────────────────────┐
│  Workspace Containers       │  │  PostgreSQL + Redis          │
│  (per organization)         │  │                              │
│                             │  │  Tables:                     │
│  • Security tools           │  │  • Organizations             │
│  • Assessment data          │  │  • Users                     │
│  • Persistent volumes       │  │  • Assessments               │
│                             │  │  • Assets                    │
│                             │  │  • Findings                  │
│                             │  │  • Workspaces                │
│                             │  │  • ScanLogs                  │
│                             │  │  • Events                    │
└────────────────────────────┘  └──────────────────────────────┘
```

---

## Database Schema Extensions

### New Tables

#### 1. **Asset** - Target Inventory
```sql
CREATE TABLE Asset (
  id              UUID PRIMARY KEY,
  name            VARCHAR(255),
  target          VARCHAR(255),     -- Domain, IP, or CIDR
  type            VARCHAR(50),      -- 'domain', 'ip', 'cidr', 'wildcard'
  environment     VARCHAR(50),      -- 'production', 'staging', 'development'
  isExcluded      BOOLEAN,
  organizationId  UUID REFERENCES Organization(id),
  createdAt       TIMESTAMP,
  updatedAt       TIMESTAMP
);
```

#### 2. **AssessmentAsset** - Scope Junction Table
```sql
CREATE TABLE AssessmentAsset (
  assessmentId  UUID REFERENCES Assessment(id),
  assetId       UUID REFERENCES Asset(id),
  PRIMARY KEY (assessmentId, assetId)
);
```

#### 3. **Workspace** - Container Management
```sql
CREATE TABLE Workspace (
  id              UUID PRIMARY KEY,
  containerId     VARCHAR(255),     -- Docker container ID
  containerName   VARCHAR(255) UNIQUE,
  status          VARCHAR(50),      -- 'running', 'stopped', 'hibernated'
  volumeName      VARCHAR(255) UNIQUE,
  organizationId  UUID REFERENCES Organization(id) UNIQUE,
  lastActiveAt    TIMESTAMP,
  createdAt       TIMESTAMP,
  updatedAt       TIMESTAMP
);
```

#### 4. **ScanLog** - Tool Execution History
```sql
CREATE TABLE ScanLog (
  id            UUID PRIMARY KEY,
  assessmentId  UUID REFERENCES Assessment(id),
  userId        UUID REFERENCES User(id),
  tool          VARCHAR(100),     -- 'nmap', 'nuclei', etc.
  command       TEXT,
  target        VARCHAR(255),
  status        VARCHAR(50),      -- 'running', 'completed', 'failed'
  outputPath    VARCHAR(500),
  startedAt     TIMESTAMP,
  completedAt   TIMESTAMP
);
```

#### 5. **Event** - Activity Stream
```sql
CREATE TABLE Event (
  id              UUID PRIMARY KEY,
  organizationId  UUID REFERENCES Organization(id),
  assessmentId    UUID,
  type            VARCHAR(100),
  data            JSONB,
  createdAt       TIMESTAMP
);
```

### Modified Tables

**Organization** - Added:
- `slug` (unique identifier)
- `settings` (JSONB for org-wide config)

**Assessment** - Added:
- `phase` (current assessment phase)
- `rulesOfEngagement` (array of ROE)
- `completedAt` (completion timestamp)

**Finding** - Added:
- `findingRef` (e.g., "ACME-2025-001")
- `asset` (target where found)
- `category` (vulnerability type)
- `cvss` (CVSS score)
- `cwe` (CWE identifier)
- `resolvedAt` (resolution timestamp)

**User** - Added:
- `passwordHash` (for authentication)
- Updated `role` to support: ADMIN, MANAGER, EXECUTIVE, ANALYST

---

## Core Modules

### 1. **ShellHandler** (`shell.ts`)

Natural language AI interface for security assessments.

**Key Features:**
- Streams responses from Claude API
- Parses `<execute>` blocks to run commands
- Parses `<finding>` blocks to save vulnerabilities
- Validates targets against scope
- Maintains conversation history

**Usage:**
```typescript
const context = await ShellHandler.loadContext(assessmentId, userId);
const handler = new ShellHandler(context);

for await (const message of handler.processInput("Scan example.com for ports")) {
  console.log(message);
}
```

### 2. **WorkspaceOrchestrator** (`workspace.ts`)

Manages Docker containers for each organization.

**Key Features:**
- Auto-provision containers on demand
- Execute commands in isolated environments
- Persistent volumes for assessment data
- Resource limits (2GB RAM, 1 CPU per workspace)

**Usage:**
```typescript
// Ensure workspace is running
await WorkspaceOrchestrator.ensureWorkspace("org-123");

// Execute command
const result = await WorkspaceOrchestrator.execCommandSync(
  "org-123",
  "nmap -sV example.com"
);

// Stream command output
for await (const chunk of WorkspaceOrchestrator.execCommand("org-123", "nuclei -u https://example.com")) {
  console.log(chunk);
}
```

### 3. **ScopeValidator** (`scope.ts`)

Validates targets against authorized scopes.

**Key Features:**
- Exact domain matching
- Wildcard support (*.example.com)
- CIDR range validation (10.0.0.0/24)
- Exclusion lists
- DNS resolution for hostnames

**Usage:**
```typescript
const validator = new ScopeValidator(
  ["example.com", "*.test.com", "192.168.1.0/24"],  // Authorized
  ["admin.example.com"]                              // Excluded
);

const result = await validator.check("api.test.com");
// { inScope: true }

const result2 = await validator.check("admin.example.com");
// { inScope: false, reason: "Target is explicitly excluded" }
```

### 4. **MedusaXWebSocketServer** (`websocket-server.ts`)

WebSocket server for AI Shell and Dashboard connections.

**Endpoints:**
- `ws://localhost:3001/ws/shell/:assessmentId` - AI Shell
- `ws://localhost:3001/ws/dashboard/:orgId` - Executive Dashboard

**Features:**
- Multiplexed connections
- Auto-reconnect support
- Redis pub/sub integration
- Real-time event streaming

---

## API Endpoints

### Assets API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/assets` | GET | List all assets for organization |
| `/api/assets` | POST | Create new asset |
| `/api/assets/:id` | PUT | Update asset |
| `/api/assets/:id` | DELETE | Delete asset |

### Workspace API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/workspace/:orgId/status` | GET | Get workspace container status |
| `/api/workspace/:orgId/start` | POST | Start workspace container |
| `/api/workspace/:orgId/stop` | POST | Stop workspace container |
| `/api/workspace/:orgId/exec` | POST | Execute command in workspace |
| `/api/workspace/:orgId/files` | GET | List files in workspace |
| `/api/workspace/:orgId/files/*` | GET | Read file from workspace |

### Dashboard API

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/dashboard/summary` | GET | Overall metrics summary |
| `/api/dashboard/risk-score` | GET | Calculated risk score (0-100) |
| `/api/dashboard/findings-by-severity` | GET | Findings grouped by severity |
| `/api/dashboard/recent-activity` | GET | Recent events (last 20) |

---

## Frontend Components

### 1. **AI Shell** (`/shell/[id]`)

Interactive chat interface for security assessments.

**Features:**
- Real-time streaming responses
- Tool output display (monospace)
- Finding notifications
- Auto-scroll to latest message
- Connection status indicator

**Path:** `/dashboard/shell/:assessmentId`

### 2. **Executive Dashboard** (`/executive`)

High-level security posture overview for CISOs.

**Features:**
- Risk score visualization
- Findings by severity breakdown
- Active assessment tracking
- Real-time activity feed
- Asset coverage metrics

**Path:** `/dashboard/executive`

---

## Workspace Container

### Dockerfile (`Dockerfile.workspace`)

Pre-built security tools:
- **Port Scanning:** nmap
- **Vulnerability Scanning:** nuclei, nikto
- **Web Fuzzing:** ffuf, gobuster
- **HTTP Testing:** httpx, curl
- **SQL Injection:** sqlmap
- **DNS:** subfinder
- **Brute Force:** hydra
- **Python Libraries:** requests, httpx, beautifulsoup4, pyyaml

### Directory Structure

```
/home/operator/
├── assessments/
│   └── {assessment-id}/
│       ├── scans/          # Tool outputs
│       ├── findings/       # Saved findings
│       ├── evidence/       # Screenshots, requests
│       └── scope.yaml      # Assessment scope
├── tools/
│   └── custom-scripts/
└── .cisoai/
    └── config.yaml
```

### Building the Image

```bash
docker build -f Dockerfile.workspace -t cisoai-workspace:latest .
```

---

## Setup Instructions

### 1. Database Migration

```bash
# Generate Prisma client with new schema
npx prisma generate

# Create migration
npx prisma migrate dev --name medusax_integration

# Apply to production
npx prisma migrate deploy
```

### 2. Build Workspace Image

```bash
cd CisoAI
docker build -f Dockerfile.workspace -t cisoai-workspace:latest .
```

### 3. Install Dependencies

```bash
npm install
# Installs: dockerode, ws
```

### 4. Environment Variables

Add to `.env`:
```bash
# Existing vars...
ANTHROPIC_API_KEY=your-key-here

# MedusaX specific (optional)
WORKSPACE_IMAGE=cisoai-workspace:latest
WORKSPACE_NETWORK=cisoai-network
```

### 5. Start Services

```bash
# Start infrastructure
docker-compose up -d postgres redis

# Run migrations
npx prisma migrate deploy

# Start API server (with WebSocket)
npm run dev

# Start worker (background assessments)
npm run worker

# Start UI
cd cisoai-ui && npm run dev
```

### 6. Access the Platform

- **API Server:** http://localhost:3001
- **Frontend UI:** http://localhost:3000
- **AI Shell:** http://localhost:3000/dashboard/shell/:assessmentId
- **Executive Dashboard:** http://localhost:3000/dashboard/executive

---

## Usage Examples

### Creating an Assessment with Scope

```bash
# 1. Create assets
curl -X POST http://localhost:3001/api/assets \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Production Web Server",
    "target": "example.com",
    "type": "domain",
    "environment": "production",
    "organizationId": "default-org"
  }'

# 2. Create assessment plan
curl -X POST http://localhost:3001/api/assessment/plan \
  -H "Content-Type: application/json" \
  -d '{
    "target": "example.com",
    "type": "web-app-pentest",
    "name": "Q1 2025 Web Assessment"
  }'

# 3. Link assets to assessment (via UI or API)
# 4. Connect to AI Shell via WebSocket
# 5. Start chatting: "Scan example.com for open ports"
```

### Using AI Shell (WebSocket)

```javascript
const ws = new WebSocket("ws://localhost:3001/ws/shell/assessment-id-123");

ws.onopen = () => {
  // Send user input
  ws.send(JSON.stringify({
    type: "input",
    content: "Run a nuclei scan against example.com"
  }));
};

ws.onmessage = (event) => {
  const message = JSON.parse(event.data);
  console.log(message.type, message.content);
  // Types: 'assistant', 'tool', 'finding', 'error'
};
```

### Dashboard Live Updates

```javascript
const ws = new WebSocket("ws://localhost:3001/ws/dashboard/default-org");

ws.onmessage = (event) => {
  const event = JSON.parse(event.data);
  if (event.type === "finding:discovered") {
    // Update findings count
  } else if (event.type === "feed:item") {
    // Add to activity feed
  }
};
```

---

## Security Considerations

1. **Scope Validation** - All commands are validated against authorized targets
2. **Container Isolation** - Each org has isolated workspace with resource limits
3. **Network Segmentation** - Workspaces run in dedicated Docker network
4. **No Root Access** - Commands run as `operator` user (non-privileged)
5. **WebSocket Authentication** - TODO: Add JWT-based auth
6. **Input Sanitization** - Commands are parsed and validated before execution

---

## Testing

### Test Workspace Orchestration

```bash
# Start a workspace
curl -X POST http://localhost:3001/api/workspace/default-org/start

# Execute command
curl -X POST http://localhost:3001/api/workspace/default-org/exec \
  -H "Content-Type: application/json" \
  -d '{"command": "nmap -sV scanme.nmap.org"}'

# Stop workspace
curl -X POST http://localhost:3001/api/workspace/default-org/stop
```

### Test AI Shell (CLI)

```bash
# Use wscat for WebSocket testing
npm install -g wscat

wscat -c "ws://localhost:3001/ws/shell/test-assessment-123"
> {"type":"input","content":"What tools are available?"}
```

---

## Troubleshooting

### Workspace containers not starting

```bash
# Check Docker daemon
docker ps

# Check logs
docker logs workspace-default-org

# Rebuild workspace image
docker build -f Dockerfile.workspace -t cisoai-workspace:latest .
```

### WebSocket connection failures

```bash
# Check server logs for WebSocket errors
npm run dev

# Verify endpoint
curl -i -N \
  -H "Connection: Upgrade" \
  -H "Upgrade: websocket" \
  http://localhost:3001/ws/shell/test
```

### Database schema issues

```bash
# Reset database (CAUTION: Deletes all data)
npx prisma migrate reset

# Or manually sync
npx prisma db push
```

---

## Next Steps

1. **Authentication** - Implement JWT-based WebSocket auth
2. **Rate Limiting** - Add rate limits to AI Shell
3. **File Upload** - Support evidence file uploads from workspace
4. **Report Generation** - Generate executive reports from dashboard
5. **Multi-Region** - Support workspace containers across regions
6. **Auto-Remediation** - AI-suggested fix workflows

---

## Support

For issues or questions:
- GitHub Issues: https://github.com/TYGRsecurity/CisoAI/issues
- Documentation: See `/docs` folder
