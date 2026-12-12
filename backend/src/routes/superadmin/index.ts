import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import prisma from '../../utils/prisma.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { ValidationError, NotFoundError } from '../../middleware/errorHandler.js';
import { superAdminAuth, generateSupportSessionToken, generateOrganisationToken } from '../../middleware/auth.js';
import { createSupportKey } from '../../services/support/supportKeys.js';
import { findTestAccount, startTestAccount, suggestedTestAccountEmail, TEST_ACCOUNT_MAX_CREDITS } from '../../services/organisation/testAccount.js';
import { getEmailService } from '../../services/email/index.js';
import { projectEmailContext } from '../../services/email/context.js';
import { AI_JOB_LABELS, estimateCostUsd, type AiJob } from '../../services/ai/usageLog.js';
import { linkCustomersByHand, listAffiliateCustomers, MAX_CUSTOMERS_PER_REQUEST, unlinkCustomerAddedByHand } from '../../services/affiliate/customers.js';
import { progressOfOrganisations, progressStage } from '../../services/organisation/progress.js';
import { LAST_SEEN_SINCE } from '../../services/organisation/lastSeen.js';
import { cleanSignUpSource, SIGN_UP_SOURCE_SINCE } from '../../services/organisation/signUpSource.js';

const router = Router();

const DAY_MS = 24 * 60 * 60 * 1000;

/** An organisation as it may leave the server: without what only the server needs to know */
function withoutSecrets<T extends { passwordHash: string; passwordResetToken: string | null }>(organisation: T): Omit<T, 'passwordHash' | 'passwordResetToken'> {
  const { passwordHash: _hash, passwordResetToken: _token, ...visible } = organisation;
  return visible;
}

// All routes require super admin authentication
router.use(superAdminAuth);

/**
 * GET /api/super-admin/ai-usage?days=30
 * Claude token usage and estimated cost per AI job over the last N days
 */
