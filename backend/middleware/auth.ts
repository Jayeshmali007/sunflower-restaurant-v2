import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { eq, or } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { restaurantSettings, roles, users } from '../db/schema.ts';
import {
  DEFAULT_MANAGER_PERMISSIONS,
  type ManagerPermissions,
  type UserRole,
} from '../types.ts';

export type { UserRole, ManagerPermissions };

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');
export const OWNER_EMAIL = 'rajmali992232@gmail.com';

export function getJwtSecret(): string {
  const configured = process.env['JWT_SECRET']?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  const envSeed = [process.env['SQL_PASSWORD'], process.env['SQL_DB_NAME'], process.env['SQL_HOST']]
    .filter(Boolean)
    .join(':');
  if (envSeed) {
    return crypto.createHash('sha256').update(`tadkatimes-jwt:${envSeed}`).digest('hex');
  }
  return EPHEMERAL_JWT_SECRET;
}

export interface AuthenticatedUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  role: UserRole;
  permissions: ManagerPermissions;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function allOwnerPermissions(): ManagerPermissions {
  return {
    canEditMenu: true,
    canEditCategories: true,
    canManageOrders: true,
    canManageReservations: true,
    canManageTables: true,
    canViewReports: true,
    canManageOffers: true,
    canEditSettings: true,
  };
}

export function parsePermissionsJson(raw: string | null | undefined, fallback: ManagerPermissions = DEFAULT_MANAGER_PERMISSIONS): ManagerPermissions {
  if (!raw || !raw.trim()) return { ...fallback };
  try {
    const parsed = JSON.parse(raw) as Partial<ManagerPermissions>;
    return {
      canEditMenu: typeof parsed.canEditMenu === 'boolean' ? parsed.canEditMenu : fallback.canEditMenu,
      canEditCategories: typeof parsed.canEditCategories === 'boolean' ? parsed.canEditCategories : fallback.canEditCategories,
      canManageOrders: typeof parsed.canManageOrders === 'boolean' ? parsed.canManageOrders : fallback.canManageOrders,
      canManageReservations: typeof parsed.canManageReservations === 'boolean' ? parsed.canManageReservations : fallback.canManageReservations,
      canManageTables: typeof parsed.canManageTables === 'boolean' ? parsed.canManageTables : fallback.canManageTables,
      canViewReports: typeof parsed.canViewReports === 'boolean' ? parsed.canViewReports : fallback.canViewReports,
      canManageOffers: typeof parsed.canManageOffers === 'boolean' ? parsed.canManageOffers : fallback.canManageOffers,
      canEditSettings: typeof parsed.canEditSettings === 'boolean' ? parsed.canEditSettings : fallback.canEditSettings,
    };
  } catch {
    return { ...fallback };
  }
}

export async function resolveUserPermissions(role: UserRole, rawUserPermissions?: string | null): Promise<ManagerPermissions> {
  if (role === 'owner') return allOwnerPermissions();
  if (role !== 'manager') {
    return {
      canEditMenu: false,
      canEditCategories: false,
      canManageOrders: false,
      canManageReservations: false,
      canManageTables: false,
      canViewReports: false,
      canManageOffers: false,
      canEditSettings: false,
    };
  }
  const [settingsRow] = await db.select({ defaultManagerPermissions: restaurantSettings.defaultManagerPermissions }).from(restaurantSettings).limit(1);
  const globalDefaults = parsePermissionsJson(settingsRow?.defaultManagerPermissions, DEFAULT_MANAGER_PERMISSIONS);
  return parsePermissionsJson(rawUserPermissions, globalDefaults);
}

export function signAppToken(user: AuthenticatedUser): string {
  return jwt.sign(
    {
      sub: String(user.id),
      uid: user.uid,
      email: user.email,
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: '7d' },
  );
}

async function resolveRoleId(roleName: UserRole): Promise<number | null> {
  const [roleRow] = await db.select().from(roles).where(eq(roles.name, roleName)).limit(1);
  return roleRow ? roleRow.id : null;
}

