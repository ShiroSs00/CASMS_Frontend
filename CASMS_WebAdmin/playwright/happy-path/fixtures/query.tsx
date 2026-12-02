import { useCallback, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useReadQuery } from '../../../src/shared/api/useReadQuery'
import { setSessionAccess } from '../../../src/shared/auth/session-access'
import { usePageActivation } from '../../../src/shared/lib/usePageActivation'
import { ApiError } from '../../../src/shared/api/client'

const pending: { resolve: (value: string) => void; reject: (error: Error) => void }[] = []
const actor = (userId: string) => setSessionAccess({ userId, status: 'ready', roles: ['CRUISE_MANAGER'], permissions: [], error: '' })
actor('actor-a')

function Fixture() {
  const [revision, setRevision] = useState(0)
  const [loaderVersion, setLoaderVersion] = useState(0)
  const [activations, setActivations] = useState(0)
  usePageActivation(() => setActivations(count => count + 1), true, 'STAFFING_')
  // Controlled promises exercise race handling without mocking business APIs.
  const load = useCallback(() => new Promise<string>((resolve, reject) => { void loaderVersion; pending.push({ resolve, reject }) }), [loaderVersion])
  const read = useReadQuery(`same-record:${revision}`, load, 'same-record')
  return <>
    <output aria-label="Data">{read.data ?? 'empty'}</output>
    <output aria-label="Freshness">{read.stale ? 'stale' : 'current'}</output>
    <output aria-label="Error">{read.error?.message ?? 'none'}</output>
    <output aria-label="Activations">{activations}</output>
    <button onClick={() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) }}>Activate tab</button>
    <button onClick={() => window.dispatchEvent(new CustomEvent('ocevie:domain-notification', { detail: { userId: 'actor-a', type: 'STAFFING_WORKFLOW' } }))}>Receive staffing notification</button>
    <button onClick={() => window.dispatchEvent(new CustomEvent('ocevie:domain-notification', { detail: { userId: 'actor-b', type: 'STAFFING_WORKFLOW' } }))}>Receive other account notification</button>
    <button onClick={() => window.dispatchEvent(new CustomEvent('ocevie:domain-notification', { detail: { userId: 'actor-a', type: 'BOOKING_CREATED' } }))}>Receive unrelated notification</button>
    <button onClick={read.retry}>Refresh</button>
    <button onClick={() => setRevision(value => value + 1)}>Advance revision</button>
    <button onClick={() => setLoaderVersion(value => value + 1)}>Change loader</button>
    <button onClick={() => pending.shift()?.resolve('first snapshot')}>Resolve oldest</button>
    <button onClick={() => pending.pop()?.resolve('latest snapshot')}>Resolve newest</button>
    <button onClick={() => pending.shift()?.reject(new Error('Refresh unavailable'))}>Reject</button>
    <button onClick={() => pending.shift()?.reject(new ApiError('Access denied', 403))}>Revoke access</button>
    <button onClick={() => actor('actor-b')}>Switch actor</button>
    <button disabled={read.stale || read.data === null}>Mutate</button>
  </>
}

createRoot(document.getElementById('root')!).render(<Fixture />)
