/**
 * Assessment Store - Zustand state management
 * 
 * Manages real-time ASSESSMENT EXECUTION state with SSE events.
 * This store is scoped to assessment operations only.
 * 
 * NOTE: Console/Intel operations use a separate store (console-store.ts)
 * to prevent data leakage between Console and Assessment views.
 */

import { create } from "zustand";
import type {
  Assessment,
  Finding,
  PlanPhase,
  PlanTask,
} from "@/types/assessment";

// =============================================================================
// Types
// =============================================================================

export interface ApprovalRequest {
  id: string;
  taskName: string;
  risk: "low" | "medium" | "high";
  details: string;
  timestamp: string;
}

export interface ExecutionLog {
  id: string;
  type: "phase" | "task" | "finding" | "approval" | "error" | "info";
  message: string;
  timestamp: string;
  data?: unknown;
}

export interface FeedItem {
  id: string;
  type: string;
  title: string;
  description: string;
  department?: string;
  impact: string;
  createdAt: string;
  metadata?: any;
}

/**
 * Intel-style live stream entry for real-time AI thinking/reasoning display
 */
export interface LiveStreamEntry {
  id: string;
  type: "thinking" | "reasoning" | "tool_call" | "tool_output" | "phase_transition" | "insight";
  content: string;
  timestamp: string;
  metadata?: {
    toolName?: string;
    duration?: number;
    phaseIndex?: number;
    phaseName?: string;
  };
}

export interface AssessmentState {
  // Connection state
  isConnected: boolean;
  isExecuting: boolean;
  isLoading: boolean;
  error: string | null;

  // Assessment data
  assessments: Assessment[];
  currentAssessment: Assessment | null;
  sessionId: string | null;
  currentPhase: number;
  currentTask: string | null;

  // Execution data
  findings: Finding[];
  pendingApprovals: ApprovalRequest[];
  executionLogs: ExecutionLog[];
  feedItems: FeedItem[];
  liveStream: LiveStreamEntry[]; // Intel-style real-time stream
  lastHeartbeat: number | null;
  activeViewers: any[];

  // Actions
  setAssessments: (assessments: Assessment[]) => void;
  addAssessment: (assessment: Assessment) => void;
  setAssessment: (assessment: Assessment) => void;
  setConnected: (connected: boolean) => void;
  setExecuting: (executing: boolean) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setCurrentAssessment: (assessment: Assessment | null) => void;

  // SSE event handlers
  handlePhaseStarted: (data: any) => void;
  handlePhaseCompleted: (data: any) => void;
  handleTaskStarted: (data: any) => void;
  handleTaskCompleted: (data: any) => void;
  handleFindingDiscovered: (finding: Finding) => void;
  handleApprovalRequired: (approval: ApprovalRequest) => void;
  handleApprovalResolved: (approvalId: string) => void;
  handleFeedItem: (item: FeedItem) => void;
  setFeedItems: (items: FeedItem[]) => void;
  handleInitAck: (data: any) => void;
  handleAssessmentCompleted: (data: any) => void;

  // Intel stream handlers
  addLiveStreamEntry: (entry: Omit<LiveStreamEntry, "id" | "timestamp">) => void;
  handleAgentThinking: (data: { message: string }) => void;
  handleAgentToolCall: (data: { toolName?: string; tool?: string; args?: unknown }) => void;
  handleAgentToolOutput: (data: { toolName?: string; tool?: string; output: unknown; duration?: number }) => void;
  handleAgentStreaming: (data: { chunk: string }) => void;

  // Heartbeat handlers
  handleHeartbeat: (data: any) => void;
  handleSubproblemStarted: (data: any) => void;
  handleSubproblemCompleted: (data: any) => void;
  handleProcessingUpdate: (data: any) => void;
  setLastHeartbeat: (ts: number) => void;

  // Presence handlers
  handlePresenceSync: (viewers: any[]) => void;
  handlePresenceUpdate: (event: { type: "joined" | "left", user?: any, userId?: string }) => void;

  // Utilities
  addLog: (type: ExecutionLog["type"], message: string, data?: unknown) => void;
  reset: () => void;
}

// =============================================================================
// Store
// =============================================================================