router.get('/ai-usage', asyncHandler(async (req: Request, res: Response) => {
  const days = Math.min(365, Math.max(1, parseInt(String(req.query.days ?? '30'), 10) || 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const [groups, participants, first] = await Promise.all([
    prisma.aiUsage.groupBy({
      by: ['job', 'model'],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      _sum: { inputTokens: true, cacheWriteTokens: true, cacheReadTokens: true, outputTokens: true },
      _avg: { durationMs: true },
    }),
    prisma.aiUsage.findMany({
      where: { createdAt: { gte: since }, participantId: { not: null } },
      distinct: ['participantId'],
      select: { participantId: true },
    }),
    prisma.aiUsage.findFirst({ orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
  ]);

  type JobRow = {
    job: AiJob;
    label: string;
    calls: number;
    inputTokens: number;
    cacheWriteTokens: number;
    cacheReadTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    avgDurationMs: number | null;
  };
  const byJob = new Map<string, JobRow>();
  const unpricedModels = new Set<string>();
  for (const g of groups) {
    const tokens = {
      inputTokens: g._sum.inputTokens ?? 0,
      cacheWriteTokens: g._sum.cacheWriteTokens ?? 0,
      cacheReadTokens: g._sum.cacheReadTokens ?? 0,
      outputTokens: g._sum.outputTokens ?? 0,
    };
    const cost = estimateCostUsd(g.model, tokens);
    if (cost === null) unpricedModels.add(g.model);
    const row = byJob.get(g.job) ?? {
      job: g.job as AiJob,
      label: AI_JOB_LABELS[g.job as AiJob] ?? g.job,
      calls: 0,
      inputTokens: 0,
      cacheWriteTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      avgDurationMs: null,
    };
    const prevCalls = row.calls;
    row.calls += g._count._all;
    row.inputTokens += tokens.inputTokens;
    row.cacheWriteTokens += tokens.cacheWriteTokens;
    row.cacheReadTokens += tokens.cacheReadTokens;
    row.outputTokens += tokens.outputTokens;
    row.estimatedCostUsd += cost ?? 0;
    if (g._avg.durationMs != null) {
      row.avgDurationMs = Math.round(((row.avgDurationMs ?? 0) * prevCalls + g._avg.durationMs * g._count._all) / row.calls);
    }
    byJob.set(g.job, row);
  }

  const order: AiJob[] = ['EXTRACTION', 'CONSOLIDATION', 'REVIEW'];
  const jobs = [...byJob.values()].sort((a, b) => order.indexOf(a.job) - order.indexOf(b.job));
  const totalCost = jobs.reduce((s, j) => s + j.estimatedCostUsd, 0);

  res.json({
    days,
    since,
    loggingStartedAt: first?.createdAt ?? null,
    jobs: jobs.map((j) => ({ ...j, shareOfCost: totalCost > 0 ? j.estimatedCostUsd / totalCost : 0 })),
    total: {
      calls: jobs.reduce((s, j) => s + j.calls, 0),
      inputTokens: jobs.reduce((s, j) => s + j.inputTokens + j.cacheWriteTokens + j.cacheReadTokens, 0),
      outputTokens: jobs.reduce((s, j) => s + j.outputTokens, 0),
      estimatedCostUsd: totalCost,
    },
    participants: participants.length,
    costPerParticipantUsd: participants.length > 0 ? totalCost / participants.length : null,
    unpricedModels: [...unpricedModels],
  });
}));

/**
 * GET /api/super-admin/organisations
 * List all organisations with stats
 */
router.get('/organisations', asyncHandler(async (req: Request, res: Response) => {
  const organisations = await prisma.organisation.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      _count: {
        // An organisation's own projects: its practice project (made-up participants) is none
        select: { projects: { where: { isPracticeProject: false } } },
      },
      // The affiliate this organisation is a customer of, if any
      customerLink: { select: { createdAt: true, addedBy: true, affiliate: { select: { name: true, affiliateCode: true } } } },
    },
  });

  // Calculate stats (the onboarding test account is listed, but not counted)
  const real = organisations.filter((org) => !org.isTestAccount);
  const totalOrganisations = real.length;
  const signedUpSince = (days: number) => real.filter((org) => org.createdAt.getTime() > Date.now() - days * DAY_MS).length;
  const totalProjects = real.reduce((sum: number, org: any) => sum + org._count.projects, 0);
  const totalCreditsOutstanding = real.reduce((sum: number, org: any) => sum + org.projectCredits, 0);

  // How far each organisation has come since signing up
  const progress = await progressOfOrganisations(organisations);

  res.json({
    organisations: organisations.map((org) => {
      const reached = progress.get(org.id)!;
      const { customerLink, ...own } = withoutSecrets(org);
      return {
        ...own,
        signUpSource: cleanSignUpSource(own.signUpSource),
        progress: { ...reached, stage: progressStage(reached) },
        cameVia: customerLink && {
          affiliateName: customerLink.affiliate.name,
          affiliateCode: customerLink.affiliate.affiliateCode,
          since: customerLink.createdAt,
          addedByHand: !!customerLink.addedBy,
        },
      };
    }),
    stats: {
      totalOrganisations,
      totalProjects,
      totalCreditsOutstanding,
      signedUpLast7Days: signedUpSince(7),
      signedUpLast30Days: signedUpSince(30),
    },
    // "Last active" has only been kept since this day: no moment means not back since
    lastSeenSince: LAST_SEEN_SINCE,
    // Where a sign-up came from is kept since this day
    signUpSourceSince: SIGN_UP_SOURCE_SINCE,
  });
}));

/**
 * GET /api/super-admin/organisations/:id
 * Get single organisation with full details including projects and participants
 */
/**
 * POST /api/super-admin/organisations/:id/support-session
 * Open the organisation's own dashboard as support (2 hours). Changes made there are
 * logged as "SUPPORT" in the participants' change logs.
 */
router.post('/organisations/:id/support-session', asyncHandler(async (req: Request, res: Response) => {
  const organisation = await prisma.organisation.findUnique({ where: { id: req.params.id } });
  if (!organisation) throw new NotFoundError('Organisation not found');
  const token = generateSupportSessionToken(organisation, req.superAdmin!);
  console.log(`[Support] ${req.superAdmin!.email} opened the dashboard of "${organisation.name}"`);
  res.json({ token, organisation: { id: organisation.id, name: organisation.name }, expiresInMinutes: 120 });
}));

/**
 * The onboarding test account: an organisation that starts from scratch on every start, to go
 * through the first-run experience without signing up again. It is created by the same code
 * as a real sign-up and opened with a normal organisation login.
 */
router.get('/test-account', asyncHandler(async (req: Request, res: Response) => {
  const account = await findTestAccount();
  res.json({
    suggestedEmail: account?.email ?? suggestedTestAccountEmail(req.superAdmin!.email),
    maxCredits: TEST_ACCOUNT_MAX_CREDITS,
    account: account && {
      id: account.id,
      name: account.name,
      email: account.email,
      createdAt: account.createdAt,
      projectCredits: account.projectCredits,
      projects: account.projects.length,
      participants: account.projects.reduce((sum, p) => sum + p._count.participants, 0),
    },
  });
}));

const startTestAccountSchema = z.object({
  email: z.string().email('Please enter a valid email address').optional(),
  credits: z.number().int().min(0).max(TEST_ACCOUNT_MAX_CREDITS).optional(),
  sendWelcomeEmail: z.boolean().optional(),
});

/**
 * POST /api/super-admin/test-account/start
 * Deletes the previous test account (projects, participants, files) and opens a fresh one
 */
router.post('/test-account/start', asyncHandler(async (req: Request, res: Response) => {
  const parsed = startTestAccountSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw new ValidationError(parsed.error.errors[0].message);

  const { credits = 0, sendWelcomeEmail = false } = parsed.data;
  const email = parsed.data.email ?? (await findTestAccount())?.email ?? suggestedTestAccountEmail(req.superAdmin!.email);
  const organisation = await startTestAccount({ email, credits });
  console.log(`[Test account] ${req.superAdmin!.email} started a fresh onboarding test account`);

  if (sendWelcomeEmail) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    getEmailService()
      .sendWelcome(organisation.email, organisation.name, `${frontendUrl}/org/dashboard`, organisation.contactFirstName)
      .catch((err) => console.error('[Email] Failed to send the test account welcome email:', err));
  }

  res.status(201).json({
    token: generateOrganisationToken(organisation),
    organisation: {
      id: organisation.id,
      name: organisation.name,
      email: organisation.email,
      projectCredits: organisation.projectCredits,
    },
  });
}));

