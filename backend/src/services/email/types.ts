/**
 * Email service interface
 * Abstraction layer for email sending that can be implemented for different providers
 * (console logging, Postmark, SMTP, SendGrid, AWS SES, etc.)
 */

import type { ProjectEmailContext } from './context.js';

export type { ProjectEmailContext };

export interface EmailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Display name shown as the sender (the address stays the verified EMAIL_FROM) */
  fromName?: string;
  /** Where replies should go (e.g. the organisation's email) */
  replyTo?: string;
  /** An email to a participant: who it is for, what it is about and the organiser's own words in it. Kept in their history (sentLog.ts) */
  participantId?: string;
  kind?: string;
  message?: string | null;
}

export interface EmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface EmailService {
  /**
   * Send a raw email
   */
  send(options: EmailOptions): Promise<EmailResult>;

  /**
   * Send a magic link email to a participant
   */
  sendMagicLink(
    to: string,
    participantName: string,
    projectName: string,
    magicLink: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a welcome email to a newly registered organisation (from Micky; replies reach him)
   */
  sendWelcome(
    to: string,
    organisationName: string,
    loginUrl: string,
    firstName?: string | null
  ): Promise<EmailResult>;

  /**
   * The one reminder to an organisation that has not got going a few days after signing up
   */
  sendOnboardingReminder(
    to: string,
    details: { organisationName: string; firstName?: string | null; loginUrl: string; where: string; button: string }
  ): Promise<EmailResult>;

  /**
   * Send a password reset email to an organisation
   */
  sendPasswordReset(
    to: string,
    organisationName: string,
    resetLink: string
  ): Promise<EmailResult>;

  /**
   * Send a submission confirmation email to a participant
   */
  sendSubmissionConfirmation(
    to: string,
    participantName: string,
    projectName: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a reminder email to a participant who hasn't submitted yet
   */
  sendReminder(
    to: string,
    participantName: string,
    projectName: string,
    magicLink: string,
    organisationName: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a reimbursement approved notification to a participant
   */
  sendApprovalNotification(
    to: string,
    participantName: string,
    projectName: string,
    amountEur: number,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a payment confirmation notification to a participant
   */
  sendPaymentNotification(
    to: string,
    participantName: string,
    projectName: string,
    amountEur: number,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Tell a participant that the organisation changed their bank details
   */
  sendBankDetailsChanged(
    to: string,
    participantName: string,
    projectName: string,
    details: { holderName: string | null; maskedAccount: string; bic: string | null },
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a notification that reimbursement has been reopened
   */
  sendReopenNotification(
    to: string,
    participantName: string,
    projectName: string,
    message: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a notification that AI has finished analysing all documents
   * and the participant can now review and complete their reimbursement
   */
  sendAnalysisComplete(
    to: string,
    participantName: string,
    projectName: string,
    magicLink: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a notification that the project has ended and the participant
   * can now let AI build their trips and complete the reimbursement
   */
  sendProjectEnded(
    to: string,
    participantName: string,
    projectName: string,
    magicLink: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Notify a participant that the organisation added (or removed) a green
   * travel extra (food / accommodation) to their reimbursement
   */
  sendGreenTravelExtra(
    to: string,
    participantName: string,
    projectName: string,
    amounts: { foodEur: number; accommodationEur: number; note: string | null; newTotalEur: number },
    magicLink: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult>;

  /**
   * Send a credit purchase confirmation email to an organisation
   */
  sendCreditPurchase(
    to: string,
    organisationName: string,
    credits: number,
    totalCredits: number,
    dashboardUrl: string,
    invoiceUrl?: string | null
  ): Promise<EmailResult>;
}
