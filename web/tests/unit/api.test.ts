import { expect, test, vi } from 'vitest'

function tokenStorage() {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => key === 'setu.token' ? 'synthetic-token' : null,
  })
}

test('sendCommand authenticates and encodes the device path and command body', async () => {
  tokenStorage()
  const reply = { id: 'lamp/desk', state: { online: true, on: true } }
  const fetch = vi.fn().mockResolvedValue(Response.json(reply))
  vi.stubGlobal('fetch', fetch)
  const { sendCommand } = await import('../../src/lib/api')

  expect(await sendCommand('lamp/desk', 'set_brightness', 42)).toEqual(reply)
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/devices/lamp%2Fdesk/command', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer synthetic-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ action: 'set_brightness', value: 42 }),
  })
})

test('sendCommand preserves the server error and reconciled device state', async () => {
  tokenStorage()
  const fetch = vi.fn().mockResolvedValue(Response.json({
    error: 'Lamp did not acknowledge the command',
    device: { id: 'lamp', state: { online: true, on: false, brightness: 17 } },
  }, { status: 502 }))
  vi.stubGlobal('fetch', fetch)
  const { ApiError, sendCommand } = await import('../../src/lib/api')

  const result = sendCommand('lamp', 'on')
  await expect(result).rejects.toBeInstanceOf(ApiError)
  await expect(result).rejects.toMatchObject({
    status: 502,
    message: 'Lamp did not acknowledge the command',
    device: { id: 'lamp', state: { online: true, on: false, brightness: 17 } },
  })
  expect(fetch).toHaveBeenCalledTimes(1)
})

test.each([
  ['background', 'Setu did not respond within 8 seconds.'],
  [true, 'The device refresh did not finish within 8 seconds.'],
] as const)('listDevices (%s) aborts after eight seconds with the relevant message', async (mode, message) => {
  tokenStorage()
  vi.useFakeTimers()
  let signal: AbortSignal | undefined
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
    signal = init.signal as AbortSignal
    return new Promise<Response>((_resolve, reject) => {
      signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })
    })
  }))
  const { listDevices } = await import('../../src/lib/api')

  const result = expect(listDevices(mode)).rejects.toThrow(message)
  await vi.advanceTimersByTimeAsync(7999)
  expect(signal?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  await result
  expect(signal?.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})
