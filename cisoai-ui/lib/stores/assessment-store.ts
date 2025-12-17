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

interface AssessmentState {
  // Connection state
  isConnected: boolean;
  isExecuting: boolean;
  error: string | null;

  // Assessment data
  currentAssessment: Assessment | null;
  currentPhase: number;
  currentTask: string | null;

  // Execution data
  findings: Finding[];
  pendingApprovals: ApprovalRequest[];
  executionLogs: ExecutionLog[];

  // Actions
  setAssessment: (assessment: Assessment) => void;
  setConnected: (connected: boolean) => void;
  setExecuting: (executing: boolean) => void;
  setError: (error: string | null) => void;

  // SSE event handlers
  handlePhaseStarted: (data: any) => void;
  handlePhaseCompleted: (data: any) => void;
  handleTaskStarted: (data: any) => void;
  handleTaskCompleted: (data: any) => void;
  handleFindingDiscovered: (finding: Finding) => void;
  handleApprovalRequired: (approval: ApprovalRequest) => void;
  handleApprovalResolved: (approvalId: string) => void;
  handleAssessmentCompleted: (data: any) => void;

  // Utilities
  addLog: (type: ExecutionLog["type"], message: string, data?: unknown) => void;
  reset: () => void;
}

// =============================================================================
// Store
// =============================================================================

export const useAssessmentStore = create<AssessmentState>((set, get) => ({
  // Initial state
  isConnected: false,
  isExecuting: false,
  error: null,
  currentAssessment: null,
  currentPhase: 0,
  currentTask: null,
  findings: [],
  pendingApprovals: [],
  executionLogs: [],

  // Setters
  setAssessment: (assessment) => set({ currentAssessment: assessment }),
  setConnected: (connected) => set({ isConnected: connected }),
  setExecuting: (executing) => set({ isExecuting: executing }),
  setError: (error) => set({ error }),

  // SSE Event Handlers
  handlePhaseStarted: (data) => {
    set({ currentPhase: data.phaseIndex ?? 0, currentTask: null });
    get().addLog("phase", `Phase started: ${data.name ?? "Unknown"}`, data);
  },

  handlePhaseCompleted: (data) => {
    get().addLog("phase", `Phase completed: ${data.name ?? "Unknown"}`, data);
  },

  handleTaskStarted: (data) => {
    const taskName = data.taskName ?? data.toolName ?? data.name ?? data.task?.name ?? "Running task...";
    set({ currentTask: taskName });
    get().addLog("task", `Task started: ${taskName}`, data);
  },

  handleTaskCompleted: (data) => {
    const taskName = data.taskName ?? data.toolName ?? data.name ?? data.task?.name ?? "Task";
    set({ currentTask: null });
    get().addLog("task", `Task completed: ${taskName}`, data);
  },

  handleFindingDiscovered: (finding) => {
    set((state) => ({ findings: [...state.findings, finding] }));
    get().addLog(
      "finding",
      `[${finding.severity.toUpperCase()}] ${finding.title}`,
      finding
    );
  },

  handleApprovalRequired: (approval) => {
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

  handleAssessmentCompleted: (data) => {
    set({ isExecuting: false, currentTask: null });
    get().addLog(
      "info",
      `Assessment completed: ${data.tasksCompleted} tasks, ${data.findings?.length ?? 0} findings`,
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

  reset: () =>
    set({
      isConnected: false,
      isExecuting: false,
      error: null,
      currentAssessment: null,
      currentPhase: 0,
      currentTask: null,
      findings: [],
      pendingApprovals: [],
      executionLogs: [],
    }),
}));