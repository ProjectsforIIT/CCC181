import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Link } from 'react-router'
import type { AppSupabaseClient } from '../../lib/supabase'
import { Button } from '../../components/ui/button'

const credentials = z.object({
  email: z.email('Enter a valid work email.'),
  password: z.string().min(1, 'Enter your password.'),
})

export function Login({ client }: { client: AppSupabaseClient | null }) {
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } =
    useForm<z.infer<typeof credentials>>({ resolver: zodResolver(credentials) })

  const signIn = handleSubmit(async (values) => {
    if (!client) return
    try {
      const { error } = await client.auth.signInWithPassword(values)
      if (error) setError('root', { message: 'Sign-in failed. Check your credentials and try again.' })
    } catch {
      setError('root', { message: 'Sign-in is temporarily unavailable. Try again.' })
    }
  })

  const fieldClass = 'mt-1 w-full rounded-md border border-line p-2.5 focus-visible:outline-2 focus-visible:outline-accent'

  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center px-5 py-10">
      <div className="rounded-xl border border-line bg-white p-6 sm:p-8">
        <p className="mb-2 text-sm font-semibold text-accent">JH Studios</p>
        <h1 className="mb-5 text-2xl font-semibold tracking-tight">Sign in to your workspace</h1>
        {!client && <p role="status" className="mb-5 text-sm text-muted">Sign-in is unavailable until Supabase is configured.</p>}
        <form onSubmit={signIn} noValidate>
          <fieldset disabled={!client || isSubmitting} className="space-y-4 disabled:opacity-70">
            <div>
              <label className="text-sm font-semibold" htmlFor="email">Work email</label>
              <input id="email" type="email" autoComplete="username" className={fieldClass}
                aria-invalid={!!errors.email} aria-describedby={errors.email ? 'email-error' : undefined} {...register('email')} />
              {errors.email && <p id="email-error" className="mt-1 text-sm text-red-800">{errors.email.message}</p>}
            </div>
            <div>
              <label className="text-sm font-semibold" htmlFor="password">Password</label>
              <input id="password" type="password" autoComplete="current-password" className={fieldClass}
                aria-invalid={!!errors.password} aria-describedby={errors.password ? 'password-error' : undefined} {...register('password')} />
              {errors.password && <p id="password-error" className="mt-1 text-sm text-red-800">{errors.password.message}</p>}
            </div>
            {errors.root && <p role="alert" className="text-sm text-red-800">{errors.root.message}</p>}
            <Button type="submit" className="w-full">{isSubmitting ? 'Signing in…' : 'Sign in'}</Button>
          </fieldset>
        </form>
        <p className="mt-5 text-sm text-muted">Staff access is by invitation.</p>
        {client && <Link to="/auth/forgot-password" className="mt-2 inline-block text-sm text-accent underline">Forgot password?</Link>}
      </div>
    </main>
  )
}
