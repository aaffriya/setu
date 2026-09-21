import { afterEach, beforeEach, expect, vi } from 'vitest'

beforeEach(() => {
  // Import stateful application modules inside each test, after this reset.
  // Clearing mock counts alone would retain API controllers and store state.
  vi.resetModules()
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('Unexpected fetch: provide an isolated response in this test')
  }))
  vi.stubGlobal('WebSocket', class {
    constructor() {
      throw new Error('Unexpected WebSocket: provide an isolated socket in this test')
    }
  })
})

afterEach(async () => {
  try {
    if (vi.isFakeTimers()) {
      // A pending slider commit must execute even after its control unmounts.
      // Recurring timers must be stopped by their owner, not silently cleared.
      await vi.runOnlyPendingTimersAsync()
      expect(vi.getTimerCount(), 'test left recurring timers behind').toBe(0)
    }
  } finally {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})