/**
 * POST /api/super-admin/test-account/open
 * Sign in to the test account as it is now, without starting over (another browser, a later day)
 */
router.post('/test-account/open', asyncHandler(async (_req: Request, res: Response) => {
  const organisation = await findTestAccount();
  if (!organisation) throw new NotFoundError('There is no test account yet. Start one first.');
  res.json({
    token: generateOrganisationToken(organisation),
    organisation: {
      id: organisation.id,
      name: organisation.name,
      email: organisation.email,
      projectCredits: organisation.projectCredits,
    },
  });
}));

/**
 * Read-only support keys (24 hours) for looking into participants from outside the app,
 * e.g. by Claude while helping with support questions. The key is only shown once.
 */
router.get('/support-keys', asyncHandler(async (_req: Request, res: Response) => {
  const keys = await prisma.supportKey.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
  res.json({
    keys: keys.map((k) => ({
      id: k.id,
      label: k.label,
      createdAt: k.createdAt,
      expiresAt: k.expiresAt,
      revokedAt: k.revokedAt,
      lastUsedAt: k.lastUsedAt,
      useCount: k.useCount,
      active: !k.revokedAt && k.expiresAt > new Date(),
    })),
  });
}));

router.post('/support-keys', asyncHandler(async (req: Request, res: Response) => {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 100) : null;
  const { key, record } = await createSupportKey(label || null);
  console.log(`[Support] ${req.superAdmin!.email} created a support key (${record.id})`);
  res.status(201).json({ key, id: record.id, expiresAt: record.expiresAt });
}));

router.post('/support-keys/:id/revoke', asyncHandler(async (req: Request, res: Response) => {
  await prisma.supportKey.update({ where: { id: req.params.id }, data: { revokedAt: new Date() } });
  res.json({ success: true });
}));

router.get('/organisations/:id', asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const organisation = await prisma.organisation.findUnique({
    where: { id },
    include: {
      projects: {
        include: {
          participants: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              status: true,
              magicLinkToken: true,
              magicLinkActive: true,
              tokenExpiresAt: true,
              createdAt: true,
            },
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
      purchases: {
        orderBy: { createdAt: 'desc' },
      },
      _count: {
        select: { projects: { where: { isPracticeProject: false } } },
      },
    },
  });

  if (!organisation) {
    throw new NotFoundError('Organisation not found');
  }

  res.json({ organisation: withoutSecrets(organisation) });
}));

/**
 * POST /api/super-admin/organisations/:id/grant-credits
 * Manually grant credits to an organisation
 */
const grantCreditsSchema = z.object({
  credits: z.number().int().min(1).max(100),
  reason: z.string().optional(),
});

router.post('/organisations/:id/grant-credits', asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = grantCreditsSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }

  const { credits, reason } = result.data;

  const organisation = await prisma.organisation.findUnique({
    where: { id },
  });

  if (!organisation) {
    throw new NotFoundError('Organisation not found');
  }

  // Update credits and create purchase record
  const [updated, purchase] = await prisma.$transaction([
    prisma.organisation.update({
      where: { id },
      data: {
        projectCredits: { increment: credits },
      },
    }),
    prisma.purchase.create({
      data: {
        organisationId: id,
        type: 'MANUAL',
        amountCents: 0,
        currency: 'EUR',
        creditsGranted: credits,
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    }),
  ]);

  res.json({
    message: `Granted ${credits} credit(s) to ${organisation.name}`,
    organisation: withoutSecrets(updated),
    purchase,
  });
}));

/**
 * POST /api/super-admin/organisations/:id/toggle-active
 * Enable/disable an organisation
 */
router.post('/organisations/:id/toggle-active', asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const organisation = await prisma.organisation.findUnique({
    where: { id },
  });

  if (!organisation) {
    throw new NotFoundError('Organisation not found');
  }

  const updated = await prisma.organisation.update({
    where: { id },
    data: {
      isActive: !organisation.isActive,
    },
  });

  res.json({
    message: `Organisation ${updated.isActive ? 'activated' : 'deactivated'}`,
    organisation: withoutSecrets(updated),
  });
}));

