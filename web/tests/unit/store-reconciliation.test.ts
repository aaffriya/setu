import { afterEach, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'
import { browserRuntime, controlledFetch, device, FakeSocket, flush } from '../helpers/runtime'

let store: typeof import('../../src/lib/store') | undefined
afterEach(() => { store?.disconnect(); store = undefined })

async function setup() {
  const browser = browserRuntime()
  const transport = controlledFetch()
  store = await import('../../src/lib/store')
  store.devices.set([device(), device('other')])
  return { ...browser, ...transport, s: store }
}

test.each(['command', 'socket'] as const)('late hardware refresh preserves %s state but adopts server membership and labels', async source => {
  const { s, calls, reply } = await setup()
  const refresh = s.refresh(true)
  expect(calls[0].url).toBe('/api/devices?refresh=true')
  if (source === 'command') {
    const cmd = s.command('lamp', 'on')
    await flush()
    reply(1, device('lamp', { on: true, brightness: 70 }))
    expect(await cmd).toBe(true)
  } else {
    s.connect()
    FakeSocket.instances[0].open()
    FakeSocket.instances[0].message({ type: 'state_changed', device_id: 'lamp', state: device('lamp', { on: true, brightness: 70 }).state })
  }
  reply(0, [device('lamp', { on: false }, { name: 'Renamed' }), device('new')])
  await refresh
  expect(get(s.devices).map(d => d.id)).toEqual(['lamp', 'new'])
  expect(get(s.devices)[0]).toMatchObject({ name: 'Renamed', state: { on: true, brightness: 70 } })
})

test.each(['success', 'failure'] as const)('superseded refresh %s cannot change the newest view, status or toast', async outcome => {
  const { s, calls, reply, fail } = await setup()
  const old = s.refresh()
  const current = s.refresh()
  expect(calls[0].init.signal?.aborted).toBe(true)
  reply(1, [device('new')])
  await current
  if (outcome === 'success') reply(0, [device('old')])
  else fail(0)
  await old
  expect(get(s.devices).map(d => d.id)).toEqual(['new'])
  expect(get(s.connection)).toBe('online')
  expect(get(s.lastError)).toBe('')
})

test('commands serialize per device while separate devices proceed independently', async () => {
  const { s, calls, reply } = await setup()
  const first = s.command('lamp', 'set_brightness', 30)
  const second = s.command('lamp', 'set_brightness', 80)
  const other = s.command('other', 'on')
  await flush()
  expect(calls.map(c => [c.url, JSON.parse(c.init.body as string)])).toEqual([
    ['/api/devices/lamp/command', { action: 'set_brightness', value: 30 }],
    ['/api/devices/other/command', { action: 'on' }],
  ])
  reply(0, device('lamp', { brightness: 30 }))
  await first
  await flush()
  expect(get(s.devices)[0].state.brightness).toBe(80)
  expect(JSON.parse(calls[2].init.body as string)).toEqual({ action: 'set_brightness', value: 80 })
  reply(2, device('lamp', { brightness: 80 }))
  reply(1, device('other', { on: true }))
  expect(await Promise.all([second, other])).toEqual([true, true])
})

test('a failed command rolls back only its target and does not poison its queue', async () => {
  const { s, reply, fail } = await setup()
  const first = s.command('lamp', 'on')
  const other = s.command('other', 'on')
  await flush()
  reply(1, device('other', { on: true }))
  await other
  fail(0)
  expect(await first).toBe(false)
  expect(get(s.devices).map(d => d.state.on)).toEqual([false, true])
  const retry = s.command('lamp', 'on')
  await flush()
  reply(2, device('lamp', { on: true }))
  expect(await retry).toBe(true)
})

test('failed command never restores a snapshot older than a socket update', async () => {
  const { s, fail } = await setup()
  const pending = s.command('lamp', 'on')
  await flush()
  s.connect()
  FakeSocket.instances[0].message({ type: 'state_changed', device_id: 'lamp', state: device('lamp', { on: true, brightness: 91 }).state })
  fail(0)
  expect(await pending).toBe(false)
  expect(get(s.devices)[0].state).toMatchObject({ on: true, brightness: 91 })
})

test.each([200, 502])('single-device refresh (%i) keeps newer socket state', async status => {
  const { s, reply } = await setup()
  const pending = s.refreshDevice('lamp')
  s.connect()
  FakeSocket.instances[0].message({ type: 'state_changed', device_id: 'lamp', state: device('lamp', { brightness: 88 }).state })
  const stale = device('lamp', { brightness: 12 })
  reply(0, status === 200 ? stale : { error: 'poll failed', device: stale }, status)
  expect(await pending).toBe(status === 200)
  expect(get(s.devices)[0].state.brightness).toBe(88)
  expect(get(s.connection)).toBe('online')
})

test('network failure keeps a proven-live socket online, but a rejected token stops reconnecting', async () => {
  const { s, fail, reply } = await setup()
  s.connect()
  FakeSocket.instances[0].open()
  const first = s.refresh()
  fail(0)
  await first
  expect(get(s.connection)).toBe('online')
  const second = s.refresh()
  reply(1, { error: 'unauthorized' }, 401)
  await second
  expect(get(s.connection)).toBe('unauthorized')
  expect(FakeSocket.instances[0].close).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(FakeSocket.instances).toHaveLength(1)
})

test('unknown session stays permissive when its endpoint is unavailable', async () => {
  const { s, reply } = await setup()
  const pending = s.loadSession()
  reply(0, { error: 'not found' }, 404)
  await pending
  expect(get(s.session)).toBeNull()
})

test('account switch clears the pending cache while retaining browser preferences', async () => {
  const { s, storage } = await setup()
  s.rooms.set({ lamp: 'Study' })
  s.lastUpdated.set(123)
  s.forgetAccountState()
  await vi.advanceTimersByTimeAsync(1000)
  expect(get(s.devices)).toEqual([])
  expect(get(s.session)).toBeNull()
  expect(get(s.lastUpdated)).toBe(0)
  expect(storage.getItem('setu.devices')).toBeNull()
  expect(JSON.parse(storage.getItem('setu.rooms')!)).toEqual({ lamp: 'Study' })
})

test('old refresh and session responses cannot repopulate a signed-out account', async () => {
  const { s, storage, reply } = await setup()
  const list = s.refresh()
  const session = s.loadSession()
  s.forgetAccountState()
  ;(await import('../../src/lib/api')).setToken('next-account')
  reply(0, [device('private-old-device')])
  reply(1, { id: 'old-admin', role: 'admin', admin: true })
  await Promise.all([list, session])
  await vi.advanceTimersByTimeAsync(250)
  expect(get(s.devices)).toEqual([])
  expect(get(s.session)).toBeNull()
  expect(storage.getItem('setu.devices')).toBeNull()
})

test('queued commands from the previous account never run using the next token', async () => {
  const { s, storage, calls, reply } = await setup()
  const first = s.command('lamp', 'on')
  const queued = s.command('lamp', 'off')
  await flush()
  s.forgetAccountState()
  ;(await import('../../src/lib/api')).setToken('next-account')
  s.devices.set([device('lamp', { brightness: 99 })])
  const next = s.command('lamp', 'set_brightness', 99)
  await flush()
  expect(new Headers(calls[1].init.headers).get('Authorization')).toBe('Bearer next-account')
  reply(1, device('lamp', { brightness: 99 }))
  await next
  reply(0, device('lamp', { brightness: 1 }))
  await first
  await flush()
  // Resolve unexpected work too, so the failed regression leaves no promises.
  if (calls[2]) reply(2, device('lamp'))
  expect(await queued).toBe(false)
  expect(calls).toHaveLength(2)
  expect(get(s.devices)[0].state.brightness).toBe(99)
  expect(get(s.lastError)).toBe('')
})

test.each(['add', 'rename', 'remove', 'refresh'] as const)('old account %s response cannot change the next account', async operation => {
  const { s, calls, reply, storage } = await setup()
  const pending = operation === 'add'
    ? s.addDevice({ brand: 'test', driver: 'bulb', name: 'Old private lamp', mac: '02:00:00:00:00:01' }).catch(() => undefined)
    : operation === 'rename' ? s.renameDevice('lamp', { name: 'Old private name' })
    : operation === 'remove' ? s.removeDevice('lamp') : s.refreshDevice('lamp')
  s.forgetAccountState(); (await import('../../src/lib/api')).setToken('next')
  s.rooms.set({ lamp: 'Keep room' }); s.devices.set([device('lamp', { brightness: 99 }, { name: 'Next account lamp' })])
  if (operation === 'remove') calls[0].resolve(new Response(null, { status: 204 }))
  else reply(0, device('lamp', { brightness: 1 }, { name: 'Old private name' }))
  await pending
  expect(get(s.devices)).toHaveLength(1)
  expect(get(s.devices)[0]).toMatchObject({ name: 'Next account lamp', state: { brightness: 99 } })
  expect(get(s.rooms)).toEqual({ lamp: 'Keep room' })
})

test('newer session refresh wins after a permission change', async () => {
  const { s, reply } = await setup()
  const old = s.loadSession(), current = s.loadSession()
  reply(1, { role: 'read', devices: [] }); await current
  reply(0, { role: 'modify', devices: ['lamp'] }); await old
  expect(get(s.session)).toMatchObject({ role: 'read', devices: [] })
})
