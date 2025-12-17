import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { assessmentsAPI } from "@/lib/api/assessments";
import { useAssessmentStore } from "@/lib/stores/assessment-store";
import type { CreateAssessmentRequest } from "@/types/api";

export const queryKeys = {
  assessments: ["assessments"] as const,
  assessment: (id: string) => ["assessments", id] as const,
  types: ["assessment-types"] as const,
};

export function useAssessments() {
  const { setAssessments, setLoading, setError } = useAssessmentStore();

  return useQuery({
    queryKey: queryKeys.assessments,
    queryFn: async () => {
      setLoading(true);
      try {
        const data = await assessmentsAPI.list();
        setAssessments(data);
        setError(null);
        return data;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to fetch assessments";
        setError(message);
        throw error;
      } finally {
        setLoading(false);
      }
    },
  });
}

export function useAssessment(id: string) {
  const { setCurrentAssessment } = useAssessmentStore();

  return useQuery({
    queryKey: queryKeys.assessment(id),
    queryFn: async () => {
      const data = await assessmentsAPI.getById(id);
      setCurrentAssessment(data);
      return data;
    },
    enabled: !!id,
  });
}

export function useAssessmentTypes() {
  return useQuery({
    queryKey: queryKeys.types,
    queryFn: () => assessmentsAPI.getTypes(),
  });
}

export function useCreateAssessment() {
  const queryClient = useQueryClient();
  const { addAssessment } = useAssessmentStore();

  return useMutation({
    mutationFn: (data: CreateAssessmentRequest) => assessmentsAPI.create(data),
    onSuccess: (response) => {
      addAssessment(response.plan);
      queryClient.invalidateQueries({ queryKey: queryKeys.assessments });
    },
  });
}