/**
 * POST /api/super-admin/organisations/:id/grant-annual
 * Grant annual license to an organisation
 */
router.post('/organisations/:id/grant-annual', asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;

  const organisation = await prisma.organisation.findUnique({
    where: { id },
  });

  if (!organisation) {
    throw new NotFoundError('Organisation not found');
  }

  const now = new Date();
  const expiresAt = new Date(now);
  expiresAt.setFullYear(expiresAt.getFullYear() + 1);

  const [updated, purchase] = await prisma.$transaction([
    prisma.organisation.update({
      where: { id },
      data: {
        hasAnnualLicense: true,
        annualLicenseStartedAt: now,
        annualLicenseExpiresAt: expiresAt,
      },
    }),
    prisma.purchase.create({
      data: {
        organisationId: id,
        type: 'ANNUAL',
        amountCents: 0,
        currency: 'EUR',
        creditsGranted: 0,
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    }),
  ]);

  res.json({
    message: `Granted annual license to ${organisation.name}`,
    organisation: withoutSecrets(updated),
    purchase,
  });
}));

// =============================================================================
// NEW OPERATIONAL TOOLS
// =============================================================================

/**
 * PATCH /api/super-admin/organisations/:id
 * Force-update an organisation's email address (account recovery)
 */
const updateOrgSchema = z.object({
  email: z.string().email('Invalid email address'),
  reason: z.string().min(1, 'Reason is required'),
});

router.patch('/organisations/:id', asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const result = updateOrgSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }

  const { email, reason } = result.data;

  const organisation = await prisma.organisation.findUnique({ where: { id } });
  if (!organisation) {
    throw new NotFoundError('Organisation not found');
  }

  // Check email is not already in use by another org
  const existing = await prisma.organisation.findFirst({ where: { email, NOT: { id } } });
  if (existing) {
    throw new ValidationError('This email address is already used by another organisation');
  }

  const updated = await prisma.organisation.update({
    where: { id },
    data: { email },
  });

  console.log(`[SuperAdmin] Updated org ${id} (${organisation.name}) email from ${organisation.email} to ${email}. Reason: ${reason}`);

  res.json({
    message: `Organisation email updated to ${email}`,
    organisation: withoutSecrets(updated),
  });
}));

/**
 * POST /api/super-admin/participants/:participantId/force-reopen
 * Force-reopen any participant back to DRAFT (including PAID status)
 */
const forceReopenSchema = z.object({
  message: z.string().optional(),
});

router.post('/participants/:participantId/force-reopen', asyncHandler(async (req: Request, res: Response) => {
  const { participantId } = req.params;
  const result = forceReopenSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }

  const message = result.data.message || 'Your reimbursement has been reopened by the platform administrator. Please review and resubmit.';

  const participant = await prisma.participant.findUnique({
    where: { id: participantId },
    include: {
      reimbursementSummary: true,
      project: true,
    },
  });

  if (!participant) {
    throw new NotFoundError('Participant not found');
  }

  const previousStatus = participant.status;

  await prisma.$transaction([
    prisma.participant.update({
      where: { id: participantId },
      data: {
        status: 'DRAFT',
        reopenedAt: new Date(),
        reopenMessage: message,
        magicLinkActive: true,
        aiReviewStatus: 'NOT_STARTED',
      },
    }),
    ...(participant.reimbursementSummary ? [
      prisma.reimbursementSummary.update({
        where: { participantId },
        data: { adminApproved: false, aiCheckOk: false, paid: false },
      }),
    ] : []),
    prisma.aiReviewFinding.deleteMany({ where: { participantId } }),
    prisma.changeLogEntry.create({
      data: {
        participantId,
        userType: 'ADMIN',
        fieldName: 'status',
        previousValue: previousStatus,
        newValue: 'DRAFT (force-reopened by superadmin)',
      },
    }),
  ]);

  // Send reopen email
  try {
    const emailService = getEmailService();
    await emailService.sendReopenNotification(
      participant.email,
      participant.firstName,
      participant.project.name,
      message,
      await projectEmailContext(participant.project, participant.id)
    );
  } catch (err) {
    console.error('[SuperAdmin] Failed to send reopen notification:', err);
  }

  res.json({
    message: `Participant ${participant.firstName} ${participant.lastName} reopened from ${previousStatus} to DRAFT`,
    participantId,
    previousStatus,
  });
}));

/**
 * POST /api/super-admin/participants/:participantId/regenerate-token
 * Regenerate and reactivate a participant's magic link token
 */
const regenerateTokenSchema = z.object({
  sendEmail: z.boolean().optional().default(false),
});

