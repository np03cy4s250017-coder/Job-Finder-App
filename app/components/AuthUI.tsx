import { BriefcaseBusiness, Eye, EyeOff, LockKeyhole, Mail, UserRound } from 'lucide-react'
import { useId, useState } from 'react'
import { Form, Link } from 'react-router'

export type AuthMode = 'sign-in' | 'register'

export interface AuthFormErrors {
  readonly name?: string
  readonly email?: string
  readonly password?: string
  readonly form?: string
}

export interface AuthFormViewProps {
  readonly mode: AuthMode
  readonly action?: string
  readonly pending?: boolean
  readonly errors?: AuthFormErrors
  readonly defaultEmail?: string
  readonly defaultName?: string
  readonly csrfToken?: string
}

function FieldError({ id, message }: { readonly id: string; readonly message?: string }) {
  return message ? <p id={id} className="field-error">{message}</p> : null
}

export function AuthFormView({
  mode,
  action,
  pending = false,
  errors = {},
  defaultEmail = '',
  defaultName = '',
  csrfToken,
}: AuthFormViewProps) {
  const id = useId()
  const [showPassword, setShowPassword] = useState(false)
  const registering = mode === 'register'

  return (
    <main id="main" className="auth-page" tabIndex={-1}>
      <Link className="app-brand auth-page__brand" to="/jobs" aria-label="DevJobs home">
        <span className="app-brand__mark"><BriefcaseBusiness size={22} aria-hidden="true" /></span>
        <span>DevJobs</span>
      </Link>
      <div className="auth-layout">
        <figure className="auth-visual">
          <img
            src="/devjobs-workspace.webp"
            alt="Technology professionals collaborating in a Kathmandu workspace"
          />
        </figure>
        <section className="auth-panel" aria-labelledby={`${id}-title`}>
        <div className="auth-panel__heading">
          <p className="eyebrow">{registering ? 'Start your job search' : 'Welcome back'}</p>
          <h1 id={`${id}-title`}>{registering ? 'Create your account' : 'Sign in to DevJobs'}</h1>
          <p>{registering ? 'Save jobs, apply securely, and track every application.' : 'Continue managing your applications and saved searches.'}</p>
        </div>

        {errors.form ? <p className="form-alert" role="alert">{errors.form}</p> : null}
        <Form className="auth-form" method="post" action={action}>
          {csrfToken ? <input type="hidden" name="csrf" value={csrfToken} /> : null}
          {registering ? (
            <div className="field">
              <label htmlFor={`${id}-name`}>Full name</label>
              <div className="input-icon">
                <UserRound size={19} aria-hidden="true" />
                <input
                  id={`${id}-name`}
                  name="name"
                  type="text"
                  autoComplete="name"
                  defaultValue={defaultName}
                  required
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? `${id}-name-error` : undefined}
                />
              </div>
              <FieldError id={`${id}-name-error`} message={errors.name} />
            </div>
          ) : null}

          <div className="field">
            <label htmlFor={`${id}-email`}>Email address</label>
            <div className="input-icon">
              <Mail size={19} aria-hidden="true" />
              <input
                id={`${id}-email`}
                name="email"
                type="email"
                autoComplete="email"
                defaultValue={defaultEmail}
                required
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? `${id}-email-error` : undefined}
              />
            </div>
            <FieldError id={`${id}-email-error`} message={errors.email} />
          </div>

          <div className="field">
            <label htmlFor={`${id}-password`}>Password</label>
            <div className="input-icon input-icon--action">
              <LockKeyhole size={19} aria-hidden="true" />
              <input
                id={`${id}-password`}
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={registering ? 'new-password' : 'current-password'}
                minLength={12}
                required
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? `${id}-password-error` : registering ? `${id}-password-help` : undefined}
              />
              <button
                className="input-action"
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
              </button>
            </div>
            {registering && !errors.password ? <p id={`${id}-password-help`} className="field-help">Use at least 12 characters.</p> : null}
            <FieldError id={`${id}-password-error`} message={errors.password} />
          </div>

          {registering ? (
            <label className="consent-control">
              <input type="checkbox" name="acceptedTerms" value="1" required />
              <span>I agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>.</span>
            </label>
          ) : null}

          <button className="button button--primary button--full" type="submit" disabled={pending}>
            {pending ? 'Please wait...' : registering ? 'Create account' : 'Sign in'}
          </button>
        </Form>

        <p className="auth-panel__switch">
          {registering ? 'Already have a candidate or employer account?' : 'New to DevJobs?'}{' '}
          <Link to={registering ? '/sign-in' : '/register'}>{registering ? 'Sign in' : 'Create an account'}</Link>
        </p>
        </section>
      </div>
    </main>
  )
}