async function toAuthenticatedUser(row: typeof users.$inferSelect): Promise<AuthenticatedUser> {
  const role = (row.role as UserRole) || 'customer';
  const permissions = await resolveUserPermissions(role, row.permissions);
  return {
    id: row.id,
    uid: row.uid,
    name: row.name,
    email: row.email,
    phone: row.phone ?? '',
    address: row.address ?? '',
    role,
    permissions,
  };
}

export async function syncFirebaseUser(uid: string, email: string, name?: string): Promise<AuthenticatedUser> {
  try {
    const cleanEmail = email.toLowerCase().trim();
    const isDesignatedOwner = cleanEmail === OWNER_EMAIL;

    const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existingByUid[0]) {
      let row = existingByUid[0];
      if (isDesignatedOwner && row.role !== 'owner') {
        const ownerRoleId = await resolveRoleId('owner');
        const [promoted] = await db
          .update(users)
          .set({ role: 'owner', roleId: ownerRoleId })
          .where(eq(users.id, row.id))
          .returning();
        if (promoted) row = promoted;
      }
      return toAuthenticatedUser(row);
    }

    const existingByEmail = cleanEmail
      ? await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1)
      : [];

    if (existingByEmail[0]) {
      const targetRole: UserRole = isDesignatedOwner
        ? 'owner'
        : ((existingByEmail[0].role as UserRole) || 'customer');
      const roleId = await resolveRoleId(targetRole);
      const [updated] = await db
        .update(users)
        .set({
          uid,
          name: existingByEmail[0].name || name || 'Sunflower Guest',
          role: targetRole,
          roleId,
        })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      return toAuthenticatedUser(updated);
    }

    // First owner bootstrap: grant owner role to designated owner email or if no owner/manager exists yet
    const existingAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.role, 'owner'), eq(users.role, 'manager')))
      .limit(1);
    const assignedRole: UserRole = isDesignatedOwner || existingAdmins.length === 0 ? 'owner' : 'customer';
    const roleId = await resolveRoleId(assignedRole);

    const [inserted] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail || `${uid}@firebase.local`,
        name: name?.trim() || cleanEmail.split('@')[0] || 'Sunflower User',
        role: assignedRole,
        roleId,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: cleanEmail || `${uid}@firebase.local` },
      })
      .returning();

    return toAuthenticatedUser(inserted);
  } catch (error) {
    console.error('Failed to synchronize Firebase user:', error);
    throw new Error('Authentication synchronization failed.', { cause: error });
  }
}

export async function authenticateToken(token: string): Promise<AuthenticatedUser | null> {
  // 1. Try Firebase ID token verification first
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return await syncFirebaseUser(
      decoded.uid,
      decoded.email ?? `${decoded.uid}@firebase.local`,
      typeof decoded.name === 'string' ? decoded.name : undefined,
    );
  } catch {
    // Fall through to app-issued JWT check
  }

  // 2. Try app-issued JWT verification
  try {
    const payload = jwt.verify(token, getJwtSecret()) as { sub?: string; uid?: string };
    const userId = Number(payload.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      return null;
    }
    const [row] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!row) return null;
    return toAuthenticatedUser(row);
  } catch {
    return null;
  }
}

export const optionalAuth = async (req: AuthRequest, _res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      const user = await authenticateToken(token);
      if (user) req.authUser = user;
    }
  }
  next();
};

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }
  const user = await authenticateToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid token. Please sign in again.' });
    return;
  }
  req.authUser = user;
  next();
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({ error: `Access denied. Requires ${allowedRoles.join(' or ')} role.` });
      return;
    }
    next();
  };
};

export const requirePermission = (permissionKey: keyof ManagerPermissions) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.role === 'owner') {
      next();
      return;
    }
    if (req.authUser.role === 'manager' && req.authUser.permissions?.[permissionKey]) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Permission denied. The Restaurant Owner has restricted this action for your role.',
    });
  };
};
