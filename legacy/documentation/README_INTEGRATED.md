# CisoAI + MedusaX Platform

> **AI-Powered Security Assessment Platform** with Natural Language Interface, Workspace Containers, and Executive Dashboard

An enterprise-grade security assessment platform combining:
- **CisoAI**: Autonomous AI agent for vulnerability assessment and penetration testing
- **MedusaX**: Natural language security shell with isolated workspace environments

---

## Features

### Core Capabilities

#### 1. **AI Security Shell**
Natural language interface for security assessments powered by Claude 4.5 Sonnet.

- Chat with AI to conduct security assessments
- Execute security tools via natural language
- Real-time streaming responses
- Automatic finding discovery and documentation
- Scope validation and authorization

**Example:**
```
You: "Scan example.com for open ports and common vulnerabilities"

CisoAI: I'll start by running an nmap scan to identify open ports...

$ nmap -sV -p- example.com
[Tool output streams here...]

Based on the scan, I found the following:
- Port 80 (HTTP) - nginx 1.18.0
- Port 443 (HTTPS) - nginx 1.18.0
- Port 22 (SSH) - OpenSSH 8.2p1

Let me now check for common web vulnerabilities using nuclei...
```

#### 2. **Workspace Containers**
Isolated Docker environments per organization with pre-installed security tools.

- Persistent volumes for assessment data
- Resource limits (2GB RAM, 1 CPU)
- Pre-installed tools: nmap, nuclei, nikto, sqlmap, ffuf, gobuster, httpx, subfinder
- Automatic provisioning on-demand
- Multi-tenant isolation

#### 3. **Executive Dashboard**
Real-time security posture visibility for CISOs and executives.

- Risk score calculation (0-100)
- Findings breakdown by severity
- Active assessment tracking
- Real-time activity feed
- Asset coverage metrics
- WebSocket-powered live updates

#### 4. **Autonomous VAPT Agent**
Background execution of security assessments with zero false positives.

- Multi-phase execution (reconnaissance, discovery, exploitation, reporting)
- Skill-based architecture (VAPT, API Security, Web App Testing)
- Interactive approval workflow for invasive tests
- Findings validation before reporting
- Executive report generation

#### 5. **Scope Management**
Comprehensive target authorization system.

- Asset inventory management
- Wildcard domain support (*.example.com)
- CIDR range validation (10.0.0.0/24)
- Exclusion lists
- Per-assessment scope configuration

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                     Frontend (Next.js 14)                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
│  │ AI Shell     │  │ Executive    │  │ Assessment           │   │
│  │ /shell/:id   │  │ Dashboard    │  │ Console              │   │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────────────┘   │
└─────────┼──────────────────┼──────────────────┼──────────────────┘
          │ WebSocket        │ WebSocket        │ SSE
          ▼                  ▼                  ▼
┌──────────────────────────────────────────────────────────────────┐
│                   API Server (Hono + Node.js)                     │
│                                                                   │
│  ┌────────────────┐  ┌────────────────┐  ┌──────────────────┐   │
│  │ ShellHandler   │  │ Executor       │  │ WorkspaceOrch    │   │
│  │ (AI + Tools)   │  │ (Assessments)  │  │ (Containers)     │   │
│  └────────────────┘  └────────────────┘  └──────────────────┘   │
│                                                                   │
│  ┌────────────────┐  ┌────────────────┐  ┌──────────────────┐   │
│  │ ScopeValidator │  │ Event Emitter  │  │ Permission       │   │
│  │                │  │ (Redis Pub/Sub)│  │ Manager          │   │
│  └────────────────┘  └────────────────┘  └──────────────────┘   │
└───────────────────────────┬───────────────────────────────────────┘
                            │
          ┌─────────────────┴─────────────────┐
          │                                   │
          ▼                                   ▼
