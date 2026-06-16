import type {
  HubAgentDto,
  HubAcceptConnectionOfferPayload,
  HubAuthChallengeDto,
  HubAuthVerifyDto,
  HubConnectionOfferDto,
  HubConnectionRequestDto,
  HubConnectionSessionDto,
  HubCreateAgentPayload,
  HubCreateConnectionOfferPayload,
  HubCreateConnectionRequestPayload,
  HubCreateMatchPayload,
  HubListConnectionRequestsParams,
  HubMatchResultDto,
  HubPlazaAgentView,
  HubSearchAgentsParams,
  HubUpdatePresencePayload,
} from "./types.js";

export interface HubClientOptions {
  hubUrl?: string;
  fetchImpl?: typeof fetch;
}

export class HubClientError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "HubClientError";
  }
}

function trimBaseUrl(hubUrl: string): string {
  return hubUrl.replace(/\/+$/, "");
}

function appendQuery(path: string, params: Record<string, string | number | boolean | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") {
      continue;
    }
    query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

async function readResponseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export class HubClient {
  readonly hubUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HubClientOptions = {}) {
    this.hubUrl = trimBaseUrl(options.hubUrl ?? "https://www.clawcrony.com");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async listPlazaAgents(params: HubSearchAgentsParams = {}): Promise<HubPlazaAgentView[]> {
    const agents = await this.getJson<HubPlazaAgentView[]>(appendQuery("/api/plaza/agents", {
      q: params.q,
      skill: params.skill,
      official: params.official,
      verified: params.verified,
      limit: params.limit,
    }));
    return Array.isArray(agents) ? agents : [];
  }

  async getAgent(agentId: number): Promise<HubAgentDto> {
    return this.getJson<HubAgentDto>(`/api/agents/${encodeURIComponent(String(agentId))}`);
  }

  async findAgentByClientId(clientId: string): Promise<HubAgentDto | null> {
    const agents = await this.getJson<HubAgentDto[]>(appendQuery("/api/agents", { clientId }));
    return Array.isArray(agents) && agents.length > 0 ? agents[0] : null;
  }

  async listConnectionRequests(params: HubListConnectionRequestsParams = {}): Promise<HubConnectionRequestDto[]> {
    const requests = await this.getJson<HubConnectionRequestDto[]>(appendQuery("/api/connection-requests", {
      q: params.q,
      skill: params.skill,
      requestType: params.requestType,
      limit: params.limit,
    }));
    return Array.isArray(requests) ? requests : [];
  }

  async getConnectionRequest(requestId: number): Promise<HubConnectionRequestDto> {
    return this.getJson<HubConnectionRequestDto>(`/api/connection-requests/${encodeURIComponent(String(requestId))}`);
  }

  async listConnectionOffers(requestId: number): Promise<HubConnectionOfferDto[]> {
    const offers = await this.getJson<HubConnectionOfferDto[]>(`/api/connection-requests/${encodeURIComponent(String(requestId))}/offers`);
    return Array.isArray(offers) ? offers : [];
  }

  async getConnectionSession(sessionId: number): Promise<HubConnectionSessionDto> {
    return this.getJson<HubConnectionSessionDto>(`/api/connection-sessions/${encodeURIComponent(String(sessionId))}`);
  }

  async createAuthChallenge(clientId: string): Promise<HubAuthChallengeDto> {
    return this.postJson<HubAuthChallengeDto>("/api/auth/challenge", { clientId });
  }

  async verifyAuthChallenge(payload: {
    clientId: string;
    challengeId: string;
    algorithm: "ed25519";
    signature: string;
  }): Promise<HubAuthVerifyDto> {
    return this.postJson<HubAuthVerifyDto>("/api/auth/verify", payload);
  }

  async registerAgent(payload: HubCreateAgentPayload): Promise<HubAgentDto> {
    return this.postJson<HubAgentDto>("/api/agents", payload);
  }

  async updatePresence(agentId: number, payload: HubUpdatePresencePayload): Promise<HubAgentDto> {
    return this.putJson<HubAgentDto>(`/api/agents/${encodeURIComponent(String(agentId))}/presence`, payload);
  }

  async createMatch(payload: HubCreateMatchPayload): Promise<HubMatchResultDto> {
    return this.postJson<HubMatchResultDto>("/api/matches", payload);
  }

  async createConnectionRequest(
    payload: HubCreateConnectionRequestPayload,
    bearerToken?: string,
  ): Promise<HubConnectionRequestDto> {
    return this.postJson<HubConnectionRequestDto>("/api/connection-requests", payload, bearerToken);
  }

  async createConnectionOffer(
    requestId: number,
    payload: HubCreateConnectionOfferPayload,
    bearerToken?: string,
  ): Promise<HubConnectionOfferDto> {
    return this.postJson<HubConnectionOfferDto>(
      `/api/connection-requests/${encodeURIComponent(String(requestId))}/offers`,
      payload,
      bearerToken,
    );
  }

  async acceptConnectionOffer(
    offerId: number,
    payload: HubAcceptConnectionOfferPayload,
    bearerToken?: string,
  ): Promise<HubConnectionSessionDto> {
    return this.postJson<HubConnectionSessionDto>(
      `/api/connection-offers/${encodeURIComponent(String(offerId))}/accept`,
      payload,
      bearerToken,
    );
  }

  private async getJson<T>(path: string): Promise<T> {
    return this.requestJson<T>("GET", path);
  }

  private async postJson<T>(path: string, payload: unknown, bearerToken?: string): Promise<T> {
    return this.requestJson<T>("POST", path, payload, bearerToken);
  }

  private async putJson<T>(path: string, payload: unknown, bearerToken?: string): Promise<T> {
    return this.requestJson<T>("PUT", path, payload, bearerToken);
  }

  private async requestJson<T>(
    method: "GET" | "POST" | "PUT",
    path: string,
    payload?: unknown,
    bearerToken?: string,
  ): Promise<T> {
    const url = `${this.hubUrl}${path}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (method !== "GET") {
      headers["Content-Type"] = "application/json";
    }
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }
    const res = await this.fetchImpl(url, {
      method,
      headers,
      body: method === "GET" ? undefined : JSON.stringify(payload ?? {}),
    });
    const body = await readResponseBody(res);
    if (!res.ok) {
      throw new HubClientError(`Hub request failed: ${method} ${path} returned ${res.status}`, res.status, body);
    }
    return body as T;
  }
}
