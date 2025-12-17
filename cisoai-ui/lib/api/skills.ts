import { apiClient } from "./client";
import type { SkillsResponse } from "@/types/api";
import type { Skill, AssessmentType } from "@/types/assessment";

export const skillsAPI = {
  async list(category?: string): Promise<SkillsResponse> {
    const endpoint = category 
      ? `/api/assessment/skills?category=${category}` 
      : "/api/assessment/skills";
    return apiClient.get<SkillsResponse>(endpoint);
  },

  async selectForAssessment(params: {
    type: AssessmentType;
    target: string;
    scope: string[];
    compliance?: string[];
    maxSkills?: number;
  }): Promise<{
    count: number;
    maxAllowed: number;
    totalTokens: number;
    skills: Array<{
      id: string;
      name: string;
      category: string;
      score: number;
      reason: string;
      tokenEstimate: number;
    }>;
  }> {
    return apiClient.post("/api/assessment/skills/select", params);
  },
};