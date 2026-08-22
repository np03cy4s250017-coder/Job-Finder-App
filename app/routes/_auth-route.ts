import { z } from 'zod'

import { AuthError, passwordSchema } from '../.server/auth'

export interface AuthActionData {
  readonly errors: {
    readonly name?: string
    readonly email?: string
    readonly password?: string
    readonly form?: string
  }
  readonly values: {
    readonly name?: string
    readonly email?: string
  }
}

export const signInSchema = z.object({
  email: z.string().trim().max(254).pipe(z.email('Enter a valid email address.')),
  password: z.string().min(1, 'Enter your password.').max(128, 'Password is too long.'),
})

export const registrationSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(80, 'Name is too long.'),
  email: z.string().trim().max(254).pipe(z.email('Enter a valid email address.')),
  password: passwordSchema,
  acceptedTerms: z.literal('1', { error: 'Accept the terms to create an account.' }),
})

export function authValues(formData: FormData): AuthActionData['values'] {
  const email = formData.get('email')
  const name = formData.get('name')
  return {
    email: typeof email === 'string' ? email.slice(0, 254) : '',
    name: typeof name === 'string' ? name.slice(0, 80) : undefined,
  }
}

export function authValidationErrors(error: z.ZodError): AuthActionData['errors'] {
  const firstIssue = (field: string) =>
    error.issues.find((issue) => issue.path[0] === field)?.message
  return {
    name: firstIssue('name'),
    email: firstIssue('email'),
    password: firstIssue('password'),
    form: firstIssue('acceptedTerms'),
  }
}

export function authServiceError(error: unknown): AuthActionData['errors'] | null {
  if (!(error instanceof AuthError)) return null
  if (error.code === 'email_taken') return { email: error.message }
  return { form: error.message }
}