router.post('/participants/:participantId/regenerate-token', asyncHandler(async (req: Request, res: Response) => {
  const { participantId } = req.params;
  const result = regenerateTokenSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }

  const { sendEmail } = result.data;

  const participant = await prisma.participant.findUnique({
    where: { id: participantId },
    include: { project: true },
  });

  if (!participant) {
    throw new NotFoundError('Participant not found');
  }

  const newToken = uuidv4();

  // Recalculate token expiry: 180 days from project end date (or from now if past end)
  const projectEndDate = participant.project.endDate ? new Date(participant.project.endDate) : new Date();
  const baseDate = projectEndDate > new Date() ? projectEndDate : new Date();
  const newExpiry = new Date(baseDate);
  newExpiry.setDate(newExpiry.getDate() + 180);

  await prisma.participant.update({
    where: { id: participantId },
    data: {
      magicLinkToken: newToken,
      magicLinkActive: true,
      tokenExpiresAt: newExpiry,
    },
  });

  await prisma.changeLogEntry.create({
    data: {
      participantId,
      userType: 'ADMIN',
      fieldName: 'magicLinkToken',
      previousValue: '(previous token)',
      newValue: '(regenerated by superadmin)',
    },
  });

  // Optionally send the magic link email
  if (sendEmail) {
    try {
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
      const magicLink = `${frontendUrl}/reimbursement?token=${newToken}`;
      const emailService = getEmailService();
      await emailService.sendMagicLink(
        participant.email,
        participant.firstName,
        participant.project.name,
        magicLink,
        await projectEmailContext(participant.project, participant.id)
      );
    } catch (err) {
      console.error('[SuperAdmin] Failed to send magic link email:', err);
    }
  }

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const magicLink = `${frontendUrl}/reimbursement?token=${newToken}`;

  res.json({
    message: `Magic link token regenerated for ${participant.firstName} ${participant.lastName}`,
    newToken,
    magicLink,
    tokenExpiresAt: newExpiry,
    emailSent: sendEmail,
  });
}));

/**
 * POST /api/super-admin/participants/:targetId/merge-from/:sourceId
 * Merge source participant into target participant (source is deleted, data moved to target)
 */
router.post('/participants/:targetId/merge-from/:sourceId', asyncHandler(async (req: Request, res: Response) => {
  const { targetId, sourceId } = req.params;

  if (targetId === sourceId) {
    throw new ValidationError('Cannot merge a participant with themselves');
  }

  const [target, source] = await Promise.all([
    prisma.participant.findUnique({
      where: { id: targetId },
      include: { project: { include: { organisation: true } } },
    }),
    prisma.participant.findUnique({
      where: { id: sourceId },
      include: { project: { include: { organisation: true } } },
    }),
  ]);

  if (!target) throw new NotFoundError('Target participant not found');
  if (!source) throw new NotFoundError('Source participant not found');

  // Verify both belong to the same organisation
  if (target.project.organisation.id !== source.project.organisation.id) {
    throw new ValidationError('Both participants must belong to the same organisation');
  }

  // Refuse to merge if either is PAID
  if (target.status === 'PAID' || source.status === 'PAID') {
    throw new ValidationError('Cannot merge participants with PAID status. Please force-reopen them first.');
  }

  await prisma.$transaction([
    // Move all related records from source to target
    prisma.document.updateMany({ where: { participantId: sourceId }, data: { participantId: targetId } }),
    prisma.travelItem.updateMany({ where: { participantId: sourceId }, data: { participantId: targetId } }),
    prisma.declarationOfTravel.updateMany({ where: { participantId: sourceId }, data: { participantId: targetId } }),
    prisma.declarationOnHonor.updateMany({ where: { participantId: sourceId }, data: { participantId: targetId } }),
    prisma.changeLogEntry.updateMany({ where: { participantId: sourceId }, data: { participantId: targetId } }),
    prisma.aiReviewFinding.updateMany({ where: { participantId: sourceId }, data: { participantId: targetId } }),
    // Delete source reimbursement summary (target's is kept)
    prisma.reimbursementSummary.deleteMany({ where: { participantId: sourceId } }),
    // Delete source participant
    prisma.participant.delete({ where: { id: sourceId } }),
    // Log the merge
    prisma.changeLogEntry.create({
      data: {
        participantId: targetId,
        userType: 'ADMIN',
        fieldName: 'merge',
        previousValue: `(standalone)`,
        newValue: `Merged from participant ${sourceId} (${source.email}) by superadmin`,
      },
    }),
  ]);

  res.json({
    message: `Participant ${source.firstName} ${source.lastName} (${source.email}) merged into ${target.firstName} ${target.lastName} (${target.email})`,
    targetId,
    sourceDeleted: sourceId,
  });
}));

