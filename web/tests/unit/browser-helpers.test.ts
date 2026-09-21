import { expect, test, vi } from 'vitest'
import { get } from 'svelte/store'
import { browserRuntime, deferred, flush } from '../helpers/runtime'

function sentinel() {
  return Object.assign(new EventTarget(), { release: vi.fn().mockResolvedValue(undefined) })
}

test('wake lock deduplicates simultaneous acquisitions and releases after the last holder', async () => {
  browserRuntime()
  const pending = deferred<ReturnType<typeof sentinel>>()
  const request = vi.fn(() => pending.promise)
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const { wakeLock } = await import('../../src/lib/wakelock')
  wakeLock.request(); wakeLock.request()
  expect(request).toHaveBeenCalledExactlyOnceWith('screen')
  const lock = sentinel(); pending.resolve(lock); await flush()
  wakeLock.release(); expect(lock.release).not.toHaveBeenCalled()
  wakeLock.release(); wakeLock.release()
  expect(lock.release).toHaveBeenCalledOnce()
})

test.each(['hide', 'release'] as const)('late wake lock after %s is released immediately', async reason => {
  const { document } = browserRuntime()
  const pending = deferred<ReturnType<typeof sentinel>>()
  vi.stubGlobal('navigator', { wakeLock: { request: () => pending.promise } })
  const { wakeLock } = await import('../../src/lib/wakelock')
  wakeLock.request()
  if (reason === 'hide') document.visibilityState = 'hidden'
  else wakeLock.release()
  const lock = sentinel(); pending.resolve(lock); await flush()
  expect(lock.release).toHaveBeenCalledOnce()
  if (reason === 'hide') wakeLock.release()
})

test('wake lock retries denied requests on foreground and ignores a stale release event', async () => {
  const { document } = browserRuntime()
  const first = sentinel(), second = sentinel()
  const request = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(first).mockResolvedValue(second)
  vi.stubGlobal('navigator', { wakeLock: { request } })
  const { wakeLock } = await import('../../src/lib/wakelock')
  wakeLock.request(); await flush()
  document.dispatchEvent(new Event('visibilitychange')); await flush()
  expect(request).toHaveBeenCalledTimes(2)
  first.dispatchEvent(new Event('release'))
  document.dispatchEvent(new Event('visibilitychange')); await flush()
  expect(request).toHaveBeenCalledTimes(3)
  first.dispatchEvent(new Event('release'))
  document.dispatchEvent(new Event('visibilitychange')); await flush()
  expect(request).toHaveBeenCalledTimes(3)
  wakeLock.release(); expect(second.release).toHaveBeenCalledOnce()
})

test('optional haptics tolerate missing/throwing APIs and throttle at the exact boundary', async () => {
  browserRuntime()
  vi.setSystemTime(new Date('2026-09-01T00:00:00Z'))
  const { haptics } = await import('../../src/lib/haptics')
  expect(() => haptics.tap()).not.toThrow()
  const vibrate = vi.fn()
  vi.stubGlobal('navigator', { vibrate })
  haptics.slide(); await vi.advanceTimersByTimeAsync(34); haptics.slide()
  expect(vibrate).toHaveBeenCalledExactlyOnceWith(4)
  await vi.advanceTimersByTimeAsync(1); haptics.slide()
  haptics.tap(); haptics.toggle(true); haptics.toggle(false)
  expect(vibrate.mock.calls.map(c => c[0])).toEqual([4, 4, 8, 14, [9, 40, 9]])
  vibrate.mockImplementation(() => { throw new Error('blocked') })
  expect(() => haptics.tap()).not.toThrow()
})

test.each(['system', 'light', 'dark', 'invalid'] as const)('theme %s clears stale classes and survives storage failures', async saved => {
  const { document, storage } = browserRuntime({ 'setu.theme': saved })
  const classes = new Set(['theme-light', 'theme-dark'])
  Object.assign(document, { documentElement: { classList: { toggle: (name: string, enabled: boolean) => enabled ? classes.add(name) : classes.delete(name) } } })
  const theme = await import('../../src/lib/theme')
  const expected = saved === 'invalid' ? 'system' : saved
  expect(theme.getTheme()).toBe(expected)
  theme.applyTheme(expected)
  expect([...classes]).toEqual(expected === 'system' ? [] : [`theme-${expected}`])
  vi.spyOn(storage, 'setItem').mockImplementation(() => { throw new Error('quota') })
  theme.setTheme('dark')
  expect([...classes]).toEqual(['theme-dark'])
  theme.setTheme('system')
  expect(storage.getItem('setu.theme')).toBeNull()
  expect([...classes]).toEqual([])
})

test('PWA captures and consumes an install prompt; appinstalled clears an unused prompt', async () => {
  const { window } = browserRuntime()
  const pwa = await import('../../src/lib/pwa')
  await pwa.promptInstall()
  expect(get(pwa.canInstall)).toBe(false)
  const prompt = vi.fn().mockResolvedValue(undefined)
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt })
  window.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect(get(pwa.canInstall)).toBe(true)
  await pwa.promptInstall(); await pwa.promptInstall()
  expect(prompt).toHaveBeenCalledOnce()
  expect(get(pwa.canInstall)).toBe(false)
  window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }))
  window.dispatchEvent(new Event('appinstalled'))
  await pwa.promptInstall()
  expect(prompt).toHaveBeenCalledOnce()
})

test.each([
  ['desktop insecure', '', false, false, false],
  ['iOS browser', 'iPhone', false, false, true],
  ['iOS standalone', 'iPad', true, true, true],
  ['desktop standalone', 'Chrome', false, true, true],
] as const)('PWA platform hints: %s', async (_name, userAgent, standalone, displayMode, secure) => {
  const { window } = browserRuntime()
  window.matchMedia = () => ({ matches: displayMode }); window.isSecureContext = secure
  vi.stubGlobal('navigator', { userAgent, standalone })
  const pwa = await import('../../src/lib/pwa')
  expect(pwa.isIOS).toBe(userAgent === 'iPhone' || userAgent === 'iPad')
  expect(pwa.isStandalone).toBe(standalone || displayMode)
  expect(pwa.secureContext).toBe(secure)
})

test('failed install prompt remains retryable', async () => {
  const { window } = browserRuntime()
  const pwa = await import('../../src/lib/pwa')
  const prompt = vi.fn().mockRejectedValueOnce(new Error('dismissed')).mockResolvedValue(undefined)
  window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }))
  await expect(pwa.promptInstall()).rejects.toThrow('dismissed')
  expect(get(pwa.canInstall)).toBe(true)
  await pwa.promptInstall()
  expect(get(pwa.canInstall)).toBe(false)
})