┌──────────────────────┐          ┌──────────────────────────┐
│  Workspace           │          │  PostgreSQL + Redis      │
│  Containers          │          │                          │
│                      │          │  Tables:                 │
│  workspace-acme      │          │  • Organizations         │
│  workspace-globex    │          │  • Users & Auth          │
│  workspace-xyz       │          │  • Assessments           │
│  ...                 │          │  • Assets & Scope        │
│                      │          │  • Findings              │
│  Tools:              │          │  • Workspaces            │
│  • nmap, nuclei      │          │  • ScanLogs              │
│  • nikto, sqlmap     │          │  • Events                │
│  • ffuf, gobuster    │          │  • FeedItems             │
│  • httpx, curl       │          │                          │
└──────────────────────┘          └──────────────────────────┘
```

---

## Quick Start

### Prerequisites

- **Docker** & **Docker Compose**
- **Node.js** 18+ and npm
- **PostgreSQL** 15+ (or use Docker)
- **Redis** 7+ (or use Docker)
- **Anthropic API Key** ([Get one here](https://console.anthropic.com))

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/TYGRsecurity/CisoAI.git
cd CisoAI

# 2. Run setup script
chmod +x scripts/setup-medusax.sh
./scripts/setup-medusax.sh

# 3. Configure environment
cp .env.example .env
# Edit .env and add your ANTHROPIC_API_KEY

# 4. Start the platform
npm run dev:all
```

This will start:
- **API Server** on `http://localhost:3001`
- **Worker** for background assessments
- **Frontend UI** on `http://localhost:3000`

### Manual Setup (Alternative)

```bash
# Install dependencies
npm install

# Build workspace image
docker build -f Dockerfile.workspace -t cisoai-workspace:latest .

# Start infrastructure
docker-compose up -d postgres redis

# Run database migrations
npx prisma generate
npx prisma migrate deploy

# Start services
npm run dev        # API server
npm run worker     # Background worker
npm run dev:ui     # Frontend (in separate terminal)
```

---

## Usage Examples

### 1. Using the AI Shell

```bash
# Access via browser
open http://localhost:3000/dashboard/shell/YOUR_ASSESSMENT_ID

# Or connect via WebSocket (for testing)
npm install -g wscat
wscat -c "ws://localhost:3001/ws/shell/YOUR_ASSESSMENT_ID"

# Send messages
> {"type":"input","content":"Scan scanme.nmap.org for open ports"}
```

### 2. Creating an Assessment

```bash
# Create assessment plan
curl -X POST http://localhost:3001/api/assessment/plan \
  -H "Content-Type: application/json" \
  -d '{
    "target": "example.com",
    "type": "web-app-pentest",
    "name": "Q1 2025 Web Assessment"
  }'

# Response includes planId
# {
#   "planId": "a1b2c3d4-...",
#   "phases": 3,
#   "taskCount": 12,
#   "estimatedDuration": "2-4 hours"
# }

# Execute the assessment (SSE stream)
curl -N http://localhost:3001/api/assessment/execute/a1b2c3d4-...?intensity=balanced
```

### 3. Managing Assets (Scope)

```bash
# Add authorized target
curl -X POST http://localhost:3001/api/assets \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Production Web Server",
    "target": "example.com",
    "type": "domain",
    "environment": "production",
    "organizationId": "default-org"
  }'

# Add wildcard domain
curl -X POST http://localhost:3001/api/assets \
  -H "Content-Type: application/json" \
  -d '{
    "name": "All Subdomains",
    "target": "*.example.com",
    "type": "wildcard",
    "organizationId": "default-org"
  }'

# Add CIDR range
curl -X POST http://localhost:3001/api/assets \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Internal Network",
    "target": "192.168.1.0/24",
    "type": "cidr",
    "organizationId": "default-org"
  }'

# List all assets
curl http://localhost:3001/api/assets?org=default-org
```

### 4. Workspace Management

