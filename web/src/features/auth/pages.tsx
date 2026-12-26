import { zodResolver } from '@hookform/resolvers/zod'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation } from 'react-router'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Field, Input } from '@/components/ui/input'
import { api } from '@/lib/apiClient'
import { isSimulated } from '@/lib/config'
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

const login = z.object({ email: z.email('Type your full email'), password: z.string().min(1, 'Type your password') })
export function LoginPage() {
  const { user, signIn } = useAuth()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/'
  const [show, setShow] = useState(false)
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(login), defaultValues: { email: '', password: '' } })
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
        {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
        <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in' : 'Sign in'}</Button>
        <Link to="/reset-password" className="link block text-center">Forgot password?</Link>
      </form>
      {isSimulated && (
        <div className="mt-5 rounded-md bg-info-soft p-3 text-[13px] text-info">
          <p className="font-medium">Demo accounts, password demo1234</p>
          <p>admin@example.com, sales@example.com, support@example.com</p>
        </div>
      )}
    </Frame>
  )
}

const reset = z.object({ email: z.email('Type your full email') })
export function ResetPage() {
  const [sent, setSent] = useState(false)
  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(reset), defaultValues: { email: '' } })
  return (
    <Frame title="Reset password">
      {sent ? (
        <p role="status">If this email has an account, a reset link is on its way.{isSimulated && ' This is a demo, so no email is really sent.'}</p>
      ) : (
        <form noValidate className="space-y-4" onSubmit={handleSubmit((v) => api.post('/auth/reset-password', v).then(() => setSent(true), (e: Error) => setError('root', { message: e.message })))}>
          <Field label="Email" error={errors.email?.message}>{(a) => <Input {...a} type="email" autoComplete="username" {...register('email')} />}</Field>
          {errors.root && <p role="alert" className="text-danger">{errors.root.message}</p>}
          <Button type="submit" variant="primary" className="w-full" disabled={isSubmitting}>Send reset link</Button>
        </form>
      )}
      <Link to="/login" className="link mt-4 block text-center">Back to sign in</Link>
    </Frame>
  )
}
