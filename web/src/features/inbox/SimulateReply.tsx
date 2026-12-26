import { FlaskConical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/menu'
import { api } from '@/lib/apiClient'
import { isSimulated } from '@/lib/config'
import { useAction } from '@/lib/hooks'

const kinds = [['human', 'Human reply'], ['auto_reply', 'Automatic reply'], ['delivery_failed', 'Email not delivered'], ['opt_out', 'Do not contact me']] as const

/** Development only. Plays the part of the hotel. */
export function SimulateReply({ recordId, conversationId, unmatched }: { recordId?: string; conversationId?: string; unmatched?: boolean }) {
  const send = useAction((kind: string) => api.post('/dev/simulate-reply', { kind, recordId, conversationId }), 'Reply received')
  if (!import.meta.env.DEV || !isSimulated) return null
  return (
    <Menu>
      <MenuTrigger asChild><Button className="border-dashed"><FlaskConical aria-hidden /> Simulate reply</Button></MenuTrigger>
      <MenuContent>
        <MenuLabel>Development only</MenuLabel>
        {(recordId || conversationId) && kinds.map(([k, l]) => <MenuItem key={k} onSelect={() => send.mutate(k)}>{l}</MenuItem>)}
        {unmatched && <MenuItem onSelect={() => send.mutate('unmatched')}>Message from an unknown sender</MenuItem>}
      </MenuContent>
    </Menu>
  )
}