/**
 * POST /api/super-admin/participants/:participantId/transfer-to-project
 * Transfer a participant to a different project within the same organisation
 */
const transferProjectSchema = z.object({
  targetProjectId: z.string().uuid('Invalid project ID'),
});

router.post('/participants/:participantId/transfer-to-project', asyncHandler(async (req: Request, res: Response) => {
  const { participantId } = req.params;
  const result = transferProjectSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }

  const { targetProjectId } = result.data;

  const participant = await prisma.participant.findUnique({
    where: { id: participantId },
    include: { project: { include: { organisation: true } } },
  });

  if (!participant) throw new NotFoundError('Participant not found');

  if (participant.projectId === targetProjectId) {
    throw new ValidationError('Participant is already in this project');
  }

  const targetProject = await prisma.project.findUnique({
    where: { id: targetProjectId },
    include: { organisation: true },
  });

  if (!targetProject) throw new NotFoundError('Target project not found');

  if (targetProject.organisation.id !== participant.project.organisation.id) {
    throw new ValidationError('Target project must belong to the same organisation');
  }

  // Check for email conflict in target project
  const emailConflict = await prisma.participant.findFirst({
    where: { projectId: targetProjectId, email: participant.email, NOT: { id: participantId } },
  });
  if (emailConflict) {
    throw new ValidationError(`A participant with email ${participant.email} already exists in the target project`);
  }

  // Recalculate token expiry based on new project end date
  const projectEndDate = targetProject.endDate ? new Date(targetProject.endDate) : new Date();
  const baseDate = projectEndDate > new Date() ? projectEndDate : new Date();
  const newExpiry = new Date(baseDate);
  newExpiry.setDate(newExpiry.getDate() + 180);

  await prisma.$transaction([
    prisma.participant.update({
      where: { id: participantId },
      data: {
        projectId: targetProjectId,
        tokenExpiresAt: newExpiry,
      },
    }),
    prisma.changeLogEntry.create({
      data: {
        participantId,
        userType: 'ADMIN',
        fieldName: 'projectId',
        previousValue: `${participant.project.name} (${participant.projectId})`,
        newValue: `${targetProject.name} (${targetProjectId}) — transferred by superadmin`,
      },
    }),
  ]);

  res.json({
    message: `Participant ${participant.firstName} ${participant.lastName} transferred from "${participant.project.name}" to "${targetProject.name}"`,
    participantId,
    fromProjectId: participant.projectId,
    toProjectId: targetProjectId,
    newTokenExpiresAt: newExpiry,
  });
}));

/**
 * POST /api/super-admin/projects/:projectId/recalculate-token-expiry
 * Recalculate all participant token expiry dates based on current project end date
 */
router.post('/projects/:projectId/recalculate-token-expiry', asyncHandler(async (req: Request, res: Response) => {
  const { projectId } = req.params;

  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) throw new NotFoundError('Project not found');

  const projectEndDate = project.endDate ? new Date(project.endDate) : new Date();
  const baseDate = projectEndDate > new Date() ? projectEndDate : new Date();
  const newExpiry = new Date(baseDate);
  newExpiry.setDate(newExpiry.getDate() + 180);

  const updated = await prisma.participant.updateMany({
    where: { projectId },
    data: { tokenExpiresAt: newExpiry },
  });

  res.json({
    message: `Updated token expiry for ${updated.count} participant(s) in "${project.name}"`,
    projectId,
    newTokenExpiresAt: newExpiry,
    participantsUpdated: updated.count,
  });
}));

/**
 * POST /api/super-admin/purchases/:purchaseId/refund
 * Mark a purchase as refunded and restore credits to the organisation
 */
const refundPurchaseSchema = z.object({
  reason: z.string().min(1, 'Reason is required'),
});

