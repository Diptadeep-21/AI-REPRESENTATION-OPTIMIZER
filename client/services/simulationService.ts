import apiClient from "@/lib/api/client";

export interface SimulationPayload {
  query: string;
  product: string;
  agent: string;
  trials?: number;
  competitorUrls?: string[];
}

export const runSimulation = async (payload: SimulationPayload) => {
  const response = await apiClient.post("/simulation/query", payload);
  return response.data.data;
};

export const getSimulationHistory = async () => {
  const response = await apiClient.get("/simulation/history");
  return response.data.data;
};
