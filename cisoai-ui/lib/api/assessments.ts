import { apiClient } from "./client";
import type {
  CreateAssessmentRequest,
  CreateAssessmentResponse,
  AssessmentTypesResponse,
} from "@/types/api";
import type { Assessment } from "@/types/assessment";

export const assessmentsAPI = {
  async create(data: CreateAssessmentRequest): Promise<CreateAssessmentResponse> {
    return apiClient.post<CreateAssessmentResponse>("/api/assessment/plan", data);
  },

  async list(): Promise<Assessment[]> {
    return apiClient.get<Assessment[]>("/api/assessments");
  },

  async getById(id: string): Promise<Assessment> {
    return apiClient.get<Assessment>(`/api/assessments/${id}`);
  },

  async getTypes(): Promise<AssessmentTypesResponse> {
    return apiClient.get<AssessmentTypesResponse>("/api/assessment/types");
  },

  createExecutionStream(id: string): EventSource {
    return apiClient.createSSE(`/api/assessment/execute/${id}`);
  },
};