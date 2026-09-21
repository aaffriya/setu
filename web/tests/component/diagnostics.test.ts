import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { controlledFetch, deferred, device } from '../helpers/runtime'

vi.mock('../../src/lib/store', () => ({
  devices: writable([device(), device('PC', {}, { capabilities: ['wol'], pollable: false })]),
  refreshDevice: vi.fn(),
}))

test('diagnostics reads cached status, refreshes only the selected device and stops its clock on close', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
  const net = controlledFetch()
  const { refreshDevice } = await import('../../src/lib/store')
  const hardware = deferred<boolean>()
  vi.mocked(refreshDevice).mockReturnValue(hardware.promise)
  const { default: Diagnostics } = await import('../../src/lib/components/DeviceDiagnostics.svelte')
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(Diagnostics, { target }); flushSync()
  try {
    expect(net.calls).toHaveLength(0); expect(vi.getTimerCount()).toBe(0)
    await page.getByRole('button', { name: /^Device diagnostics/ }).click()
    expect(net.calls[0].url).toBe('/api/diagnostics')
    net.reply(0, [{ id: 'lamp', pollable: true, last_poll_at: 0 }, { id: 'PC', pollable: false }])
    await expect.element(page.getByText('Not checked', { exact: true })).toBeVisible()
    await expect.element(page.getByText('Unverified', { exact: true })).toBeVisible()
    expect(refreshDevice).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)
    await page.getByRole('button', { name: 'Refresh this device', exact: true }).click()
    expect(refreshDevice).toHaveBeenCalledExactlyOnceWith('lamp')
    await expect.element(page.getByRole('button', { name: 'Refreshing…', exact: true })).toBeDisabled()
    hardware.resolve(true)
    await expect.poll(() => net.calls.length).toBe(2)
    expect(net.calls[1].url).toBe('/api/diagnostics')
    net.reply(1, [{ id: 'lamp', pollable: true, last_poll_at: Date.now() }, { id: 'PC', pollable: false }])
    await expect.element(page.getByText('Online', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Close device diagnostics', exact: true }).click()
    flushSync(); expect(vi.getTimerCount()).toBe(0)
  } finally { hardware.resolve(false); await unmount(app); target.remove() }
})

test('diagnostics shows a load failure and retries without touching hardware', async () => {
  const net = controlledFetch()
  const { refreshDevice } = await import('../../src/lib/store')
  const { default: Diagnostics } = await import('../../src/lib/components/DeviceDiagnostics.svelte')
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(Diagnostics, { target }); flushSync()
  try {
    await page.getByRole('button', { name: /^Device diagnostics/ }).click()
    net.reply(0, { error: 'Status unavailable' }, 503)
    await expect.element(page.getByRole('alert')).toBeVisible()
    await expect.element(page.getByText('Status unavailable', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Retry', exact: true }).click()
    net.reply(1, [{ id: 'lamp', pollable: true }, { id: 'PC', pollable: false }])
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
    expect(refreshDevice).not.toHaveBeenCalled()
  } finally { await unmount(app); target.remove() }
})
