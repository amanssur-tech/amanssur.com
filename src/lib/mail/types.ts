// Shared types for the mail templates, contact API and queue pipeline.
import type { ContactReason } from "@/lib/contact/form-contract";
import type { Lang } from "../i18n";

// Form reasons used across email templates, API, and CRM mapping
export type Reason = ContactReason;

// Minimal payload we accept from the contact form (API layer)
export interface ContactFormSubmission {
  firstName: string;
  lastName: string;
  email: string;
  message: string;
  lang: Lang;
  reason?: Reason | undefined;
  subjectOther?: string | undefined; // free text if reason === 'other'
  company?: string | undefined;
  phone?: string | undefined;
  website?: string | undefined;
  ip?: string | undefined; // captured server-side
  ts?: string | undefined; // ISO timestamp at submission time
}

// Common return shape for any email template builder
export interface MailContent {
  subject: string;
  text: string;
  html: string;
}

// Queue item types for the Durable Object retry jobs.
export interface SubmissionDigest {
  ts: string;
  firstName: string;
  lastName: string;
  email: string;
  reason: string;
  subject: string;
  message: string;
  lang: string;
}

export interface SubmissionMeta {
  submissionId: string;
  digest: SubmissionDigest;
}

export interface QueuedNotification {
  type: "notification";
  queuedAt: string; // ISO timestamp when queued
  relay: Record<string, unknown>;
  submissionId?: string;
}

export interface QueuedAutoResponder {
  type: "autoresponder";
  queuedAt: string; // ISO timestamp when queued
  relay: Record<string, unknown>;
  submissionId?: string;
}

export type QueueItem = QueuedNotification | QueuedAutoResponder;

// Lightweight helper type for mail sending fns

// Options for sending a notification email to the site owner/admin
export interface NotificationMailOptions {
  firstName: string;
  lastName: string;
  email: string;
  message: string;
  lang: Lang;
  html: string;
  text: string;
  reason?: string | undefined;
  reasonLabel?: string | undefined;
  subjectEsc?: string | undefined;
  subject: string;
  submissionId?: string | undefined;
}

// Options for sending an auto-reply email to the user
export interface AutoReplyMailOptions {
  toEmail: string;
  subject: string;
  text: string;
  html: string;
  reason?: string | undefined;
  reasonLabel?: string | undefined; // same for consistency
  subjectEsc?: string | undefined; // same for consistency
  submissionId?: string | undefined;
}

export interface MailSendOptions {
  toEmail: string;
  subject: string;
  text: string;
  html: string;
}
