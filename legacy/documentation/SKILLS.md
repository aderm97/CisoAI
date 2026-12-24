# CISOai Skill & Assessment System

## Overview

CISOai implements an agent-in-the-loop security assessment system with:

- **Up to 8 skills per task** (Claude API limit)
- **Prompt caching** for 90% cost reduction / 85% latency reduction
- **Assessment-specific skill loading** based on task type
- **Human approval** for high-risk actions

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                     Assessment Request                          │
│  type: "web-app-pentest"  target: "app.example.com"            │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Skill Selection (max 8)                      │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐            │
│  │ Web App      │ │ API Security │ │ Code Review  │ ...        │
│  │ score: 25    │ │ score: 20    │ │ score: 15    │            │
│  └──────────────┘ └──────────────┘ └──────────────┘            │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                System Prompt with Cache Control                 │
│  ┌─────────────────┐  ┌─────────────────┐  ┌────────────────┐  │
│  │ Base Prompt     │  │ Skills 1-3      │  │ Skills 4-8     │  │
│  │ cache_control   │  │ cache_control   │  │ cache_control  │  │
│  └─────────────────┘  └─────────────────┘  └────────────────┘  │
│         ▲                    ▲                    ▲             │
│         └────────────────────┴────────────────────┘             │
│              Up to 4 cache breakpoints (Claude limit)           │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Agent Loop                                 │
│  ┌────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐   │
│  │ Think  │─▶│ Tool Call  │─▶│ Approval?  │─▶│ Execute    │   │
│  └────────┘  └────────────┘  └────────────┘  └────────────┘   │
│       ▲                                            │            │
│       └────────────────────────────────────────────┘            │
│                      Loop until complete                        │
└─────────────────────────────────────────────────────────────────┘
```

## Assessment Types

| Type | Description | Default Skills |
|------|-------------|----------------|
| `external-vapt` | External network pentest | 5 skills |
| `internal-vapt` | Internal network/AD testing | 4 skills |
| `web-app-pentest` | Web application testing | 5 skills |
| `api-pentest` | REST/GraphQL API testing | 4 skills |
| `mobile-pentest` | iOS/Android app testing | 5 skills |
| `desktop-pentest` | Desktop application testing | 3 skills |
| `cloud-audit` | AWS/Azure/GCP security | 4 skills |
| `code-review` | Source code security review | 4 skills |
| `red-team` | Adversary simulation | 5 skills |
| `compliance-audit` | PCI-DSS/ISO/SOC2 compliance | 4 skills |
| `threat-model` | Architecture threat analysis | 4 skills |

## Skill Categories

```typescript
type SkillCategory =
  | "external-pentest"    // External network testing
  | "internal-pentest"    // Internal network/AD
  | "web-application"     // Web app security
  | "api-security"        // API testing
  | "mobile-security"     // Mobile app testing
  | "desktop-security"    // Desktop app testing
  | "cloud-security"      // AWS/Azure/GCP
  | "code-review"         // SAST/code analysis
  | "compliance"          // PCI, ISO, SOC2
  | "red-team"            // Adversary simulation
  | "osint"               // Open source intelligence
  | "social-engineering"  // Phishing, vishing
  | "wireless"            // WiFi, Bluetooth
  | "iot-ot"              // IoT/OT/SCADA
  | "reporting";          // Report generation
```

## Prompt Caching

Claude supports up to 4 cache breakpoints. CISOai uses them efficiently:

```typescript
// System prompt structure with caching
const systemPrompt = [
  {
    type: "text",
    text: basePrompt,
    cache_control: { type: "ephemeral" }  // Breakpoint 1
  },
  {
    type: "text",
    text: skills1to3Content,
    cache_control: { type: "ephemeral" }  // Breakpoint 2
  },
  {
    type: "text",
    text: skills4to6Content,
    cache_control: { type: "ephemeral" }  // Breakpoint 3
  },
  {
    type: "text",
    text: skills7to8Content,
    cache_control: { type: "ephemeral" }  // Breakpoint 4
  }
];
```

### Cost Savings

| Model | Regular Input | Cached Read | Savings |
|-------|---------------|-------------|---------|
| Claude Sonnet 4 | $3/M tokens | $0.75/M | 75% |
| Claude Opus 4 | $15/M tokens | $3.75/M | 75% |
| Haiku 3.5 | $0.80/M tokens | $0.20/M | 75% |

Cache has 5-minute TTL, refreshed on each use. First request creates cache (125% cost), subsequent requests read cache (25% cost).

## API Usage

### Create Assessment Plan

```bash
POST /api/assessment/plan
Content-Type: application/json

