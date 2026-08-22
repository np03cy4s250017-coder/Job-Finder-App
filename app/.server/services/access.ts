import { and, eq } from 'drizzle-orm'

import type { Database } from '../db/client'
import { companyMembers, users, type CompanyMemberRole } from '../db/schema'
import { ServiceError } from './errors'

export async function requireCandidate(db: Database, userId: string): Promise<void> {
  const rows = await db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1)
  if (rows[0]?.role !== 'candidate') {
    throw new ServiceError('forbidden', 'A candidate account is required.')
  }
}

export async function requireCompanyMember(
  db: Database,
  userId: string,
  companyId: string,
): Promise<CompanyMemberRole> {
  const rows = await db
    .select({ role: companyMembers.role })
    .from(companyMembers)
    .where(and(eq(companyMembers.userId, userId), eq(companyMembers.companyId, companyId)))
    .limit(1)
  const membership = rows[0]
  if (membership === undefined) {
    throw new ServiceError('forbidden', 'You do not have access to this company.')
  }
  return membership.role
}
