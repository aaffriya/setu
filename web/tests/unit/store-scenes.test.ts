import { afterEach, expect, test } from 'vitest'
import { get } from 'svelte/store'
import { browserRuntime, controlledFetch, device, flush } from '../helpers/runtime'
import type { Device, CommandAction } from '../../src/lib/api'

let store: typeof import('../../src/lib/store') | undefined
afterEach(() => { store?.disconnect(); store = undefined })
async function setup(devices: Device[] = [device()]) {
  browserRuntime()
  const transport = controlledFetch()
  store = await import('../../src/lib/store')
  store.devices.set(devices)
  return { ...transport, s: store }
}

test.each([
  ['set_brightness', 60, { on: true, brightness: 60 }],
  ['set_color', { r: 4, g: 5, b: 6 }, { color_temp: 0, scene: 0, color: { r: 4, g: 5, b: 6 } }],
  ['set_color_temp', 2700, { on: true, scene: 0, color_temp: 2700 }],
  ['set_scene', 9, { on: true, scene: 9, color_temp: 0 }],
  ['set_speed', 3, { on: true, speed: 3 }],
  ['set_sleep', true, { sleep: true }],
  ['set_light', true, { light: true, on: false }],
  ['set_timer', 0, { timer_hours: 0, timer_elapsed_mins: 0 }],
  ['set_volume', 39, { volume: 39 }],
  ['mute', undefined, { muted: true }],
] as const)('optimistic %s predicts only its intended state', async (action, value, expected) => {
  const initial = device('lamp', { scene: 12, color_temp: 4000, timer_elapsed_mins: 27 })
  const { s, reply } = await setup([initial])
  const command = s.command('lamp', action as CommandAction, value)
  expect(get(s.devices)[0].state).toMatchObject(expected)
  expect(initial.state).toMatchObject({ scene: 12, color_temp: 4000, timer_elapsed_mins: 27 })
  await flush()
  reply(0, device('lamp', { brightness: 73 }))
  await command
  expect(get(s.devices)[0].state.brightness).toBe(73)
})

test('dimming an independent fan lamp never predicts motor power', async () => {
  const { s, reply } = await setup([device('fan', {}, { capabilities: ['switch', 'speed', 'brightness', 'scene'] })])
  const pending = s.command('fan', 'set_brightness', 80)
  expect(get(s.devices)[0].state).toMatchObject({ on: false, brightness: 80 })
  await flush(); reply(0, device('fan', { brightness: 80 })); await pending
})

test.each([true, false])('scene favorite respects catalog brightness lock (%s), including old saved brightness', async locked => {
  const lamp = device('lamp', {}, { scenes: [{ id: 12, name: 'Warm', dynamic: false, brightness_locked: locked }] })
  const { s, calls, reply } = await setup([lamp])
  const pending = s.applyFavorite('lamp', { id: 'saved', kind: 'scene', value: 12, label: 'Warm', brightness: 55 })
  await flush()
  expect(JSON.parse(calls[0].init.body as string)).toEqual(locked ? { action: 'set_scene', value: 12 } : { action: 'set_brightness', value: 55 })
  reply(0, lamp); await flush()
  if (!locked) { expect(JSON.parse(calls[1].init.body as string)).toEqual({ action: 'set_scene', value: 12 }); reply(1, lamp) }
  await pending
  expect(calls).toHaveLength(locked ? 1 : 2)
})

test.each(['scene', 'color_temp'] as const)('favorite %s stops when its first command fails', async kind => {
  const { s, calls, reply } = await setup()
  const pending = s.applyFavorite('lamp', { id: 'saved', kind, value: kind === 'scene' ? 9 : 2700, label: 'Saved', brightness: 55 })
  await flush(); reply(0, { error: 'device refused' }, 502); await pending
  expect(calls).toHaveLength(1)
  expect(get(s.lastError)).toBe('device refused')
})

test.each([
  ['white scene', device('lamp', { on: true, scene: 9, color_temp: 2700, brightness: 40 }, { scenes: [{ id: 9, name: 'Night', dynamic: false, brightness_locked: true }] }), [{ action: 'on' }, { action: 'set_scene', value: 9 }]],
  ['unlocked scene', device('lamp', { on: true, scene: 9, color_temp: 2700, brightness: 40 }), [{ action: 'on' }, { action: 'set_brightness', value: 40 }, { action: 'set_scene', value: 9 }]],
  ['motor off lamp on', device('fan', { on: false, brightness: 40, scene: 2 }, { capabilities: ['switch', 'speed', 'brightness', 'scene'], scenes: [{ id: 2, name: 'Cool', dynamic: false }] }), [{ action: 'off' }, { action: 'set_brightness', value: 40 }, { action: 'set_scene', value: 2 }]],
  ['motor on lamp off', device('fan', { on: true, brightness: 0, scene: 2, speed: 3 }, { capabilities: ['switch', 'speed', 'brightness', 'scene'] }), [{ action: 'on' }, { action: 'set_brightness', value: 0 }, { action: 'set_speed', value: 3 }]],
  ['switchable fan light', device('fan', { light: true }, { capabilities: ['switch', 'speed', 'light'] }), [{ action: 'off' }, { action: 'set_light', value: true }]],
  ['wake only', device('nas', {}, { capabilities: ['wol'] }), []],
] as const)('scene capture: %s preserves the replay contract', async (_name, source, commands) => {
  const { s } = await setup([source])
  s.createScene('Saved', [{ deviceId: source.id }, { deviceId: 'missing' }])
  expect(get(s.scenes).flatMap(scene => scene.commands)).toEqual(commands.map(command => ({ deviceId: source.id, ...command })))
})

test('scene replay preserves per-device order, skips removed devices, and isolates a device failure', async () => {
  const { s, calls, reply } = await setup([device(), device('tv')])
  s.runScene({ id: 'movie', name: 'Movie', commands: [
    { deviceId: 'lamp', action: 'on' }, { deviceId: 'lamp', action: 'set_brightness', value: 50 },
    { deviceId: 'tv', action: 'on' }, { deviceId: 'tv', action: 'launch_app', value: 'video' },
    { deviceId: 'removed', action: 'on' },
  ] })
  await flush(); expect(calls.map(c => c.url)).toEqual(['/api/devices/lamp/command', '/api/devices/tv/command'])
  reply(0, { error: 'lamp offline' }, 502); reply(1, device('tv', { on: true })); await flush()
  expect(calls).toHaveLength(3)
  expect(JSON.parse(calls[2].init.body as string)).toEqual({ action: 'launch_app', value: 'video' })
  reply(2, device('tv', { on: true })); await flush()
  expect(get(s.lastError)).toBe('lamp offline')
})