{
  "type": "web-app-pentest",
  "target": "https://app.example.com",
  "scope": ["*.example.com"],
  "compliance": ["PCI-DSS"],
  "constraints": ["No DoS testing"]
}
```

Response:
```json
{
  "planId": "plan_abc123",
  "phases": 6,
  "taskCount": 24,
  "skills": [
    { "id": "skill_web-application", "name": "Web Application Testing", "score": 25 },
    { "id": "skill_api-security", "name": "API Security Testing", "score": 20 }
  ],
  "estimatedDuration": "4 hours",
  "riskLevel": "medium"
}
```

### Execute Assessment (SSE Stream)

```bash
POST /api/assessment/execute
Content-Type: application/json

{
  "type": "external-vapt",
  "target": "192.168.1.0/24",
  "scope": ["192.168.1.0/24"],
  "autoApprove": false
}
```

SSE Events:
```
event: skills_loaded
data: {"count": 5, "skills": [...]}

event: thinking
data: {"iteration": 1}

event: tool_call
data: {"tool": "nmap", "args": {"target": "192.168.1.0/24"}}

event: approval_required
data: {"id": "apr_123", "action": "Execute nmap", "risk": "medium"}

event: finding
data: {"severity": "high", "title": "SSH on non-standard port"}

event: complete
data: {"findingCount": 12, "tokensUsed": {...}}
```

### Select Skills for Task

```bash
POST /api/assessment/skills/select
Content-Type: application/json

{
  "type": "mobile-pentest",
  "target": "com.example.app",
  "scope": ["iOS", "Android"],
  "maxSkills": 8
}
```

## Code Examples

### TypeScript SDK

```typescript
import { AgentLoop, Skills, type AgentLoopConfig } from '@cisoai/core';

// Initialize skills
await Skills.init();

// Configure assessment
const config: AgentLoopConfig = {
  sessionId: 'session_123',
  assessmentType: 'web-app-pentest',
  target: 'https://app.example.com',
  scope: ['*.example.com'],
  compliance: ['PCI-DSS'],
  maxSkills: 8,
  autoApproveRisk: 'low',
  onProgress: (event) => {
    console.log(`[${event.type}]`, event.data);
  },
  onApprovalRequired: async (request) => {
    console.log('Approval needed:', request);
    // Return true to approve, false to deny
    return request.risk === 'low';
  },
};

// Run assessment
const result = await runAgentLoop(config);

console.log(`Found ${result.findings.length} vulnerabilities`);
console.log(`Tokens: input=${result.tokensUsed.input}, cached=${result.tokensUsed.cached}`);
```

### Direct Provider with Caching

```typescript
import { Provider } from '@cisoai/core';

Provider.init();

const response = await Provider.stream({
  messages: [{ role: 'user', content: 'Analyze this target' }],
  systemSections: [
    { text: 'Base security prompt...', cache: true },
    { text: 'Skill knowledge...', cache: true },
  ],
  maxTokens: 4096,
  temperature: 0.3,
}, {
  onText: (text) => process.stdout.write(text),
  onComplete: (res) => {
    const savings = Provider.calculateCacheSavings(
      'claude-sonnet-4-20250514',
      res.usage.inputTokens,
      res.usage.cacheReadTokens ?? 0
    );
    console.log(`Cost savings: ${savings.savingsPercent.toFixed(1)}%`);
  },
});
```

## Custom Skills

Create custom skills in `.cisoai/skills/` or `~/.config/cisoai/skills/`:

```markdown
---
name: custom-api-fuzzing
display_title: Custom API Fuzzing
description: Advanced API fuzzing with custom payloads
category: api-security
tags: [fuzzing, api, injection, custom]
requires: [skill_api-security]
---

## Custom API Fuzzing Methodology

### Phase 1: Endpoint Discovery
...

### Phase 2: Parameter Fuzzing
...
```

## File Structure

```
packages/core/src/
├── skills/
│   ├── skills.ts       # Skill registry and selection
│   ├── planner.ts      # AI-powered plan generation
│   └── agent-loop.ts   # Agent-in-the-loop execution
├── provider/
│   └── provider.ts     # Claude API with prompt caching
└── routes/
    └── assessment.ts   # REST API endpoints

packages/skills/
├── web-app/SKILL.md
├── api-security/SKILL.md
├── mobile-security/SKILL.md
├── desktop-security/SKILL.md
├── cloud-security/SKILL.md
├── code-review/SKILL.md
├── internal-network/SKILL.md
└── external-recon/SKILL.md
```

## Model Recommendations

| Assessment Type | Recommended Model | Reason |
|-----------------|-------------------|--------|
| Code Review | Claude Opus 4 | Highest accuracy for security bugs |
| Web/API Pentest | Claude Sonnet 4 | Good balance of speed/capability |
| OSINT/Recon | Claude Haiku 3.5 | Fast, cost-effective |
| Report Generation | Claude Sonnet 4 | Quality prose output |
| Red Team | Claude Opus 4 | Complex attack chains |

## References

- [Claude Skills Guide](https://platform.claude.com/docs/en/build-with-claude/skills-guide)
- [Prompt Caching](https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching)
- [Tool Use](https://docs.anthropic.com/en/docs/build-with-claude/tool-use)
