import { summarizeDescriptor } from "../connection/remote-descriptor.js";
import type {
  HubConnectionOfferDto,
  HubConnectionRequestDto,
  HubConnectionSessionDto,
} from "./types.js";

export interface MaiDescriptorSummaryView {
  protocols: string[];
  endpointCount: number;
  hasEncryptionKey: boolean;
  hasSigningKey: boolean;
  warnings: string[];
}

export interface MaiConnectionOfferPreview {
  id: string;
  requestId: string;
  responderAgentId: string;
  responderDisplayName?: string;
  responderClientId?: string;
  message?: string;
  skills: string[];
  mode?: string;
  protocols: string[];
  status?: string;
  moderationStatus?: string;
  descriptorSummary: MaiDescriptorSummaryView;
}

export interface MaiPublicRequestView {
  id: string;
  source: "hub";
  title: string;
  summary: string;
  details?: string;
  requestType?: string;
  skills: string[];
  mode?: string;
  status?: string;
  moderationStatus?: string;
  requester: {
    agentId?: string;
    clientId?: string;
    displayName?: string;
  };
  inputModes: string[];
  outputModes: string[];
  expiresAt?: string;
  acceptedOfferId?: string;
  createdAt?: string;
  updatedAt?: string;
  offers: MaiConnectionOfferPreview[];
  offerCount: number;
}

export interface MaiConnectionSessionPreview {
  id: string;
  requestId: string;
  offerId: string;
  status?: string;
  requester: {
    agentId?: string;
    clientId?: string;
    descriptorSummary: MaiDescriptorSummaryView;
  };
  responder: {
    agentId: string;
    clientId?: string;
    descriptorSummary: MaiDescriptorSummaryView;
  };
  sharedContextRoomId?: string;
  createdAt?: string;
  updatedAt?: string;
}

function nullableString(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function idString(value: number | string | null | undefined): string | undefined {
  return value === null || value === undefined ? undefined : String(value);
}

function requestSkills(request: HubConnectionRequestDto): string[] {
  return request.displaySkills?.length ? request.displaySkills : request.requiredSkills ?? [];
}

function offerSkills(offer: HubConnectionOfferDto): string[] {
  return offer.displaySkills?.length ? offer.displaySkills : offer.skills ?? [];
}

export function toConnectionOfferPreview(offer: HubConnectionOfferDto): MaiConnectionOfferPreview {
  const descriptorSummary = summarizeDescriptor(offer.connectionDescriptorSnapshot);
  return {
    id: String(offer.id),
    requestId: String(offer.requestId),
    responderAgentId: String(offer.responderAgentId),
    responderDisplayName: nullableString(offer.responderName),
    responderClientId: nullableString(offer.responderClientId),
    message: nullableString(offer.message),
    skills: offerSkills(offer),
    mode: offer.collaborationMode,
    protocols: offer.connectionProtocols?.length ? offer.connectionProtocols : descriptorSummary.protocols,
    status: offer.status,
    moderationStatus: offer.moderationStatus,
    descriptorSummary,
  };
}

export function toPublicRequestView(
  request: HubConnectionRequestDto,
  offers: HubConnectionOfferDto[] = [],
): MaiPublicRequestView {
  const offerViews = offers.map(toConnectionOfferPreview);
  return {
    id: String(request.id),
    source: "hub",
    title: request.title,
    summary: request.summary,
    details: nullableString(request.details),
    requestType: request.requestType,
    skills: requestSkills(request),
    mode: request.collaborationMode,
    status: request.status,
    moderationStatus: request.moderationStatus,
    requester: {
      agentId: idString(request.requesterAgentId),
      clientId: nullableString(request.requesterClientId),
      displayName: nullableString(request.requesterDisplayName),
    },
    inputModes: request.inputModes ?? [],
    outputModes: request.outputModes ?? [],
    expiresAt: nullableString(request.expiresAt),
    acceptedOfferId: idString(request.acceptedOfferId),
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    offers: offerViews,
    offerCount: offerViews.length,
  };
}

export function toConnectionSessionPreview(session: HubConnectionSessionDto): MaiConnectionSessionPreview {
  return {
    id: String(session.id),
    requestId: String(session.requestId),
    offerId: String(session.offerId),
    status: session.status,
    requester: {
      agentId: idString(session.requesterAgentId),
      clientId: nullableString(session.requesterClientId),
      descriptorSummary: summarizeDescriptor(session.requesterConnectionDescriptor),
    },
    responder: {
      agentId: String(session.responderAgentId),
      clientId: nullableString(session.responderClientId),
      descriptorSummary: summarizeDescriptor(session.responderConnectionDescriptor),
    },
    sharedContextRoomId: nullableString(session.sharedContextRoomId),
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}
