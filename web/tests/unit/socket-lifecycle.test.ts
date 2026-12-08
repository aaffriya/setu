import { afterEach, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'
import { browserRuntime, controlledFetch, device, FakeSocket, flush } from '../helpers/runtime'

let store: typeof import('../../src/lib/store') | undefined
afterEach(() => { store?.disconnect(); store = undefined })
async function setup() {
  const runtime = browserRuntime()
  const transport = controlledFetch()
  store = await import('../../src/lib/store')
  store.devices.set([device()])
  return { ...runtime, ...transport, s: store }
}

test('connect deduplicates sockets and late handlers cannot replace the current connection', async () => {
  const { s } = await setup()
  s.connect(); s.connect()
  expect(FakeSocket.instances).toHaveLength(1)
  const old = FakeSocket.instances[0]
  old.open()
  s.disconnect(); s.connect()
  const current = FakeSocket.instances[1]; current.open()
  old.message({ type: 'state_changed', device_id: 'lamp', state: device('lamp', { brightness: 99 }).state })
  old.onclose?.(); old.onopen?.(); old.onerror?.()
  expect(get(s.devices)[0].state.brightness).toBe(20)
  expect(get(s.connection)).toBe('online')
  expect(current.close).not.toHaveBeenCalled()
})

test('reconnect backs off from one second to its cap and disconnect cancels it', async () => {
  const { s } = await setup()
  s.connect()
  for (const delay of [1000, 2000, 4000, 8000, 15000, 15000]) {
    const count = FakeSocket.instances.length
    FakeSocket.instances.at(-1)!.close()
    await vi.advanceTimersByTimeAsync(delay - 1)
    expect(FakeSocket.instances).toHaveLength(count)
    await vi.advanceTimersByTimeAsync(1)
    expect(FakeSocket.instances).toHaveLength(count + 1)
  }
  FakeSocket.instances.at(-1)!.close()
  s.disconnect()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(FakeSocket.instances).toHaveLength(7)
})

test('inventory event bursts keep one trailing list/session refresh', async () => {
  const { s, calls, reply } = await setup()
  s.connect(); const socket = FakeSocket.instances[0]; socket.open()
  socket.message({ type: 'inventory_changed' })
  for (let n = 0; n < 20; n++) socket.message({ type: 'inventory_changed' })
  expect(calls.map(c => c.url)).toEqual(['/api/devices', '/api/session'])
  reply(0, [device('intermediate')]); reply(1, { role: 'read' }); await flush()
  expect(calls.map(c => c.url)).toEqual(['/api/devices', '/api/session', '/api/devices', '/api/session'])
  reply(2, [device('final')]); reply(3, { role: 'modify' }); await flush()
  expect(calls).toHaveLength(4)
  expect(get(s.devices).map(d => d.id)).toEqual(['final'])
  expect(get(s.session)?.role).toBe('modify')
})

test('a new account inventory event is not blocked by an old account request or its cleanup', async () => {
  const { s, storage, calls, reply } = await setup()
  s.connect(); FakeSocket.instances[0].open()
  FakeSocket.instances[0].message({ type: 'inventory_changed' })
  s.disconnect(); s.forgetAccountState(); (await import('../../src/lib/api')).setToken('next-account')
  s.connect(); const next = FakeSocket.instances[1]; next.open()
  next.message({ type: 'inventory_changed' })
  expect(calls.map(c => c.url)).toEqual(['/api/devices', '/api/session', '/api/devices', '/api/session'])
  reply(0, [device('previous')]); reply(1, { admin: true }); await flush()
  // Old finally must not unlock the new request; its burst still coalesces.
  next.message({ type: 'inventory_changed' })
  expect(calls).toHaveLength(4)
  reply(2, [device('next')]); reply(3, { admin: false }); await flush()
  expect(calls).toHaveLength(6)
  reply(4, [device('next')]); reply(5, { admin: false }); await flush()
  expect(get(s.devices).map(d => d.id)).toEqual(['next'])
})

test('resume replaces a half-open socket and reads the list while hardware refresh runs separately', async () => {
  const { s, calls, reply } = await setup()
  s.connect(); const old = FakeSocket.instances[0]; old.open()
  s.resume()
  expect(old.close).toHaveBeenCalledOnce()
  expect(FakeSocket.instances).toHaveLength(2)
  expect(calls.map(c => c.url)).toEqual(['/api/devices?refresh=background', '/api/session'])
  const current = FakeSocket.instances[1]; current.open()
  current.message({ type: 'snapshot', device_id: 'new', state: device('new', { brightness: 88 }).state })
  reply(0, [device('new')]); reply(1, { role: 'read' }); await flush()
  expect(get(s.devices)[0]).toMatchObject({ id: 'new', state: { brightness: 88 } })
  expect(get(s.lastError)).toBe('')
})

test('suspending cancels the old list deadline without a toast and resume uses a fresh request', async () => {
  const { s, calls, fail, reply } = await setup()
  s.connect()
  const old = s.refresh(true)
  s.suspend()
  expect(calls[0].init.signal?.aborted).toBe(true)
  expect(FakeSocket.instances[0].close).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(8000)
  fail(0)
  expect(await old).toBe(false)
  expect(get(s.lastError)).toBe('')

  s.resume()
  expect(calls[1].url).toBe('/api/devices?refresh=background')
  reply(1, [device('resumed')]); reply(2, { role: 'read' }); await flush()
  expect(get(s.devices)[0].id).toBe('resumed')
  expect(get(s.connection)).toBe('online')
})

test('cache writes coalesce and pagehide flushes the latest device state immediately', async () => {
  const { s, storage, window } = await setup()
  const writes = vi.spyOn(storage, 'setItem')
  s.devices.set([device('lamp', { brightness: 30 })])
  s.devices.set([device('lamp', { brightness: 40 })])
  await vi.advanceTimersByTimeAsync(249)
  expect(writes).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('pagehide'))
  expect(writes).toHaveBeenCalledTimes(1)
  expect(JSON.parse(storage.getItem('setu.devices')!)[0].state.brightness).toBe(40)
  await vi.advanceTimersByTimeAsync(1)
  expect(writes).toHaveBeenCalledTimes(1)
})

test('a stalled session releases one pending inventory refresh and the queue settles', async () => {
  const { s, calls, reply } = await setup()
  s.connect()
  const socket = FakeSocket.instances[0]
  socket.open()
  socket.message({ type: 'inventory_changed' })
  socket.message({ type: 'inventory_changed' })
  const session = calls[1]
  session.init.signal!.addEventListener('abort', () => session.reject(new Error('aborted')))
  reply(0, [device()])
  await vi.advanceTimersByTimeAsync(8000)
  expect(calls.map(call => call.url)).toEqual(['/api/devices', '/api/session', '/api/devices', '/api/session'])
  reply(2, [device('latest')])
  reply(3, { role: 'read' })
  await vi.advanceTimersByTimeAsync(30000)
  expect(get(s.devices)[0].id).toBe('latest')
  expect(calls).toHaveLength(4)
  expect(FakeSocket.instances).toHaveLength(1)
})
