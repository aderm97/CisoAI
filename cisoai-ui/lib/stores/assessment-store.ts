/**
 * Assessment Store - Zustand state management
 * 
 * Manages real-time assessment state with SSE events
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
  consoleLogs: { type: "info" | "err" | "output"; text: string; timestamp: string }[];
  lastHeartbeat: number | null;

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
  handleConsoleLog: (log: { type: "info" | "err" | "output"; text: string }) => void;
  handleInitAck: (data: any) => void;
  handleAssessmentCompleted: (data: any) => void;

  // Heartbeat handlers
  handleHeartbeat: (data: any) => void;
  handleSubproblemStarted: (data: any) => void;
  handleSubproblemCompleted: (data: any) => void;
  handleProcessingUpdate: (data: any) => void;
  setLastHeartbeat: (ts: number) => void;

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
  consoleLogs: [],
  lastHeartbeat: null,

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
    const taskName = data.message || data.taskName || data.toolName || data.name || data.task?.name || "Running task...";
    set({ currentTask: taskName });
    get().addLog("task", taskName, data);
  },

  handleTaskCompleted: (data) => {
    const taskName = data.taskName || data.toolName || data.name || data.task?.name || "Task";
    set({ currentTask: null });
    get().addLog("info", `COMPLETED: ${taskName}`, data);
  },

  handleFindingDiscovered: (finding: any) => {
    set((state) => ({ findings: [...state.findings, finding] }));
    const logMsg = finding.message || `[RESULT]: Found finding - ${finding.title}`;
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

  handleConsoleLog: (log) => {
    set((state) => ({
      consoleLogs: [...state.consoleLogs.slice(-199), { ...log, timestamp: new Date().toISOString() }],
    }));
  },

  handleInitAck: (data) => {
    if (data.sessionId) {
      set({ sessionId: data.sessionId });
    }
    get().addLog("info", data.message || "Connected to operational environment");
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
    set({ currentTask: data.status });
  },

  setLastHeartbeat: (ts) => set({ lastHeartbeat: ts }),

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
      consoleLogs: [],
      lastHeartbeat: null,
    }),
}));