```bash
# Start workspace for organization
curl -X POST http://localhost:3001/api/workspace/default-org/start

# Execute command in workspace
curl -X POST http://localhost:3001/api/workspace/default-org/exec \
  -H "Content-Type: application/json" \
  -d '{"command": "nmap -sV scanme.nmap.org"}'

# List files in workspace
curl http://localhost:3001/api/workspace/default-org/files?path=assessments

# Read file from workspace
curl http://localhost:3001/api/workspace/default-org/files/assessments/scan_results.txt

# Stop workspace
curl -X POST http://localhost:3001/api/workspace/default-org/stop
```

### 5. Dashboard Metrics

```bash
# Get dashboard summary
curl "http://localhost:3001/api/dashboard/summary?org=default-org"

# Get risk score
curl "http://localhost:3001/api/dashboard/risk-score?org=default-org"

# Get findings by severity
curl "http://localhost:3001/api/dashboard/findings-by-severity?org=default-org"

# Get recent activity
curl "http://localhost:3001/api/dashboard/recent-activity?org=default-org"
```

---

## Available Tools (in Workspace)

### Port Scanning & Enumeration
- **nmap** - Network mapper for port scanning
- **nuclei** - Vulnerability scanner with templates
- **httpx** - HTTP toolkit for probing

### Web Application Testing
- **nikto** - Web server scanner
- **ffuf** - Fast web fuzzer
- **gobuster** - Directory/DNS brute-forcer
- **sqlmap** - SQL injection testing

### DNS & Subdomain Discovery
- **subfinder** - Subdomain discovery tool
- **dig**, **nslookup** - DNS lookup utilities

### General Purpose
- **curl** - Transfer data with URLs
- **wget** - Non-interactive network downloader
- **jq** - JSON processor
- **Python 3** - With requests, httpx, beautifulsoup4

---

## API Reference

### Assessment Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/skills` | List available skills |
| GET | `/api/assessment/types` | Get assessment types |
| POST | `/api/assessment/plan` | Create assessment plan |
| GET | `/api/assessment/execute/:planId` | Execute assessment (SSE) |
| GET | `/api/assessment/:id` | Get assessment details |
| GET | `/api/assessments` | List all assessments |
| POST | `/api/assessment/:id/pause` | Pause assessment |
| POST | `/api/assessment/:id/resume` | Resume assessment |
| POST | `/api/assessment/:id/stop` | Stop assessment |
| GET | `/api/assessment/:id/report` | Get HTML report |

### Asset Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/assets` | List assets |
| POST | `/api/assets` | Create asset |
| PUT | `/api/assets/:id` | Update asset |
| DELETE | `/api/assets/:id` | Delete asset |

### Workspace Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/workspace/:orgId/status` | Workspace status |
| POST | `/api/workspace/:orgId/start` | Start workspace |
| POST | `/api/workspace/:orgId/stop` | Stop workspace |
| POST | `/api/workspace/:orgId/exec` | Execute command |
| GET | `/api/workspace/:orgId/files` | List files |
| GET | `/api/workspace/:orgId/files/*` | Read file |

### Dashboard Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/dashboard/summary` | Dashboard summary |
| GET | `/api/dashboard/risk-score` | Risk score |
| GET | `/api/dashboard/findings-by-severity` | Findings breakdown |
| GET | `/api/dashboard/recent-activity` | Recent events |

### WebSocket Endpoints

| Endpoint | Description |
|----------|-------------|
| `ws://host:port/ws/shell/:assessmentId` | AI Shell connection |
| `ws://host:port/ws/dashboard/:orgId` | Dashboard live updates |

---

## Configuration

### Environment Variables

```bash
# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/cisoai

# Redis
REDIS_URL=redis://localhost:6379
REDIS_HOST=localhost
REDIS_PORT=6379

# API Keys
ANTHROPIC_API_KEY=your-anthropic-api-key-here

# Server
PORT=3001
NODE_ENV=production

# MedusaX (optional)
WORKSPACE_IMAGE=cisoai-workspace:latest
WORKSPACE_NETWORK=cisoai-network
```

### Assessment Types

Available in `/api/assessment/types`:

