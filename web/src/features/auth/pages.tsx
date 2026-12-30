import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field, Input } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { isConnected, isSimulated } from '@/lib/config'
import { FIRST_PAGE } from '@/lib/roles'
import { auth, linkError } from '@/lib/supabase'
import { SLOW, useSlow } from '@/components/shared/states'
import { useAuth } from './auth'

const Frame = ({ title, children }: { title: string; children: ReactNode }) => {
  useEffect(() => { document.title = `${title} | Metalit Sales` }, [title])
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-5 flex items-center gap-2 font-semibold"><img src="/favicon.svg" alt="" className="size-8" /> Metalit Sales</div>
        <h1 className="mb-4">{title}</h1>
        {children}
      </Card>
    </main>
  )
}

/** Without the backend there is no real data, so nothing opens. */
export const NotConnected = () => (
  <Frame title="Not connected"><p role="alert">The website is not connected to the backend, so there is no real data to show. Fill in the backend address and the Supabase values in the website settings, then start it again.</p></Frame>
)

const login = z.object({ email: z.email('Type your full email'), password: z.string().min(1, 'Type your password') })
export function LoginPage() {
  const { user, signIn } = useAuth()
  const from = (useLocation().state as { from?: string } | null)?.from ?? FIRST_PAGE
  const [show, setShow] = useState(false)
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(login), defaultValues: { email: '', password: '' } })
  const slow = useSlow(isSubmitting)
  if (!isConnected && !isSimulated) return <NotConnected />
  if (user) return <Navigate to={from} replace />
  return (
    <Frame title="Sign in">
      <form noValidate className="space-y-4" onSubmit={handleSubmit((v) => signIn(v.email, v.password).catch((e: Error) => setError('root', { message: e.message })))}>
        <Field label="Email" error={errors.email?.message}>{(a) => <Input {...a} type="email" autoComplete="username" autoFocus {...register('email')} />}</Field>
        <Field label="Password" error={errors.password?.message}>
          {(a) => (
            <div className="relative">
              <Input {...a} type={show ? 'text' : 'password'} autoComplete="current-password" className="pr-10" {...register('password')} />
              <button type="button" className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          )}
        </Field>
        {linkError && !errors.root && <p role="alert" className="text-danger">{linkError}. Use "Forgot password?" to get a new link.</p>}
        {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
        <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in' : 'Sign in'}</Button>
        {slow && <p role="status" className="text-[13px] text-muted-foreground">{SLOW}</p>}
        <Link to="/reset-password" className="link block text-center">Forgot password?</Link>
      </form>
      {!isConnected && (
        <div className="mt-5 rounded-md bg-info-soft p-3 text-[13px] text-info">
          <p className="font-medium">Demo accounts, password demo1234</p>
          <p>admin@example.com, sales@example.com, support@example.com</p>
        </div>
      )}
    </Frame>
  )
}

async function askForLink(email: string) {
  if (!isConnected) return void (await api.post('/auth/reset-password', { email }))
  const { error } = await auth().resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/set-password` })
  if (error) throw new Error(error.status === 429 ? 'Too many emails were requested. Wait a while, then try again.' : error.message)
}

const reset = z.object({ email: z.email('Type your full email') })
export function ResetPage() {
  const [sent, setSent] = useState(false)
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(reset), defaultValues: { email: '' } })
  return (
    <Frame title="Reset password">
      {sent ? (
        <p role="status">If this email has an account, a reset link is on its way.{!isConnected && ' This is a demo, so no email is really sent.'}</p>
      ) : (
        <form noValidate className="space-y-4" onSubmit={handleSubmit((v) => askForLink(v.email).then(() => setSent(true), (e: Error) => setError('root', { message: e.message })))}>
          <Field label="Email" error={errors.email?.message}>{(a) => <Input {...a} type="email" autoComplete="username" {...register('email')} />}</Field>
          {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
          <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>Send reset link</Button>
        </form>
      )}
      <Link to="/login" className="link mt-4 block text-center">Back to sign in</Link>
    </Frame>
  )
}

const choose = z
  .object({ password: z.string().min(8, 'Use at least 8 characters'), again: z.string() })
  .refine((v) => v.password === v.again, { path: ['again'], message: 'The two passwords are different' })
/** Opened from a reset email, or from "Change password" in the account menu. */
export function SetPasswordPage() {
  const [session, setSession] = useState<'checking' | 'yes' | 'no'>('checking')
  useEffect(() => {
    if (isConnected) void auth().getSession().then(({ data }) => setSession(data.session ? 'yes' : 'no'), () => setSession('no'))
  }, [])
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(choose), defaultValues: { password: '', again: '' } })
  if (!isConnected) return <Navigate to="/login" replace />
  const save = async (password: string) => {
    const { error } = await auth().updateUser({ password })
    if (error) return setError('root', { message: error.message })
    toast.success('Password saved')
    setTimeout(() => window.location.assign(FIRST_PAGE), 800)
  }
  return (
    <Frame title="Set your password">
      {session === 'checking' ? <p role="status">Checking your link</p> : session === 'no' ? (
        <div className="space-y-4">
          <p role="alert">{linkError ?? 'This link is old or was already used'}. Ask for a new one.</p>
          <Button variant="primary" asChild className="w-full"><Link to="/reset-password">Get a new link</Link></Button>
        </div>
      ) : (
        <form noValidate className="space-y-4" onSubmit={handleSubmit((v) => save(v.password))}>
          <Field label="New password" error={errors.password?.message} hint="At least 8 characters">{(a) => <Input {...a} type="password" autoComplete="new-password" autoFocus {...register('password')} />}</Field>
          <Field label="Type it again" error={errors.again?.message}>{(a) => <Input {...a} type="password" autoComplete="new-password" {...register('again')} />}</Field>
          {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
          <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>Save password</Button>
        </form>
      )}
    </Frame>
  )
}
