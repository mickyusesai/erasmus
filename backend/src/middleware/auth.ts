import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { UnauthorizedError, ForbiddenError, NotFoundError, asyncHandler } from './errorHandler.js';
import prisma from '../utils/prisma.js';
import { rememberSeen } from '../services/organisation/lastSeen.js';
import { Participant, Organisation, SuperAdmin } from '@prisma/client';

// JWT token payload types
export interface OrganisationTokenPayload {
  type: 'organisation';
  organisationId: string;
  email: string;
  /** Set when EasyReimburse support opened the organisation's dashboard from super-admin */
  support?: { adminEmail: string };
}

export interface SuperAdminTokenPayload {
  type: 'superadmin';
  adminId: string;
  email: string;
}

export type TokenPayload = OrganisationTokenPayload | SuperAdminTokenPayload;

// Extend Express Request type
declare global {
  namespace Express {
    interface Request {
      admin?: boolean;
      participant?: Participant;
      organisation?: Organisation;
      superAdmin?: SuperAdmin;
      tokenPayload?: TokenPayload;
    }
  }
}

// JWT secret from environment
const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable not set');
  }
  return secret;
};

// JWT token generation
export function generateOrganisationToken(organisation: Organisation): string {
  const payload: OrganisationTokenPayload = {
    type: 'organisation',
    organisationId: organisation.id,
    email: organisation.email,
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

/** A short support session in an organisation's dashboard, opened from super-admin */
export function generateSupportSessionToken(organisation: Organisation, admin: SuperAdmin): string {
  const payload: OrganisationTokenPayload = {
    type: 'organisation',
    organisationId: organisation.id,
    email: organisation.email,
    support: { adminEmail: admin.email },
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '2h' });
}

/** Who to write in the change log for organisation actions: the organisation, or support acting for it */
export function changeLogActor(req: Request): 'ORGANISATION' | 'SUPPORT' {
  return isSupportSession(req) ? 'SUPPORT' : 'ORGANISATION';
}

/** True when EasyReimburse support is looking along in an organisation's dashboard */
export function isSupportSession(req: Request): boolean {
  const payload = req.tokenPayload;
  return payload?.type === 'organisation' && !!payload.support;
}

/**
 * How long a super-admin login lasts in the browser it was made in. Long on purpose: the
 * overview is left open for weeks to follow who signs up. Signing out ends it at once.
 */
export const SUPER_ADMIN_SESSION = '30d';

export function generateSuperAdminToken(admin: SuperAdmin): string {
  const payload: SuperAdminTokenPayload = {
    type: 'superadmin',
    adminId: admin.id,
    email: admin.email,
  };
  return jwt.sign(payload, getJwtSecret(), { expiresIn: SUPER_ADMIN_SESSION });
}

// Verify and decode JWT token
export function verifyToken(token: string): TokenPayload {
  try {
    return jwt.verify(token, getJwtSecret()) as TokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }
}

/**
 * Admin authentication middleware
 * Uses a simple password from environment variables
 * In production, replace with proper session-based auth
 */
export function adminAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    throw new UnauthorizedError('No authorization header');
  }

  // Support Bearer token format
  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new UnauthorizedError('Invalid authorization format');
  }

  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminPassword) {
    console.error('ADMIN_PASSWORD environment variable not set');
    throw new UnauthorizedError('Server configuration error');
  }

  if (token !== adminPassword) {
    throw new UnauthorizedError('Invalid credentials');
  }

  req.admin = true;
  next();
}

/**
 * Participant authentication middleware
 * Validates magic link token from query parameter or header
 */
export const participantAuth = asyncHandler(async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const token = req.query.token as string || req.headers['x-magic-token'] as string;

  if (!token) {
    throw new UnauthorizedError('No magic link token provided');
  }

  const participant = await prisma.participant.findUnique({
    where: { magicLinkToken: token },
    include: {
      project: true,
    },
  });

  if (!participant) {
    throw new UnauthorizedError('Invalid magic link');
  }

  if (!participant.magicLinkActive) {
    throw new ForbiddenError('Magic link has been deactivated');
  }

  if (participant.tokenExpiresAt && participant.tokenExpiresAt < new Date()) {
    throw new ForbiddenError('This link has expired — please contact your organisation to get a new one.');
  }

  req.participant = participant;
  next();
});

/**
 * Ensure participant can only access their own data
 */
export function ensureOwnParticipant(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const participantId = req.params.participantId;

  if (!req.participant) {
    throw new UnauthorizedError('Not authenticated');
  }

  if (participantId && participantId !== req.participant.id) {
    throw new ForbiddenError('You can only access your own data');
  }

  next();
}

/**
 * Organisation authentication middleware
 * Validates JWT token from Authorization header
 */
export const organisationAuth = asyncHandler(async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    throw new UnauthorizedError('No authorization header');
  }

  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new UnauthorizedError('Invalid authorization format');
  }

  const payload = verifyToken(token);

  if (payload.type !== 'organisation') {
    throw new UnauthorizedError('Invalid token type');
  }

  const organisation = await prisma.organisation.findUnique({
    where: { id: payload.organisationId },
  });

  if (!organisation) {
    throw new UnauthorizedError('Organisation not found');
  }

  // Support may look into a deactivated organisation's dashboard
  if (!organisation.isActive && !payload.support) {
    throw new ForbiddenError('Organisation account is deactivated');
  }

  req.organisation = organisation;
  req.tokenPayload = payload;
  // When the organisation itself was last here (support looking along is not the organisation)
  if (!payload.support) rememberSeen(organisation);
  next();
});

/**
 * Super Admin authentication middleware
 * Validates JWT token from Authorization header
 */
export const superAdminAuth = asyncHandler(async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    throw new UnauthorizedError('No authorization header');
  }

  const [scheme, token] = authHeader.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new UnauthorizedError('Invalid authorization format');
  }

  const payload = verifyToken(token);

  if (payload.type !== 'superadmin') {
    throw new UnauthorizedError('Invalid token type');
  }

  const admin = await prisma.superAdmin.findUnique({
    where: { id: payload.adminId },
  });

  if (!admin) {
    throw new UnauthorizedError('Admin not found');
  }

  req.superAdmin = admin;
  req.tokenPayload = payload;
  next();
});

/**
 * Ensure organisation can only access their own projects: the project in the address
 * (`/projects/:id/...`) has to belong to the organisation that is signed in. Any other project
 * answers "not found", whether it exists or not.
 */
export const ensureOwnProject = asyncHandler(async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  if (!req.organisation) {
    throw new UnauthorizedError('Not authenticated as organisation');
  }

  const own = await prisma.project.findFirst({
    where: { id: req.params.id, organisationId: req.organisation.id },
    select: { id: true },
  });
  if (!own) {
    throw new NotFoundError('Project not found');
  }
  next();
});
