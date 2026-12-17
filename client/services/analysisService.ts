import apiClient from "@/lib/api/client";

export const getAllAnalyses = async () => {
  const response = await apiClient.get("/analysis");
  return response.data.data;
};

export const runAllAnalyses = async () => {
  const response = await apiClient.post("/analysis/run-all");
  return response.data;
};

export const compareBeforeAfter = async (
  productId: string,
  edits: { title?: string; description?: string; tags?: string[]; vendor?: string }
) => {
  const response = await apiClient.post(`/analysis/compare/${productId}`, edits);
  return response.data.data;
};

export const getProductSnapshots = async (productId: string) => {
  const response = await apiClient.get(`/analysis/snapshots/${productId}`);
  return response.data.data;
};
