import type { ReactNode } from 'react'

/** A yellow line that says why something does not work, or needs care. */
export const Notice = ({ children }: { children: ReactNode }) => <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-warning">{children}</p>
