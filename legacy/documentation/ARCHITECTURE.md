# CisoAI System Architecture

This document outlines the high-level architecture of CisoAI, specifically focusing on the decoupling of "Brains" (Decision Making) and "Specific Logic" (Execution).

## Core Philosophy: Brains vs. Logic

The system is designed to separate the **What/Why** (Brains) from the **How** (Logic).

### 🧠 The Brains (Cognitive Layer)
**Location:** `cisoai/agents/` & `cisoai/intelligence/`

The "Brain" is responsible for:
- Understanding the objective (e.g., "Find vulnerabilities in target.com").
- Planning the approach (e.g., "I should start with a subdomain scan").
- Analyzing results (e.g., "This open port looks suspicious").
- Deciding next steps (e.g., "I need to run a version scan on port 80").

**Key Components:**
- **Coordinator (`cisoai/agents/coordinator.ts`)**: The "Manager". It orchestrates the overall assessment, manages state, and decides which specialized agent to deploy (Recon, Scan, Validate).
- **Specialized Agents (`cisoai/agents/*.ts`)**: The "Experts". Each agent (Recon, Scanner, Validator) has a specific system prompt and set of allowed skills effectively acting as a specialist in that domain.
- **Intelligence Layer (`cisoai/intelligence/layer.ts`)**: The "Memory". It stores and retrieves learned patterns, vulnerability context, and past experiences to make agents smarter over time.

### ⚙️ The Logic (Execution Layer)
**Location:** `tool.ts`, `executor.ts`, `execution-environment.ts`

The "Logic" is responsible for:
- Executing the specific commands (e.g., running `nmap -sV target.com`).
- Managing the execution environment (Docker sandboxes).
- enforcing safety and permissions.
- Parsing raw output into structured data.

**Key Components:**
- **Tool Registry (`tool.ts`)**: Defines the available tools (Nmap, Nuclei, Terminal), their arguments, and validation/safety checks.
- **Execution Environment (`execution-environment.ts`)**: Manages the Docker containers where tools run, ensuring isolation and security.
- **Executor (`executor.ts`)**: The runtime engine that handles the actual dispatch of tool calls.

## "Under the Hood" Flow: Where, When, What, How

When a user requests a security assessment, the flow is as follows:

| Step | Component | Layer | Action |
| assigned | **Worker** | Infra | Picks up the job from the queue. |
| 1 | **Coordinator** | Brain | Initializes the assessment state and selects the first phase (e.g., RECON). |
| 2 | **ReconAgent** | Brain | Receives context "Scan target.com". Thinks: "I need to find subdomains." |
| 3 | **BaseAgent** | Brain | Converts the thought into a Tool Call: `subfinder { target: "target.com" }`. |
| 4 | **Tool System** | Logic | **Intercepts** the call. Checks permissions. |
| 5 | **Docker** | Logic | **Executes** the actual command in a sandboxed container. |
| 6 | **Tool System** | Logic | Captures output (stdout/stderr). Returns it to the Brain. |
| 7 | **ReconAgent** | Brain | Analyzing output: "Found `admin.target.com`." Updates state. |

## Directory Structure Map

```
CisoAI/
├── cisoai/                  # V2 Architecture Root
│   ├── agents/              # THE BRAINS
│   │   ├── base.ts          # Agent abstraction (connects Brain to Logic)
│   │   ├── coordinator.ts   # The Boss / Orchestrator
│   │   └── recon.ts         # Specialist: Reconnaissance
│   ├── intelligence/        # THE MEMORY
│   │   └── layer.ts         # RAG / Long-term memory
│   └── core/                # SHARED TYPES
├── tool.ts                  # THE LOGIC (Tool Definitions)
├── executor.ts              # THE LOGIC (Execution Engine)
└── execution-environment.ts # THE LOGIC (Docker Sandbox)
```

## Decoupling Strategy

To ensure clean separation:
1.  **Agents never run code directly.** They emit "Tool Use" events.
2.  **Tools never make decisions.** They only execute inputs and return outputs.
3.  **BaseSecurityAgent** acts as the bridge. It implements the `executeTool` method which calls the Logic layer (`Tool.execute`), keeping the specific agents pure "Thinkers".