router.post('/purchases/:purchaseId/refund', asyncHandler(async (req: Request, res: Response) => {
  const { purchaseId } = req.params;
  const result = refundPurchaseSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError(result.error.errors[0].message);
  }

  const { reason } = result.data;

  const purchase = await prisma.purchase.findUnique({
    where: { id: purchaseId },
    include: { organisation: true },
  });

  if (!purchase) throw new NotFoundError('Purchase not found');

  if (purchase.status !== 'COMPLETED') {
    throw new ValidationError(`Cannot refund a purchase with status "${purchase.status}". Only COMPLETED purchases can be refunded.`);
  }

  const creditsToRestore = purchase.creditsGranted;

  const [updatedPurchase, updatedOrg] = await prisma.$transaction([
    prisma.purchase.update({
      where: { id: purchaseId },
      data: { status: 'REFUNDED' },
    }),
    // Only decrement credits if credits were actually granted
    ...(creditsToRestore > 0 ? [
      prisma.organisation.update({
        where: { id: purchase.organisationId },
        data: { projectCredits: { decrement: creditsToRestore } },
      }),
    ] : [
      prisma.organisation.findUnique({ where: { id: purchase.organisationId } }),
    ]),
  ]);

  console.log(`[SuperAdmin] Refunded purchase ${purchaseId} for org ${purchase.organisationId} (${purchase.organisation.name}). Credits restored: ${creditsToRestore}. Reason: ${reason}`);

  // Reverse any PENDING affiliate commission for this purchase (non-fatal)
  let commissionReversed = false;
  try {
    const commission = await prisma.affiliateCommission.findUnique({ where: { purchaseId } });
    if (commission?.status === 'PENDING') {
      await prisma.affiliateCommission.update({
        where: { id: commission.id },
        data: { status: 'REVERSED' },
      });
      commissionReversed = true;
      console.log(`[SuperAdmin] Reversed PENDING commission ${commission.id} for refunded purchase ${purchaseId}`);
    }
  } catch (commErr) {
    console.error('[SuperAdmin] Failed to reverse commission (non-fatal):', commErr);
  }

  res.json({
    message: `Purchase refunded. ${creditsToRestore > 0 ? `${creditsToRestore} credit(s) removed from organisation.` : 'No credits to restore.'}`,
    purchase: updatedPurchase,
    creditsRestored: creditsToRestore,
    commissionReversed,
  });
}));

// =============================================================================
// AFFILIATE MANAGEMENT
// =============================================================================

/**
 * GET /api/super-admin/affiliates
 * List all affiliate organisations with their stats
 */
router.get('/affiliates', asyncHandler(async (req: Request, res: Response) => {
  const affiliates = await prisma.organisation.findMany({
    where: { isAffiliate: true },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      email: true,
      affiliateCode: true,
      affiliateActive: true,
      commissionRate: true,
      createdAt: true,
      affiliateLinks: {
        select: {
          id: true,
          commissions: { where: { status: 'PENDING' }, select: { amountCents: true } },
        },
      },
      commissionsEarned: {
        where: { status: { not: 'REVERSED' } },
        select: { amountCents: true },
      },
    },
  });

  const result = affiliates.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    affiliateCode: a.affiliateCode,
    affiliateActive: a.affiliateActive,
    commissionRate: a.commissionRate,
    createdAt: a.createdAt,
    linkedCustomerCount: a.affiliateLinks.length,
    totalEarnedCents: a.commissionsEarned.reduce((s, c) => s + c.amountCents, 0),
    pendingBalanceCents: a.affiliateLinks.flatMap((l) => l.commissions).reduce((s, c) => s + c.amountCents, 0),
  }));

  res.json({ affiliates: result });
}));

/**
 * POST /api/super-admin/affiliates
 * Make an existing organisation an affiliate
 */
const createAffiliateSchema = z.object({
  organisationId: z.string().uuid(),
  affiliateCode: z.string().min(2).max(50).regex(/^[A-Z0-9_-]+$/i, 'Code must be alphanumeric (A-Z, 0-9, -, _)'),
  commissionRate: z.number().min(0.01).max(0.99),
});

router.post('/affiliates', asyncHandler(async (req: Request, res: Response) => {
  const result = createAffiliateSchema.safeParse(req.body);
  if (!result.success) throw new ValidationError(result.error.errors[0].message);

  const { organisationId, affiliateCode, commissionRate } = result.data;
  const normalizedCode = affiliateCode.toUpperCase();

  const org = await prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) throw new NotFoundError('Organisation not found');
  if (org.isAffiliate) throw new ValidationError('Organisation is already an affiliate');

  const codeConflict = await prisma.organisation.findFirst({ where: { affiliateCode: normalizedCode } });
  if (codeConflict) throw new ValidationError(`Affiliate code "${normalizedCode}" is already in use`);

  const updated = await prisma.organisation.update({
    where: { id: organisationId },
    data: { isAffiliate: true, affiliateCode: normalizedCode, affiliateActive: true, commissionRate },
  });

  console.log(`[SuperAdmin] Made org ${organisationId} (${org.name}) an affiliate with code ${normalizedCode}`);
  res.json({ message: `${org.name} is now an affiliate`, organisation: withoutSecrets(updated) });
}));

/**
 * PATCH /api/super-admin/affiliates/:orgId/toggle-active
 * Activate or deactivate an affiliate (existing links and commissions unaffected)
 */
router.patch('/affiliates/:orgId/toggle-active', asyncHandler(async (req: Request, res: Response) => {
  const { orgId } = req.params;
  const org = await prisma.organisation.findUnique({ where: { id: orgId } });
  if (!org) throw new NotFoundError('Organisation not found');
  if (!org.isAffiliate) throw new ValidationError('Organisation is not an affiliate');

  const updated = await prisma.organisation.update({
    where: { id: orgId },
    data: { affiliateActive: !org.affiliateActive },
  });

  res.json({
    message: `Affiliate ${updated.name} is now ${updated.affiliateActive ? 'active' : 'deactivated'}`,
    affiliateActive: updated.affiliateActive,
  });
}));