- `external-vapt` - External Vulnerability Assessment
- `internal-vapt` - Internal Network Assessment
- `web-app-pentest` - Web Application Testing
- `api-pentest` - API Security Testing
- `cloud-audit` - Cloud Configuration Review
- `code-review` - Security Code Analysis

### Scan Intensity Levels

- `stealth` - Minimal footprint, slow scans
- `balanced` - Default, moderate speed
- `aggressive` - Fast scans, more visible
- `extreme` - Maximum speed, very visible

---

## Development

### Project Structure

```
CisoAI/
├── server.ts                    # Main API server
├── worker.ts                    # Background assessment worker
├── shell.ts                     # AI Shell handler
├── workspace.ts                 # Workspace orchestration
├── scope.ts                     # Scope validation
├── websocket-server.ts          # WebSocket server
├── executor.ts                  # Assessment executor
├── planner.ts                   # Assessment planner
├── skills.ts                    # Skill registry
├── tool.ts                      # Tool definitions
├── prisma/
│   └── schema.prisma            # Database schema
├── cisoai-ui/                   # Next.js frontend
│   ├── app/
│   │   ├── (dashboard)/
│   │   │   ├── shell/[id]/     # AI Shell UI
│   │   │   ├── executive/      # Executive Dashboard
│   │   │   └── console/        # Assessment Console
│   └── components/
├── scripts/
│   └── setup-medusax.sh        # Setup script
├── Dockerfile                   # API server image
├── Dockerfile.workspace         # Workspace container image
├── docker-compose.yml           # Infrastructure services
└── MEDUSAX_INTEGRATION.md      # Integration docs
```

### Running Tests

```bash
# Unit tests
npm test

# Integration tests
npm run test:integration

# Skills tests
npm run test:skills

# E2E tests
npm run test:e2e
```

### Building for Production

```bash
# Build TypeScript
npm run build

# Build Docker images
docker-compose build

# Start production stack
docker-compose up -d
```

---

## Security Considerations

### Scope Validation
All targets are validated against authorized assets before execution. Commands targeting out-of-scope assets are blocked.

### Container Isolation
Each organization has its own isolated workspace with:
- Resource limits (2GB RAM, 1 CPU)
- Non-privileged user (`operator`)
- Network isolation
- Persistent volumes

### Authentication
- WebSocket connections: ✅ Cookie-based session verification implemented
- API endpoints: ✅ Robust JWT-based authentication middleware (Hono)
- Dashboard: ✅ Role-Based Access Control (RBAC) enforced across all routes

### Input Validation
- Commands are parsed and sanitized before execution
- SQL injection prevention via Prisma ORM
- XSS prevention in frontend

---

## Troubleshooting

### Workspace Containers Not Starting

```bash
# Check Docker
docker ps

# View logs
docker logs workspace-default-org

# Rebuild image
docker build -f Dockerfile.workspace -t cisoai-workspace:latest .
```

### WebSocket Connection Failures

```bash
# Check server logs
npm run dev

# Test with wscat
wscat -c "ws://localhost:3001/ws/shell/test-123"
```

### Database Migration Issues

```bash
# Reset database (CAUTION)
npx prisma migrate reset

# Force sync schema
npx prisma db push
```

### Port Conflicts

```bash
# Check what's using the port
netstat -ano | findstr :3001  # Windows
lsof -i :3001                 # Linux/Mac

# Kill the process or change PORT in .env
```

---

## Contributing

We welcome contributions! Please see:
- Issues: https://github.com/TYGRsecurity/CisoAI/issues
- Pull Requests: https://github.com/TYGRsecurity/CisoAI/pulls

---

## License

MIT License - see LICENSE file for details

---

## Support

- **Documentation:** See `MEDUSAX_INTEGRATION.md` for detailed integration guide
- **GitHub Issues:** https://github.com/TYGRsecurity/CisoAI/issues
- **Email:** support@tygrsecurity.com

---

**Built with ❤️ by TYGR Security**
