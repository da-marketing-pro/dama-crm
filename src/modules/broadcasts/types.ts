import {
  BroadcastChannel,
  BroadcastRecipientStatus,
  BroadcastStatus,
} from "@prisma/client";
import { BroadcastAudienceFilter } from "@/lib/broadcastUtils";

export interface EmailSignatureDTO {
  id: string;
  name: string;
  htmlContent: string;
  textContent: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BroadcastCampaignDTO {
  id: string;
  name: string;
  channel: BroadcastChannel;
  status: BroadcastStatus;
  subject: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  isHtmlMode: boolean;
  imageUrl: string | null;
  imageFileName: string | null;
  signatureId: string | null;
  signature: { id: string; name: string } | null;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  audienceFilter: BroadcastAudienceFilter;
  humanMode: boolean;
  minDelaySec: number;
  maxDelaySec: number;
  batchSize: number;
  batchPauseMin: number;
  dailyLimit: number;
  respectWorkHours: boolean;
  workHoursStart: number;
  workHoursEnd: number;
  checkWhatsappBeforeSend: boolean;
  sentTodayCount: number;
  sentTodayDate: string | null;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  lastError: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface BroadcastRecipientDTO {
  id: string;
  contactId: string | null;
  contactName: string;
  companyName: string | null;
  destination: string;
  status: BroadcastRecipientStatus;
  sentAt: string | null;
  error: string | null;
}

export interface BroadcastContactDTO {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  company: string | null;
  tags: string[];
  customFields: Record<string, unknown> | null;
  assignedToId: string | null;
  deals: { pipelineId: string; stageId: string }[];
}

export interface BroadcastPipelineDTO {
  id: string;
  name: string;
  stages: { id: string; name: string; color: string }[];
}

export interface BroadcastSmtpStatusDTO {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  fromEmail: string;
  fromName: string;
  enabled: boolean;
  hasPassword: boolean;
  envConfigured: boolean;
}

export interface BroadcastWhatsappStatusDTO {
  connected: boolean;
  instanceName: string | null;
  phoneNumber: string | null;
  status: string;
}