/**
 * GET /api/super-admin/affiliates/payout-requests
 * List all affiliates that have a pending balance > 0
 */
router.get('/affiliates/payout-requests', asyncHandler(async (req: Request, res: Response) => {
  const affiliates = await prisma.organisation.findMany({
    where: { isAffiliate: true },
    select: {
      id: true,
      name: true,
      email: true,
      affiliateCode: true,
      affiliateLinks: {
        select: { commissions: { where: { status: 'PENDING' }, select: { amountCents: true, id: true } } },
      },
    },
  });

  const withPending = affiliates
    .map((a) => ({
      id: a.id,
      name: a.name,
      email: a.email,
      affiliateCode: a.affiliateCode,
      pendingBalanceCents: a.affiliateLinks.flatMap((l) => l.commissions).reduce((s, c) => s + c.amountCents, 0),
    }))
    .filter((a) => a.pendingBalanceCents > 0)
    .sort((a, b) => b.pendingBalanceCents - a.pendingBalanceCents);

  res.json({ affiliates: withPending });
}));

/**
 * POST /api/super-admin/affiliates/:orgId/confirm-payout
 * Confirm a payout: mark all PENDING commissions as PAID and log the payout
 */
const confirmPayoutSchema = z.object({ notes: z.string().optional() });

router.post('/affiliates/:orgId/confirm-payout', asyncHandler(async (req: Request, res: Response) => {
  const { orgId } = req.params;
  const result = confirmPayoutSchema.safeParse(req.body);
  if (!result.success) throw new ValidationError(result.error.errors[0].message);

  const org = await prisma.organisation.findUnique({ where: { id: orgId } });
  if (!org || !org.isAffiliate) throw new NotFoundError('Affiliate not found');

  const links = await prisma.affiliateLink.findMany({
    where: { affiliateId: orgId },
    include: { commissions: { where: { status: 'PENDING' } } },
  });
  const pendingCommissions = links.flatMap((l) => l.commissions);

  if (pendingCommissions.length === 0) {
    throw new ValidationError('No pending commissions to pay out');
  }

  const totalCents = pendingCommissions.reduce((s, c) => s + c.amountCents, 0);
  const confirmedBy = req.superAdmin!.email;

  const payout = await prisma.$transaction(async (tx) => {
    const p = await tx.affiliatePayout.create({
      data: { affiliateId: orgId, amountCents: totalCents, confirmedBy, notes: result.data.notes },
    });
    await tx.affiliateCommission.updateMany({
      where: { id: { in: pendingCommissions.map((c) => c.id) } },
      data: { status: 'PAID', payoutId: p.id },
    });
    return p;
  });

  console.log(`[SuperAdmin] Confirmed payout ${payout.id} for affiliate ${org.name}: €${(totalCents / 100).toFixed(2)}`);
  res.json({ payout, commissionsUpdated: pendingCommissions.length, totalCents });
}));

/**
 * GET /api/super-admin/affiliates/:orgId/customers
 * The affiliate's customers, and the organisations that can still be added to it
 */
router.get('/affiliates/:orgId/customers', asyncHandler(async (req: Request, res: Response) => {
  res.json(await listAffiliateCustomers(req.params.orgId));
}));

/**
 * POST /api/super-admin/affiliates/:orgId/customers
 * Link organisations to the affiliate by hand (brought in without using the code).
 * Commission starts with their next purchase; earlier purchases earn nothing.
 */
const addAffiliateCustomersSchema = z.object({
  organisationIds: z.array(z.string().uuid()).min(1, 'Choose at least one organisation').max(MAX_CUSTOMERS_PER_REQUEST),
});

router.post('/affiliates/:orgId/customers', asyncHandler(async (req: Request, res: Response) => {
  const result = addAffiliateCustomersSchema.safeParse(req.body);
  if (!result.success) throw new ValidationError(result.error.errors[0].message);

  const { affiliate, added } = await linkCustomersByHand(req.params.orgId, result.data.organisationIds, req.superAdmin!.email);
  res.status(201).json({
    message: `${added.length} organisation${added.length === 1 ? '' : 's'} added to ${affiliate.name}. Commission starts with their next purchase.`,
    added,
  });
}));

/**
 * DELETE /api/super-admin/affiliates/:orgId/customers/:linkId
 * Undo a link made by hand, as long as it has not earned any commission
 */
router.delete('/affiliates/:orgId/customers/:linkId', asyncHandler(async (req: Request, res: Response) => {
  const { name } = await unlinkCustomerAddedByHand(req.params.orgId, req.params.linkId, req.superAdmin!.email);
  res.json({ message: `${name} is no longer linked to this affiliate` });
}));

export default router;
