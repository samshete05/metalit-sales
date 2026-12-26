import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { Toaster } from 'sonner'
import { router } from './app/router'
import { AuthProvider } from './features/auth/auth'
import { ApiError } from './lib/apiClient'
import { isSimulated } from './lib/config'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      // Do not repeat a request that the server understood and refused.
      retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status >= 400 && e.status < 500),
    },
  },
})

async function start() {
  if (isSimulated) {
    const { worker } = await import('./mocks/browser')
    await worker.start({ onUnhandledRequest: 'bypass', quiet: true })
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RouterProvider router={router} />
          <Toaster position="bottom-right" closeButton toastOptions={{ style: { background: 'var(--card)', color: 'var(--foreground)', borderColor: 'var(--border)', borderRadius: 'var(--radius)' } }} />
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}
start().catch(() => {
  document.getElementById('root')!.textContent = 'The website could not start. Open it at http://localhost:5173 and reload the page.'
})
