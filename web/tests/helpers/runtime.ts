import { vi } from 'vitest'
import type { Device, DeviceState } from '../../src/lib/api'

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

export class MemoryStorage implements Storage {
  values = new Map<string, string>()
  get length() { return this.values.size }
  clear() { this.values.clear() }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  getItem(key: string) { return this.values.get(key) ?? null }
  setItem(key: string, value: string) { this.values.set(key, String(value)) }
  removeItem(key: string) { this.values.delete(key) }
}

// Real API code runs against this transport. Each response is explicitly
// released by the test, including requests whose AbortSignal has fired: that
// models work already completed at a server, or a browser delivering it late.
export function controlledFetch() {
  const calls: Array<ReturnType<typeof deferred<Response>> & { url: string; init: RequestInit }> = []
  const fetch = vi.fn((url: string, init: RequestInit = {}) => {
    const pending = deferred<Response>()
    calls.push({ ...pending, url, init })
    return pending.promise
  })
  vi.stubGlobal('fetch', fetch)
  return {
    calls, fetch,
    reply(index: number, body: unknown, status = 200) {
      calls[index].resolve(Response.json(body, { status }))
    },
    fail(index: number, message = 'network unavailable') { calls[index].reject(new Error(message)) },
  }
}

export class FakeSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: FakeSocket[] = []
  readyState = FakeSocket.CONNECTING
  onopen?: () => void
  onclose?: () => void
  onerror?: () => void
  onmessage?: (event: { data: string }) => void
  close = vi.fn(() => { this.readyState = FakeSocket.CLOSED; this.onclose?.() })
  constructor(public url: string) { FakeSocket.instances.push(this) }
  open() { this.readyState = FakeSocket.OPEN; this.onopen?.() }
  message(body: unknown) { this.onmessage?.({ data: JSON.stringify(body) }) }
}

export function browserRuntime(initial: Record<string, string> = {}) {
  // Own application deadlines, while leaving the runner's import/coverage
  // scheduling (setImmediate and microtasks) on the real event loop.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const storage = new MemoryStorage()
  storage.setItem('setu.token', 'fixture-account')
  for (const [key, value] of Object.entries(initial)) storage.setItem(key, value)
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const window = Object.assign(new EventTarget(), {
    location: { protocol: 'http:', host: 'setu.test' },
    matchMedia: () => ({ matches: false }),
    isSecureContext: true,
  })
  vi.stubGlobal('localStorage', storage)
  vi.stubGlobal('document', document)
  vi.stubGlobal('window', window)
  vi.stubGlobal('location', window.location)
  vi.stubGlobal('navigator', {})
  FakeSocket.instances = []
  vi.stubGlobal('WebSocket', FakeSocket)
  return { storage, document, window }
}

export function device(id = 'lamp', state: Partial<DeviceState> = {}, metadata: Partial<Device> = {}): Device {
  return {
    id, name: id, brand: 'fixture', driver: 'bulb', mac: '02:00:00:00:00:01',
    capabilities: ['switch', 'brightness', 'color', 'color_temp', 'scene'],
    pollable: true, reports_reachability: true,
    ...metadata,
    state: {
      online: true, on: false, brightness: 20, color: { r: 1, g: 2, b: 3 },
      color_temp: 0, scene: 0, scene_speed: 0, speed: 0, sleep: false,
      timer_hours: 0, timer_elapsed_mins: 0, light: false, volume: 0,
      muted: false, text_active: false, text_value: '', ...state,
    },
  }
}

// Drain promise continuations without advancing application time. The clock
// remains owned by the test; no wall-clock sleeps or polling retries are used.
export async function flush() { await vi.advanceTimersByTimeAsync(0) }
