# TYGR Security Platform

<div align="center">

![CisoAI Banner](https://img.shields.io/badge/SECURITY-OPERATIONS-blue?style=for-the-badge&logo=shield)
![Version](https://img.shields.io/badge/VERSION-2.0.0-00ff00?style=for-the-badge)
![Status](https://img.shields.io/badge/STATUS-ACTIVE-00ff00?style=for-the-badge%20blink)

TYGR Security is an AI-first security operations platform designed for autonomous vulnerability assessment and red-team orchestration.

[Features](#features) • [Architecture](#architecture) • [Quick Start](#quick-start) • [API Documentation](#api-documentation)

</div>

---

## 🚀 Overview

**CISO_AI** is a next-generation security platform that leverages advanced LLMs (Claude Sonnet/Opus) to orchestrate complex security assessments. Unlike traditional scanners, CISO_AI attempts to "think" like a red teamer—planning, executing, verifying, and reporting findings with minimal human intervention, while maintaining strict safety/approval gates for high-risk actions.

## ✨ Key Features

- **🧠 Cognitive Security Agents**: Uses AI to create dynamic assessment plans based on objectives (e.g., "Test this web app for OWASP Top 10").
- **⚡ Real-time Event Streaming**: Server-Sent Events (SSE) provide live visibility into the agent's thought process, tool execution, and findings.
- **🛡️ Adaptive Risk Control**: 
  - **Auto-mode** for safe, read-only reconnaissance.
  - **Human-in-the-loop** for high-risk exploitation attempts.
- **📄 Comprehensive Reporting**: Generates detailed, audit-ready reports mapping findings to CVEs, CWEs, and CVSS scores.
- **🧩 Extensible Skill System**: Modular "Skills" allow for unlimited expansion of capabilities (Network, Web, Cloud, Mobile, etc.).

## 🏗️ Architecture

CISO_AI follows a modern Enterprise architecture designed for scalability and security:

```mermaid
graph TD
    Client[Web Client (Next.js)] <-->|SSE Stream| Server[API Server (Hono/Node)]
    Server <-->|Control| Executor[Execution Engine]
    Executor <-->|Orchestrate| Planner[AI Planner]
    Executor <-->|Load| Skills[Skill Registry]
    Executor -->|Execute| Tools[Security Tools (Nmap, Nuclei, etc.)]
    Executor -->|Emit| EventBus[Event Bus]
    EventBus -->|Updates| Server
```

- **Frontend**: Next.js 14 + Tailwind CSS + ShadcnUI (Dashboard, Interactive Assessment View).
- **Backend**: Node.js + Hono (High performance API).
- **AI Engine**: Anthropic Claude SDK (Reasoning & Planning).
- **Communication**: HTTP/REST for control, SSE for real-time telemetry.

## 🛠️ Quick Start

### Prerequisites
- Node.js >= 20
- Anthropic API Key
- Security Tools (optional but recommended: nmap, nuclei, curl)

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/tygr-agent/cisoai.git
   cd cisoai
   ```

2. **Install Dependencies**
   ```bash
   npm install
   ```

3. **Configure Environment**
   ```bash
   cp .env.example .env
   # Edit .env and add your ANTHROPIC_API_KEY
   ```

4. **Start the Platform**
   ```bash
   # Start Backend + Frontend (dev mode)
   npm run dev
   ```

## 🔌 API Documentation

### Create Assessment Plan
`POST /api/assessment/plan`

```json
{
  "type": "web-app-pentest",
  "target": "https://example.com",
  "scope": ["*.example.com"],
  "priority": "thoroughness"
}
```

### Execute Assessment (Stream)
`GET /api/assessment/execute/:planId`

Connects to an SSE stream that emits:
- `plan:phase_start`
- `agent:tool_call`
- `finding:discovered`
- `approval:required`

## 🔒 Security & Safe Mode

CISO_AI is designed with safety first.
- **Scoped Execution**: The agent strictly adheres to the defined scope.
- **Approval Gates**: Risky commands (e.g., potential DoS, active exploitation) trigger an `approval:required` event, pausing execution until a human administrator approves via the UI.

---

<div align="center">

**Developed by TYGR Security**
*Cyber Defense Excellence*

</div>
