import { hash, verify } from '@node-rs/argon2'
import { z } from 'zod'

export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Password is too long.')

const ARGON2_OPTIONS = Object.freeze({
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
})

export async function hashPassword(password: string): Promise<string> {
  return hash(passwordSchema.parse(password), ARGON2_OPTIONS)
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  if (password.length > 128) return false

  try {
    return await verify(passwordHash, password, ARGON2_OPTIONS)
  } catch {
    return false
  }
}
