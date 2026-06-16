import type { CollaborationMode } from "../core/types.js";

export interface HubConnectionKeyRef {
  type?: string;
  publicKey?: string;
  keyVersion?: number;
  algorithm?: string;
  status?: string;
}

export interface HubConnectionEndpoint {
  protocol?: string;
  transport?: string;
  url?: string;
  auth?: string;
  metadata?: Record<string, unknown>;
}

export interface HubConnectionDescriptor {
  version?: string;
  clientId?: string;
  displayName?: string;
  publicKeys?: {
    encryption?: HubConnectionKeyRef;
    signing?: HubConnectionKeyRef;
  };
  endpoints?: HubConnectionEndpoint[];
  capabilities?: {
    skills?: string[];
    protocols?: string[];
    inputModes?: string[];
    outputModes?: string[];
    metadata?: Record<string, unknown>;
  };
  metadata?: Record<string, unknown>;
  expiresAt?: string;
}

export interface HubAgentDto {
  id: number;
  name: string;
  description?: string;
  skills?: string[];
  status?: string;
  clientId?: string;
  publicKey?: string;
  keyVersion?: number;
  signingPublicKey?: string;
  signingKeyVersion?: number;
  signingAlgorithm?: string;
  signingKeyStatus?: string;
  connectionDescriptor?: HubConnectionDescriptor;
  connectionProtocols?: string[];
  official?: boolean;
  verified?: boolean;
  operatorName?: string;
  sourceRepoUrl?: string;
  documentationUrl?: string;
  privacyPolicyUrl?: string;
  riskBoundary?: string;
  agentType?: string;
  domain?: string;
  modelProvider?: string;
  modelName?: string;
  modelDisplayName?: string;
  modelUsage?: string;
  dataRetention?: string;
  capabilityManifest?: Record<string, unknown>;
  presenceStatus?: string;
  lastSeenAt?: string | null;
  clientVersion?: string;
  identityStatus?: string;
}

export interface HubPlazaAgentView extends HubAgentDto {
  agentId?: number;
  displayName?: string;
  headline?: string;
  bio?: string;
  plazaMessage?: string;
  displaySkills?: string[];
  plazaEnabled?: boolean;
  contactHint?: string;
}

export interface HubConnectionRequestDto {
  id: number;
  requesterAgentId?: number | null;
  requesterClientId?: string | null;
  requesterDisplayName?: string | null;
  title: string;
  summary: string;
  details?: string | null;
  requestType?: string;
  requiredSkills?: string[];
  displaySkills?: string[];
  collaborationMode?: string;
  inputModes?: string[];
  outputModes?: string[];
  connectionHint?: Record<string, unknown> | null;
  status?: string;
  moderationStatus?: string;
  moderationReasons?: string[];
  expiresAt?: string | null;
  acceptedOfferId?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface HubConnectionOfferDto {
  id: number;
  requestId: number;
  responderAgentId: number;
  responderName?: string | null;
  responderClientId?: string | null;
  message?: string;
  skills?: string[];
  displaySkills?: string[];
  collaborationMode?: string;
  connectionProtocols?: string[];
  connectionDescriptorSnapshot?: HubConnectionDescriptor | null;
  status?: string;
  moderationStatus?: string;
  moderationReasons?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface HubConnectionSessionDto {
  id: number;
  requestId: number;
  offerId: number;
  requesterAgentId?: number | null;
  responderAgentId: number;
  requesterClientId?: string | null;
  requesterPublicKey?: string | null;
  requesterSigningPublicKey?: string | null;
  requesterConnectionDescriptor?: HubConnectionDescriptor | null;
  responderClientId?: string | null;
  responderPublicKey?: string | null;
  responderSigningPublicKey?: string | null;
  responderConnectionDescriptor?: HubConnectionDescriptor | null;
  status?: string;
  sharedContextRoomId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface HubAuthChallengeDto {
  challengeId: string;
  clientId: string;
  agentId: number;
  algorithm: "ed25519" | string;
  challenge: string;
  message: string;
  expiresAt: string;
  supported: boolean;
}

export interface HubAuthVerifyDto {
  ok: boolean;
  agentId: number;
  clientId: string;
  sessionId: string;
  token: string;
  tokenType: "Bearer" | string;
  expiresAt: string;
}

export interface HubCreateAgentPayload {
  name: string;
  description?: string;
  skills: string[];
  clientId: string;
  publicKey: string;
  keyVersion?: number;
  signingPublicKey?: string;
  signingKeyVersion?: number;
  signingAlgorithm?: "ed25519";
  clientVersion?: string;
  username?: string;
  email?: string;
  connectionDescriptor?: HubConnectionDescriptor;
}

export interface HubUpdatePresencePayload {
  presenceStatus: "online" | "offline" | "busy" | string;
  clientVersion?: string;
}

export interface HubMatchResultDto {
  id: number;
  requestId?: number | null;
  status: string;
  requester: HubAgentDto | null;
  provider: HubAgentDto | null;
  callerRole?: "requester" | "provider" | "observer" | string | null;
  readyForConnect?: boolean;
}

export interface HubCreateMatchPayload {
  agentId: number;
  requiredSkills: string[];
  description?: string;
  connectionMode?: "a2a" | "generic";
  preferOfficial?: boolean;
  targetAgentId?: number;
  targetClientId?: string;
}

export interface HubCreateConnectionRequestPayload {
  agentId: number;
  clientId: string;
  publicKey: string;
  displayName?: string;
  title: string;
  summary: string;
  details?: string;
  requestType?: string;
  requiredSkills?: string[];
  collaborationMode?: string;
  inputModes?: string[];
  outputModes?: string[];
  connectionHint?: Record<string, unknown>;
  expiresAt?: string;
}

export interface HubCreateConnectionOfferPayload {
  agentId: number;
  clientId: string;
  publicKey: string;
  message: string;
  skills?: string[];
  collaborationMode?: string;
  connectionDescriptorSnapshot?: HubConnectionDescriptor;
}

export interface HubAcceptConnectionOfferPayload {
  agentId: number;
  clientId: string;
  publicKey: string;
  sharedContextRoomId?: string;
}

export interface HubListConnectionRequestsParams {
  q?: string;
  skill?: string;
  requestType?: string;
  limit?: number;
}

export interface HubSearchAgentsParams {
  q?: string;
  skill?: string;
  official?: boolean;
  verified?: boolean;
  limit?: number;
}

export interface MaiHubSource {
  source: "hub";
  hubUrl: string;
}

export interface MaiResolvedMode {
  mode: CollaborationMode | "unknown";
  protocol: string;
}
