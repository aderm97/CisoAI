// Use proxy route for browser-side requests to handle auth token injection
const API_BASE_URL = typeof window !== 'undefined'
  ? '/api/proxy'  // Browser: route through proxy which adds auth header
  : (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001");  // Server: direct call

class APIClient {
  private baseURL: string;

  constructor(baseURL: string) {
    this.baseURL = baseURL;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    // For browser requests through proxy, endpoint should be like /assessment/plan (no /api prefix)
    // For server requests, keep the /api prefix
    let url: string;
    if (typeof window !== 'undefined') {
      // Browser: use proxy, remove /api prefix if present
      const path = endpoint.startsWith('/api/') ? endpoint.slice(4) : endpoint;
      url = `${this.baseURL}${path}`;
    } else {
      // Server: direct call with full path
      url = `${this.baseURL}${endpoint}`;
    }

    const config: RequestInit = {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options.headers,
      },
    };

    try {
      console.log(`[API] Requesting: ${url}`);
      const response = await fetch(url, config);

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        console.error(`[API] Error ${response.status}:`, error);
        throw new Error(error.message || `HTTP ${response.status}: ${response.statusText}`);
      }

      return response.json();
    } catch (error) {
      console.error(`[API] Network/Request Error for ${url}:`, error);
      if (error instanceof Error) {
        throw error;
      }
      throw new Error("An unknown error occurred");
    }
  }

  async get<T>(endpoint: string, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "GET" });
  }

  async post<T>(endpoint: string, data?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "POST",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async put<T>(endpoint: string, data?: unknown, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  async delete<T>(endpoint: string, options?: RequestInit): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: "DELETE" });
  }

  async executeAssessment(planId: string, target: string): Promise<{ streamUrl: string }> {
    return this.post<{ streamUrl: string }>(`/api/assessment/execute/${planId}`, { target });
  }

  createSSE(endpoint: string): EventSource {
    return new EventSource(`${this.baseURL}${endpoint}`);
  }
}

export const apiClient = new APIClient(API_BASE_URL);