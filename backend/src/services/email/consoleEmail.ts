import { EmailService, EmailOptions, EmailResult, ProjectEmailContext } from './types.js';

import { v4 as uuidv4 } from 'uuid';
import * as templates from './templates.js';
import { canNeverReceiveMail } from './reservedAddresses.js';
import { SUPPORT_EMAIL, SUPPORT_SENDER_NAME } from './support.js';
import { senderFor } from './sender.js';
import { keepSentEmail } from './sentLog.js';

/**
 * Console email service for development
 * Logs emails to the console instead of actually sending them
 */
export class ConsoleEmailService implements EmailService {
  async send(options: EmailOptions): Promise<EmailResult> {
    const result = await this.print(options);
    await keepSentEmail(options, result);
    return result;
  }

  private async print(options: EmailOptions): Promise<EmailResult> {
    // An example address (the made-up participants of the practice project): nothing to send
    if (canNeverReceiveMail(options.to)) {
      console.log(`[Email] Not sent: ${options.to} is an example address ("${options.subject}")`);
      return { success: true, messageId: 'not-sent-example-address' };
    }

    const messageId = uuidv4();

    console.log('\n' + '='.repeat(60));
    console.log('EMAIL (Console Mode - Not Actually Sent)');
    console.log('='.repeat(60));
    console.log(`Message ID: ${messageId}`);
    console.log(`To: ${options.to}`);
    if (options.fromName) console.log(`From: "${options.fromName}"`);
    if (options.replyTo) console.log(`Reply-To: ${options.replyTo}`);
    console.log(`Subject: ${options.subject}`);
    console.log('-'.repeat(60));
    console.log('TEXT CONTENT:');
    console.log(options.text);
    if (options.html) {
      console.log('-'.repeat(60));
      console.log('HTML CONTENT: [omitted in console mode]');
    }
    console.log('='.repeat(60) + '\n');

    return { success: true, messageId };
  }

  async sendMagicLink(to: string, participantName: string, projectName: string, magicLink: string, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.magicLinkSubject(projectName),
      text: templates.magicLinkText(participantName, projectName, magicLink, ctx),
      html: templates.magicLinkHtml(participantName, projectName, magicLink, ctx),
      ...senderFor(ctx, 'INVITATION'),
    });
  }

  async sendWelcome(to: string, organisationName: string, loginUrl: string, firstName?: string | null): Promise<EmailResult> {
    const details = { organisationName, firstName, loginUrl };
    return this.send({
      to,
      subject: templates.welcomeSubject(firstName),
      text: templates.welcomeText(details),
      html: templates.welcomeHtml(details),
      // From a person: a reply reaches Micky
      fromName: SUPPORT_SENDER_NAME,
      replyTo: SUPPORT_EMAIL,
    });
  }

  async sendOnboardingReminder(
    to: string,
    details: { organisationName: string; firstName?: string | null; loginUrl: string; where: string; button: string }
  ): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.onboardingReminderSubject(details.firstName),
      text: templates.onboardingReminderText(details),
      html: templates.onboardingReminderHtml(details),
      fromName: SUPPORT_SENDER_NAME,
      replyTo: SUPPORT_EMAIL,
    });
  }

  async sendPasswordReset(to: string, organisationName: string, resetLink: string): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.passwordResetSubject(),
      text: templates.passwordResetText(organisationName, resetLink),
      html: templates.passwordResetHtml(organisationName, resetLink),
    });
  }

  async sendSubmissionConfirmation(to: string, participantName: string, projectName: string, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.submissionConfirmationSubject(projectName),
      text: templates.submissionConfirmationText(participantName, projectName, ctx),
      html: templates.submissionConfirmationHtml(participantName, projectName, ctx),
      ...senderFor(ctx, 'SUBMITTED'),
    });
  }

  async sendReminder(to: string, participantName: string, projectName: string, magicLink: string, organisationName: string, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.reminderSubject(projectName),
      text: templates.reminderText(participantName, projectName, magicLink, organisationName, ctx),
      html: templates.reminderHtml(participantName, projectName, magicLink, organisationName, ctx),
      ...senderFor(ctx, 'REMINDER'),
    });
  }

  async sendApprovalNotification(to: string, participantName: string, projectName: string, amountEur: number, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.approvalSubject(projectName),
      text: templates.approvalText(participantName, projectName, amountEur, ctx),
      html: templates.approvalHtml(participantName, projectName, amountEur, ctx),
      ...senderFor(ctx, 'APPROVED'),
    });
  }

  async sendPaymentNotification(to: string, participantName: string, projectName: string, amountEur: number, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.paymentSubject(projectName),
      text: templates.paymentText(participantName, projectName, amountEur, ctx),
      html: templates.paymentHtml(participantName, projectName, amountEur, ctx),
      ...senderFor(ctx, 'PAID'),
    });
  }

  async sendReopenNotification(to: string, participantName: string, projectName: string, message: string, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.reopenSubject(projectName),
      text: templates.reopenText(participantName, projectName, message, ctx),
      html: templates.reopenHtml(participantName, projectName, message, ctx),
      ...senderFor(ctx, 'REOPENED', message),
    });
  }

  async sendBankDetailsChanged(
    to: string,
    participantName: string,
    projectName: string,
    details: { holderName: string | null; maskedAccount: string; bic: string | null },
    ctx?: ProjectEmailContext
  ): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.bankDetailsChangedSubject(projectName),
      text: templates.bankDetailsChangedText(participantName, projectName, details, ctx),
      html: templates.bankDetailsChangedHtml(participantName, projectName, details, ctx),
      ...senderFor(ctx, 'BANK_DETAILS_CHANGED'),
    });
  }

  async sendAnalysisComplete(to: string, participantName: string, projectName: string, magicLink: string, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.analysisCompleteSubject(projectName),
      text: templates.analysisCompleteText(participantName, projectName, magicLink, ctx),
      html: templates.analysisCompleteHtml(participantName, projectName, magicLink, ctx),
      ...senderFor(ctx, 'TRIPS_READY'),
    });
  }

  async sendProjectEnded(to: string, participantName: string, projectName: string, magicLink: string, ctx?: ProjectEmailContext): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.projectEndedSubject(projectName),
      text: templates.projectEndedText(participantName, projectName, magicLink, ctx),
      html: templates.projectEndedHtml(participantName, projectName, magicLink, ctx),
      ...senderFor(ctx, 'PROJECT_ENDED'),
    });
  }

  async sendGreenTravelExtra(
    to: string,
    participantName: string,
    projectName: string,
    amounts: { foodEur: number; accommodationEur: number; note: string | null; newTotalEur: number },
    magicLink: string,
    ctx?: ProjectEmailContext
  ): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.greenTravelExtraSubject(projectName, amounts),
      text: templates.greenTravelExtraText(participantName, projectName, amounts, magicLink, ctx),
      html: templates.greenTravelExtraHtml(participantName, projectName, amounts, magicLink, ctx),
      ...senderFor(ctx, 'GREEN_TRAVEL_EXTRA', amounts.note),
    });
  }

  async sendCreditPurchase(to: string, organisationName: string, credits: number, totalCredits: number, dashboardUrl: string, invoiceUrl?: string | null): Promise<EmailResult> {
    return this.send({
      to,
      subject: templates.creditPurchaseSubject(credits),
      text: templates.creditPurchaseText(organisationName, credits, totalCredits, dashboardUrl, invoiceUrl),
      html: templates.creditPurchaseHtml(organisationName, credits, totalCredits, dashboardUrl, invoiceUrl),
    });
  }
}
