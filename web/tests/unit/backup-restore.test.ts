import { expect, test, vi } from 'vitest'
import { browserRuntime, controlledFetch, device, flush } from '../helpers/runtime'
import type { AutomationRule, AutomationState } from '../../src/lib/api'
import type { SetuBackup } from '../../src/lib/backup'

function backup(sections: SetuBackup['sections']): SetuBackup {
  return { format: 'setu-backup', version: 1, created_at: '2026-09-01', sections }
}
function rule(id: string, actions: AutomationRule['actions']): AutomationRule {
  return { id, name: id, enabled: true, trigger: { type: 'schedule', schedule: { time: '12:00', weekdays: [1], utc_offset_minutes: 330 } }, actions }
}
const empty: AutomationState = { version: 1, revision: 7, paused: false, items: [] }

test('restore uses new inventory and current revision, and disables missing capabilities transitively', async () => {
  const { storage } = browserRuntime({ 'setu.rooms': '{"old":"Study"}', 'setu.token': 'keep-token' })
  const { calls, reply } = controlledFetch()
  const { restoreBackup } = await import('../../src/lib/backup')
  const input = backup({ devices: [{ brand: 'test', driver: 'lamp', name: 'Lamp', mac: '02:00:00:00:00:01' }], rooms: { lamp: 'Room' }, automations: { ...empty, revision: 900, items: [
    rule('outer', [{ device_id: '', action: 'run_automation', automation_id: 'inner' }]),
    rule('inner', [{ device_id: 'lamp', action: 'set_volume', value: 40 }]),
    rule('valid', [{ device_id: 'lamp', action: 'on' }]),
  ] } })
  const original = structuredClone(input)
  const restore = restoreBackup(input, [device('lamp', {}, { capabilities: ['volume'] })])
  expect(calls[0].url).toBe('/api/devices')
  expect(calls[0].init.method).toBe('PUT')
  reply(0, []); await flush()
  expect(calls[1].url).toBe('/api/devices')
  reply(1, [device('lamp')]); await flush()
  expect(calls[2].url).toBe('/api/automations')
  reply(2, { ...empty, presence: false }); await flush()
  const saved = JSON.parse(calls[3].init.body as string)
  expect(saved.revision).toBe(7)
  expect(saved.items.map((item: AutomationRule) => [item.id, item.enabled])).toEqual([['outer', false], ['inner', false], ['valid', true]])
  reply(3, { ...saved, generated_tokens: {} }); await restore
  expect(storage.getItem('setu.token')).toBe('keep-token')
  expect(storage.getItem('setu.rooms')).toBe('{"lamp":"Room"}')
  expect(input).toEqual(original)
})

test.each(['device save', 'device read', 'automation read', 'automation save'] as const)('restore failure at %s preserves the correct local and backend boundary', async stage => {
  const { storage } = browserRuntime({ 'setu.rooms': '{"old":"Study"}', 'setu.theme': 'dark' })
  const { calls, reply } = controlledFetch()
  const { restoreBackup } = await import('../../src/lib/backup')
  const beforeRooms = storage.getItem('setu.rooms')
  const restore = expect(restoreBackup(backup({ devices: [], rooms: { lamp: 'New' }, appearance: { theme: 'light', order: [], expanded: {} }, automations: empty }), [])).rejects.toThrow('rejected')
  const stages = ['device save', 'device read', 'automation read', 'automation save']
  const replies = [[], [device()], empty, empty]
  for (let i = 0; i <= stages.indexOf(stage); i++) {
    reply(i, stages[i] === stage ? { error: 'rejected' } : replies[i], stages[i] === stage ? 502 : 200)
    await flush()
  }
  await restore
  expect(storage.getItem('setu.rooms')).toBe(beforeRooms)
  expect(storage.getItem('setu.theme')).toBe('dark')
  // Successful device replacement is not rolled back after later failures.
  expect(calls.filter(call => call.url === '/api/devices' && call.init.method === 'PUT')).toHaveLength(1)
  expect(calls).toHaveLength(stages.indexOf(stage) + 1)
})

test('partial local write failure rolls earlier keys back and never saves automations', async () => {
  const { storage } = browserRuntime({ 'setu.rooms': '{"old":"Study"}', 'setu.theme': 'dark' })
  const { calls, reply } = controlledFetch()
  const { restoreBackup } = await import('../../src/lib/backup')
  const before = new Map(storage.values)
  const write = storage.setItem.bind(storage)
  vi.spyOn(storage, 'setItem').mockImplementationOnce(write).mockImplementationOnce(() => { throw new Error('quota') }).mockImplementation(write)
  const pending = expect(restoreBackup(backup({ rooms: { lamp: 'New' }, appearance: { theme: 'light', order: [], expanded: {} }, automations: empty }), [device()])).rejects.toThrow('Browser storage is unavailable or full.')
  reply(0, empty); await pending
  expect(storage.values).toEqual(before)
  expect(calls).toHaveLength(1)
})

test('legacy device backup upgrades driver/model without changing its source object', async () => {
  browserRuntime()
  const { calls, reply } = controlledFetch()
  const { restoreBackup, validateBackup } = await import('../../src/lib/backup')
  const input = validateBackup(backup({ devices: [{ brand: 'Samsung', model: 'tizen', series: 'AU7700', name: 'TV', mac: '02:00:00:00:00:01' } as never] }))
  const original = structuredClone(input)
  const pending = restoreBackup(input, [])
  expect(JSON.parse(calls[0].init.body as string)).toEqual({ version: 2, items: [{ brand: 'Samsung', driver: 'tizen', model: 'AU7700', name: 'TV', mac: '02:00:00:00:00:01' }] })
  reply(0, []); await flush(); reply(1, []); await pending
  expect(input).toEqual(original)
})

test('oversized backup is rejected before reading file text', async () => {
  browserRuntime()
  const { readBackup, BACKUP_LIMIT } = await import('../../src/lib/backup')
  const text = vi.fn()
  await expect(readBackup({ size: BACKUP_LIMIT + 1, text } as unknown as File)).rejects.toThrow('256 KB')
  expect(text).not.toHaveBeenCalled()
})
