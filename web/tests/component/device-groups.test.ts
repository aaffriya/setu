import { flushSync, mount, unmount, type Component } from 'svelte'
import { get, writable } from 'svelte/store'
import { beforeEach, expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { deferred, device } from '../helpers/runtime'
import type { Device } from '../../src/lib/api'

// Only the store/command boundary is replaced. All capability-driven child
// controls are compiled Svelte components running in Chromium.
vi.mock('../../src/lib/store', () => ({
  devices: writable<Device[]>([]), rooms: writable<Record<string, string>>({}),
  expanded: writable<Record<string, boolean>>({}), favorites: writable({}),
  command: vi.fn(async () => true), addFavorite: vi.fn(), removeFavorite: vi.fn(), applyFavorite: vi.fn(),
  toggleExpanded: vi.fn(),
}))
vi.mock('../../src/lib/haptics', () => ({ haptics: { tap: vi.fn(), toggle: vi.fn(), slide: vi.fn() } }))
vi.mock('../../src/lib/wakelock', () => ({ wakeLock: { request: vi.fn(), release: vi.fn() } }))

beforeEach(async () => {
  const s = await import('../../src/lib/store')
  s.devices.set([]); s.rooms.set({}); s.expanded.set({}); s.favorites.set({})
  vi.mocked(s.command).mockReset().mockResolvedValue(true)
})

async function rendered(component: Component<any>, props: Record<string, unknown>, use: () => Promise<void>) {
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(component, { target, props }); flushSync()
  try { await use() } finally { await unmount(app); target.remove() }
}

test.each([
  ['white', ['switch', 'brightness', 'color_temp', 'scene'], ['Brightness', 'Color temperature']],
  ['color', ['switch', 'brightness', 'color', 'color_temp', 'scene'], ['Brightness', 'Color temperature']],
  ['fan', ['switch', 'speed', 'sleep', 'timer'], ['Fan speed']],
  ['fan_light', ['switch', 'speed', 'sleep', 'timer', 'light', 'brightness'], ['Fan speed', 'Brightness']],
  ['tv', ['switch', 'volume', 'key', 'key_hold', 'app', 'text'], ['Volume']],
  ['wol', ['wol'], []],
] as const)('%s card only renders supported controls and sends its power action', async (shape, caps, sliders) => {
  const s = await import('../../src/lib/store')
  const { default: Card } = await import('../../src/lib/components/DeviceCard.svelte')
  const lamp: Device = { ...device(shape, { on: true }), name: shape, capabilities: [...caps], timer_options: [0, 1, 2] }
  s.expanded.set({ [shape]: true })
  await rendered(Card, { device: lamp }, async () => {
    expect([...document.querySelectorAll('[role="slider"]')].map(el => el.getAttribute('aria-label'))).toEqual(sliders)
    if (shape === 'wol') {
      expect(document.querySelector('[role="switch"]')).toBeNull()
      expect(document.querySelector('[aria-expanded]')).toBeNull()
      await page.getByRole('button', { name: 'Wake', exact: true }).click()
      expect(s.command).toHaveBeenCalledExactlyOnceWith(shape, 'wake')
    } else {
      await page.getByRole('switch', { name: shape, exact: true }).click()
      expect(s.command).toHaveBeenCalledExactlyOnceWith(shape, 'off')
      expect(document.querySelector('[aria-label="Text to send to the device"]') !== null).toBe(shape === 'tv')
      expect(document.querySelector('[aria-label="Auto-off timer"]') !== null).toBe(shape.startsWith('fan'))
    }
  })
})

test('stopped fan keeps its lamp and speed usable while sleep and timer stay disabled', async () => {
  const s = await import('../../src/lib/store')
  const { default: Card } = await import('../../src/lib/components/DeviceCard.svelte')
  s.expanded.set({ lamp: true })
  await rendered(Card, { device: { ...device('lamp', { on: false }), capabilities: ['switch', 'speed', 'sleep', 'timer', 'light', 'brightness'], timer_options: [0, 1] } }, async () => {
    await expect.element(page.getByRole('switch', { name: 'Light', exact: true })).toBeEnabled()
    await expect.element(page.getByRole('slider', { name: 'Brightness' })).toHaveAttribute('aria-disabled', 'false')
    await expect.element(page.getByRole('slider', { name: 'Fan speed' })).toHaveAttribute('aria-disabled', 'false')
    await expect.element(page.getByRole('switch', { name: 'Sleep mode' })).toBeDisabled()
    await expect.element(page.getByRole('combobox', { name: 'Auto-off timer' })).toBeDisabled()
    await page.getByRole('switch', { name: 'Light', exact: true }).click()
    expect(s.command).toHaveBeenCalledExactlyOnceWith('lamp', 'set_light', true)
  })
})

test('TV standby permits power but disables media and releases the remote wake lock on collapse', async () => {
  const s = await import('../../src/lib/store'), { wakeLock } = await import('../../src/lib/wakelock')
  const { default: Card } = await import('../../src/lib/components/DeviceCard.svelte')
  s.expanded.set({ lamp: true })
  await rendered(Card, { device: { ...device('lamp', { on: false }), capabilities: ['switch', 'volume', 'key', 'text'] } }, async () => {
    await expect.element(page.getByRole('switch')).toBeEnabled()
    await expect.element(page.getByRole('button', { name: 'Right', exact: true })).toBeDisabled()
    await expect.element(page.getByRole('textbox')).toBeDisabled()
    expect(wakeLock.request).toHaveBeenCalledOnce()
    s.expanded.set({}); flushSync()
    expect(wakeLock.release).toHaveBeenCalledOnce()
  })
})

test.each([true, false])('saving a scene favorite respects brightness_locked=%s', async locked => {
  const s = await import('../../src/lib/store')
  const { default: Favorites } = await import('../../src/lib/components/Favorites.svelte')
  await rendered(Favorites, { device: { ...device('lamp', { scene: 1, brightness: 40 }), scenes: [{ id: 1, name: 'Ocean', dynamic: true, brightness_locked: locked }] } }, async () => {
    await page.getByRole('button', { name: 'Save current as favourite' }).click()
    expect(s.addFavorite).toHaveBeenCalledExactlyOnceWith('lamp', { kind: 'scene', value: 1, label: locked ? 'Ocean' : 'Ocean · 40%', brightness: locked ? undefined : 40 })
  })
})

test('multi-room selection preserves exclusions, omits WoL, caps workers at four and reports partial failure', async () => {
  const s = await import('../../src/lib/store')
  const { default: Rooms } = await import('../../src/lib/components/RoomControls.svelte')
  const lamps = Array.from({ length: 7 }, (_, n) => ({ ...device(`lamp${n}`), name: `Lamp ${n}` }))
  s.devices.set([...lamps, { ...device('wake'), name: 'PC', capabilities: ['wol'] }])
  s.rooms.set(Object.fromEntries([...lamps.map((d, n) => [d.id, n < 3 ? 'A' : 'B']), ['wake', 'A']]))
  const pending = Array.from({ length: 6 }, () => deferred<boolean>())
  let started = 0
  vi.mocked(s.command).mockImplementation(() => pending[started++].promise)
  await rendered(Rooms, {}, async () => {
    await page.getByRole('button', { name: /^Room controls/ }).click()
    await page.getByRole('checkbox', { name: /^Lamp 0/ }).click()
    await page.getByRole('checkbox', { name: 'B', exact: true }).click()
    await expect.element(page.getByRole('checkbox', { name: /^Lamp 0/ })).not.toBeChecked()
    await expect.element(page.getByRole('checkbox', { name: /^PC/ })).toBeDisabled()
    await page.getByRole('button', { name: 'Turn off', exact: true }).click()
    expect(started).toBe(4)
    await expect.element(page.getByRole('checkbox', { name: 'A', exact: true })).toBeDisabled()
    pending[0].resolve(false); pending[1].resolve(true)
    await expect.poll(() => started).toBe(6)
    pending.slice(2).forEach(p => p.resolve(true))
    await expect.element(page.getByText('5 succeeded · 1 failed.')).toBeVisible()
    expect(vi.mocked(s.command).mock.calls).toEqual(lamps.slice(1).map(d => [d.id, 'off']))
    await page.getByRole('button', { name: 'Clear rooms', exact: true }).click()
    await expect.element(page.getByRole('button', { name: 'Turn on', exact: true })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    expect(get(s.devices)).toHaveLength(8)
  })
})