export const useAssessmentStore = create<AssessmentState>()((set, get) => ({
  // Initial state
  isConnected: false,
  isExecuting: false,
  isLoading: false,
  error: null,
  assessments: [],
  currentAssessment: null,
  sessionId: null,
  currentPhase: 0,
  currentTask: null,
  findings: [],
  pendingApprovals: [],
  executionLogs: [],
  feedItems: [],
  liveStream: [],
  lastHeartbeat: null,
  activeViewers: [],

  // Setters
  setAssessments: (assessments) => set({ assessments }),
  addAssessment: (assessment) => set((state) => ({ assessments: [assessment, ...state.assessments] })),
  setAssessment: (assessment) => set({ currentAssessment: assessment }),
  setConnected: (connected) => set({ isConnected: connected }),
  setExecuting: (executing) => set({ isExecuting: executing }),
  setLoading: (loading) => set({ isLoading: loading }),
  setError: (error) => set({ error }),
  setCurrentAssessment: (assessment) => set({ currentAssessment: assessment }),

  // SSE Event Handlers
  handlePhaseStarted: (data) => {
    set({ currentPhase: data.phaseIndex ?? 0, currentTask: null });
    get().addLog("phase", `Phase started: ${data.name ?? "Unknown"}`, data);
  },

  handlePhaseCompleted: (data) => {
    get().addLog("phase", `Phase completed: ${data.name ?? "Unknown"}`, data);
  },

  handleTaskStarted: (data) => {
    // Ensure we always get a string value
    let taskName = data.message || data.taskName || data.toolName || data.name || data.task?.name || "Running task...";
    // Safety check: if taskName is an object, stringify it
    if (typeof taskName === "object" && taskName !== null) {
      taskName = JSON.stringify(taskName);
    }
    set({ currentTask: String(taskName) });
    get().addLog("task", String(taskName), data);
  },

  handleTaskCompleted: (data) => {
    const taskName = data.taskName || data.toolName || data.name || data.task?.name || "Task";
    set({ currentTask: null });
    get().addLog("info", `COMPLETED: ${taskName}`, data);
  },

  handleFindingDiscovered: (finding: any) => {
    set((state) => ({ findings: [...state.findings, finding] }));
    // Ensure title is a string for the log message
    const title = typeof finding.title === "string" ? finding.title :
      (finding.title ? JSON.stringify(finding.title) : "Unknown Finding");
    const logMsg = typeof finding.message === "string" ? finding.message :
      `[RESULT]: Found finding - ${title}`;
    get().addLog(
      "finding",
      logMsg,
      finding
    );
  },

  handleApprovalRequired: (approval: ApprovalRequest) => {
    set((state) => ({
      pendingApprovals: [...state.pendingApprovals, approval],
    }));
    get().addLog(
      "approval",
      `Approval required: ${approval.taskName} (${approval.risk} risk)`,
      approval
    );
  },

  handleApprovalResolved: (approvalId) => {
    set((state) => ({
      pendingApprovals: state.pendingApprovals.filter((a) => a.id !== approvalId),
    }));
  },

  handleFeedItem: (item) => {
    set((state) => ({
      feedItems: [item, ...state.feedItems.slice(0, 49)].filter((v, i, a) => a.findIndex(t => t.id === v.id) === i), // Unique items
    }));
  },

  setFeedItems: (items) => {
    set({ feedItems: items.slice(0, 50) });
  },

  handleInitAck: (data) => {
    if (data.sessionId) {
      set({ sessionId: data.sessionId });
    }
    get().addLog("info", data.message || "Connected to operational environment");
    // Also add to live stream
    get().addLiveStreamEntry({
      type: "insight",
      content: data.message || "Connected to assessment environment",
    });
  },

  // Intel stream handlers
  addLiveStreamEntry: (entry) => {
    const newEntry: LiveStreamEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    set((state) => ({
      liveStream: [...state.liveStream.slice(-149), newEntry],
    }));
  },

  handleAgentThinking: (data) => {
    get().addLiveStreamEntry({
      type: "thinking",
      content: data.message || "Processing...",
    });
    set({ currentTask: data.message || "Thinking..." });
  },

  handleAgentToolCall: (data) => {
    const name = data.tool || data.toolName || "Unknown Tool";
    get().addLiveStreamEntry({
      type: "tool_call",
      content: `Executing: ${name}`,
      metadata: { toolName: name },
    });
    set({ currentTask: `Running ${name}...` });
  },

  handleAgentToolOutput: (data) => {
    const name = data.tool || data.toolName || "Unknown Tool";
    let outputText: string;

    // Handle different output structures
    if (typeof data.output === "string") {
      outputText = data.output;
    } else if (data.output && typeof data.output === "object") {
      const out = data.output as any;
      // Check if it's a ToolOutput wrapper with .data property
      if (out.data && typeof out.data === "object") {
        const inner = out.data;
        outputText = inner.stdout || inner.stderr || inner.message || JSON.stringify(inner);
      }
      // Direct SpawnResult or similar
      else if (out.stdout || out.stderr || out.error) {
        outputText = out.stdout || out.stderr || out.error;
      }
      // Fallback
      else {
        outputText = JSON.stringify(out);
      }
    } else {
      outputText = String(data.output);
    }

    // Clean up output (remove trailing newlines, limit length)
    if (outputText.length > 500) outputText = outputText.slice(0, 500) + "...";

    get().addLiveStreamEntry({
      type: "tool_output",
      content: outputText,
      metadata: { toolName: name, duration: data.duration },
    });
    set({ currentTask: null });
  },

  handleAgentStreaming: (data) => {
    // Append streaming chunk to live stream as reasoning entry
    get().addLiveStreamEntry({
      type: "reasoning",
      content: data.chunk,
    });
  },

  handleAssessmentCompleted: (data) => {
    set((state) => ({
      isExecuting: false,
      currentTask: null,
      currentAssessment: state.currentAssessment
        ? { ...state.currentAssessment, status: "completed" }
        : null,
    }));
    get().addLog(
      "info",
      `Assessment completed: ${data.tasksCompleted || 0} tasks, ${data.findingsCount || 0} findings`,
      data
    );
  },

  // Utilities
  addLog: (type, message, data) => {
    const log: ExecutionLog = {
      id: crypto.randomUUID(),
      type,
      message,
      timestamp: new Date().toISOString(),
      data,
    };
    set((state) => ({
      executionLogs: [...state.executionLogs.slice(-99), log],
    }));
  },

  // Heartbeat handlers
  handleHeartbeat: (data) => {
    set({ lastHeartbeat: Date.now() });
  },

  handleSubproblemStarted: (data) => {
    get().addLog(
      "phase",
      `Sub-problem ${data.phaseIndex}/${data.totalPhases}: ${data.name} (${data.taskCount} tasks)`,
      data
    );
  },

  handleSubproblemCompleted: (data) => {
    get().addLog(
      "phase",
      `Sub-problem completed: ${data.name} (${data.tasksCompleted} tasks, ${data.findingsCount} findings)`,
      data
    );
  },

  handleProcessingUpdate: (data) => {
    // Ensure status is always a string
    const status = typeof data.status === "string" ? data.status :
      (data.status ? JSON.stringify(data.status) : data.message || "Processing...");
    set({ currentTask: status });
  },

  setLastHeartbeat: (ts) => set({ lastHeartbeat: ts }),

  // Presence Implementation
  handlePresenceSync: (viewers) => {
    set({ activeViewers: viewers });
  },

  handlePresenceUpdate: (event) => {
    set((state) => {
      if (event.type === "joined" && event.user) {
        // Prevent duplicates
        if (state.activeViewers.some(v => v.id === event.user.id)) return state;
        return { activeViewers: [...state.activeViewers, event.user] };
      } else if (event.type === "left" && event.userId) {
        return { activeViewers: state.activeViewers.filter(v => v.id !== event.userId) };
      }
      return state;
    });
  },

  reset: () =>
    set({
      isConnected: false,
      isExecuting: false,
      isLoading: false,
      error: null,
      currentAssessment: null,
      sessionId: null,
      currentPhase: 0,
      currentTask: null,
      findings: [],
      pendingApprovals: [],
      executionLogs: [],
      feedItems: [],
      liveStream: [],
      lastHeartbeat: null,
    }),
}));