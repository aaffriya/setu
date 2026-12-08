// Global app state: a small set of Svelte stores plus the side-effects that keep
// them current (REST refresh, optimistic commands, and a resilient WebSocket).
//
// Design notes for the low-memory / backgrounding requirement:
//   - State is mirrored to localStorage so a tab the mobile OS killed repaints
//     instantly on resume, before any network round-trip.
//   - The WebSocket auto-reconnects with backoff and is re-primed on resume()
//     (called from visibilitychange / pageshow / online), so it "just works"
//     after a tab comes back to the foreground.

import { writable, get, type Writable } from 'svelte/store'
import {
  listDevices,
  cancelDeviceList,
  refreshDevice as fetchDeviceRefresh,
  sendCommand,
  addDevice as postDevice,
  updateDevice as patchDevice,
  deleteDevice as removeStoredDevice,
  wsURL,
  getToken,
  getSession,
  ApiError,
  normalizeDevices,
  type Device,
  type DeviceRefresh,
  type DeviceSpec,
  type DeviceState,
  type Color,
  type CommandAction,
  type Session,
} from './api'
import { isFavoritesSection, isScenesSection } from './backup-validation'

const CACHE_KEY = 'setu.devices'

export type ConnectionStatus = 'connecting' | 'online' | 'offline' | 'unauthorized'

export const devices = writable<Device[]>(loadCache())
export const connection = writable<ConnectionStatus>('connecting')
export const lastError = writable<string>('')
// When we last got fresh state (REST refresh or a WS event), as epoch ms. Drives
// the header's "updated Xs ago" hint while offline. 0 = never yet.
export const lastUpdated = writable<number>(0)

// Who this token signs in as, and what it may do. null until the first answer,
// or when the server could not be asked — the UI then shows everything and lets
// the server refuse what it must, which is the same guarantee either way.
export const session = writable<Session | null>(null)
// Unlike per-device generations, this never resets when an account is cleared.
// Work started by one token must not populate or command the next account.
let accountGeneration = 0
let sessionGeneration = 0

// loadSession is called on start, after the token changes, and on resume. The
// answer is small and changes only when the administrator edits an account, so
// it deliberately does not ride along with every device refresh.
export async function loadSession(): Promise<void> {
  const account = accountGeneration
  const generation = ++sessionGeneration
  if (!getToken()) {
    session.set(null)
    return
  }
  try {
    const next = await getSession()
    if (account === accountGeneration && generation === sessionGeneration) session.set(next)
  } catch {
    // An older Setu has no /api/session, and an unreachable one has no answer.
    // Neither is a reason to lock the person out of their own app.
    if (account === accountGeneration && generation === sessionGeneration) session.set(null)
  }
}

// persisted is a writable mirrored to localStorage — the single pattern behind
// every UI-only pref (favourites, expanded, scenes, rooms, order). Client-side
// only: no server state (keeps the binary free of user prefs). Per-browser, and
// resilient to a mobile tab reload.
function persisted<T>(key: string, fallback: T, normalize: (value: unknown) => T = (v) => v as T): Writable<T> {
  let initial = fallback
  try {
    const raw = localStorage.getItem(key)
    if (raw) initial = normalize(JSON.parse(raw))
  } catch {
    // unreadable / disabled — fall back
  }
  const store = writable<T>(initial)
  store.subscribe((v) => {
    try {
      localStorage.setItem(key, JSON.stringify(v))
    } catch {
      // storage full/disabled — non-fatal
    }
  })
  return store
}

function recordOrEmpty<T>(value: unknown): Record<string, T> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, T>)
    : {}
}

function stringRecordOrEmpty(value: unknown): Record<string, string> {
  const raw = recordOrEmpty<unknown>(value)
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(raw)) {
    if (typeof item === 'string') out[key] = item
  }
  return out
}

function booleanRecordOrEmpty(value: unknown): Record<string, boolean> {
  const raw = recordOrEmpty<unknown>(value)
  const out: Record<string, boolean> = {}
  for (const [key, item] of Object.entries(raw)) {
    if (typeof item === 'boolean') out[key] = item
  }
  return out
}

function stringArrayOrEmpty(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

// uid mints an opaque id for client-side records (favourites, scenes). Prefers
// the platform UUID; the fallback only matters where crypto.randomUUID is absent
// or throws (older / insecure contexts) and is never parsed — just unique.
function uid(): string {
  try {
    return crypto.randomUUID()
  } catch {
    return `u${Date.now()}-${Math.random().toString(16).slice(2)}`
  }
}

// Persist the device list so a cold resume paints immediately.
//
// Writes are coalesced. localStorage.setItem is synchronous, and this store is
// updated by every WebSocket event, every optimistic command and every command
// response — serialising the whole list on each one puts a JSON.stringify plus a
// storage write on the main thread during exactly the bursts (a slider drag, a
// run of remote-key presses, a scene firing at several devices) where the UI has
// to stay smooth. A short window collapses a burst into a single write while
// still always persisting the latest value.
const CACHE_WRITE_DELAY_MS = 250
let cacheTimer: ReturnType<typeof setTimeout> | undefined
let pendingCache: Device[] | null = null

function writeCache(): void {
  clearTimeout(cacheTimer)
  cacheTimer = undefined
  if (!pendingCache) return
  const list = pendingCache
  pendingCache = null
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(list))
  } catch {
    // storage full/disabled — non-fatal
  }
}

devices.subscribe((list) => {
  pendingCache = list
  if (cacheTimer) return
  cacheTimer = setTimeout(writeCache, CACHE_WRITE_DELAY_MS)
})

// Flush before the page goes away. This cache exists for the mobile tab the OS
// kills while backgrounded, and both events fire before that happens (pagehide
// also covers bfcache entry), so a queued write is never the one that is lost.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') writeCache()
  })
  window.addEventListener('pagehide', writeCache)
}

function loadCache(): Device[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? normalizeDevices(JSON.parse(raw)) : []
  } catch {
    return []
  }
}

// forgetAccountState drops everything the previous token's account left behind.
//
// The cache above exists so a resumed tab repaints before the network answers,
// which is exactly the wrong behaviour across a sign-in change: one account is
// painted from the previous one's device list — names, rooms, live-looking
// state — until its own first refresh lands, and keeps seeing it for as long as
// that refresh cannot reach the server. Since the list is also mirrored to
// localStorage, a reload while offline brings it back again.
//
// The server never sends a device the caller was not granted, so this is the
// browser's copy alone; clearing it is what makes the app agree with what the
// API would answer. UI preferences (rooms, favourites, order) stay: they are
// keyed by device id, cost nothing to keep, and the same person switching
// between their own two tokens should not lose their layout.
export function forgetAccountState(): void {
  accountGeneration++
  refreshGeneration++
  devices.set([])
  session.set(null)
  lastUpdated.set(0)
  authoritativeVersions.clear()
  commandGenerations.clear()
  commandQueues.clear()
  setError('')
  // devices.set above queued a write of the now-empty list; drop it so the
  // removal below is not immediately undone by the pending flush.
  clearTimeout(cacheTimer)
  cacheTimer = undefined
  pendingCache = null
  try {
    localStorage.removeItem(CACHE_KEY)
  } catch {
    // storage disabled — there was nothing cached to begin with
  }
}

let errorTimer: ReturnType<typeof setTimeout> | undefined
function setError(msg: string): void {
  lastError.set(msg)
  clearTimeout(errorTimer)
  if (msg) errorTimer = setTimeout(() => lastError.set(''), 4000)
}

// --- data loading -----------------------------------------------------------

let refreshGeneration = 0
let pendingSocketStates: Map<string, DeviceState> | undefined
// Incremented only for server-provided state (REST, command responses, or WS).
// An optimistic command can then tell whether its pre-command snapshot is still
// safe to restore after an error.
const authoritativeVersions = new Map<string, number>()

function noteAuthoritative(id: string): void {
  authoritativeVersions.set(id, (authoritativeVersions.get(id) ?? 0) + 1)
}

// replaceAuthoritativeDevices installs a whole device list. Membership and
// metadata always come from the list, but a device whose state was updated by a
// command response or a WebSocket event since `before` keeps that newer state:
// the list answers a read that started earlier, so writing it back would undo a
// change the user just made until the next poll corrects it.
function replaceAuthoritativeDevices(next: Device[], before: Map<string, number>): void {
  const held = new Map(get(devices).map((device) => [device.id, device]))
  const merged = next.map((device) => {
    const newer = (authoritativeVersions.get(device.id) ?? 0) !== (before.get(device.id) ?? 0)
    const current = held.get(device.id)
    const pending = pendingSocketStates?.get(device.id)
    if (!current && pending) return { ...device, state: pending }
    return newer && current ? { ...device, state: current.state } : device
  })
  const present = new Set(next.map((device) => device.id))
  for (const id of authoritativeVersions.keys()) {
    if (!present.has(id)) authoritativeVersions.delete(id)
  }
  for (const device of merged) noteAuthoritative(device.id)
  devices.set(merged)
}

export async function refresh(hardwareRefresh: DeviceRefresh = false): Promise<boolean> {
  if (!getToken()) return false
  const generation = ++refreshGeneration
  const socketStates = new Map<string, DeviceState>()
  pendingSocketStates = socketStates
  // A hardware refresh reads every device and can take seconds. Record what the
  // store already knew, so anything that changes while the request is in flight
  // can be told apart from the older snapshot it answers with.
  const before = new Map(authoritativeVersions)
  try {
    const next = await listDevices(hardwareRefresh)
    if (generation !== refreshGeneration) return false
    replaceAuthoritativeDevices(next, before)
    connection.set('online')
    lastUpdated.set(Date.now())
    setError('')
    return true
  } catch (err) {
    // listDevices aborts the previous request when a newer refresh starts. Its
    // rejection is intentionally invisible: only the latest request owns UI
    // state, connection status, and the error toast.
    if (generation !== refreshGeneration) return false
    if (err instanceof ApiError && err.status === 401) {
      connection.set('unauthorized')
      // A rejected token cannot recover by reconnecting the same WebSocket.
      // Stop its backoff loop; saving another token calls connect() again.
      disconnect()
    } else if (!ws || ws.readyState !== WebSocket.OPEN) {
      // A REST snapshot can time out while the current WebSocket is already
      // delivering live state. Keep that proven-live connection online.
      connection.set('offline')
    }
    setError(err instanceof Error ? err.message : 'failed to load devices')
    return false
  } finally {
    if (pendingSocketStates === socketStates) pendingSocketStates = undefined
  }
}

// --- managing which devices exist ------------------------------------------
// Devices live on the server (added from a scan or by hand), so these mutate
// the same list refresh() loads. Each one applies the server's answer directly:
// the card appears, renames, or disappears without waiting for a full reload.

export async function addDevice(spec: DeviceSpec): Promise<Device> {
  const account = accountGeneration
  const device = await postDevice(spec)
  if (account !== accountGeneration) throw new Error('Account changed.')
  noteAuthoritative(device.id)
  devices.update((list) => [...list.filter((item) => item.id !== device.id), device])
  lastUpdated.set(Date.now())
  return device
}

export async function renameDevice(
  id: string,
  labels: { name?: string; model?: string },
): Promise<void> {
  const account = accountGeneration
  const updated = await patchDevice(id, labels)
  if (account !== accountGeneration) return
  noteAuthoritative(id)
  devices.update((list) => list.map((device) => (device.id === id ? updated : device)))
}

export async function removeDevice(id: string): Promise<void> {
  const account = accountGeneration
  await removeStoredDevice(id)
  if (account !== accountGeneration) return
  authoritativeVersions.delete(id)
  devices.update((list) => list.filter((device) => device.id !== id))
  // Preferences are keyed by device id; leaving them behind would silently
  // reattach to a future device that reuses the id.
  rooms.update((current) => {
    const { [id]: _removed, ...rest } = current
    return rest
  })
  expanded.update((current) => {
    const { [id]: _removed, ...rest } = current
    return rest
  })
  favorites.update((current) => {
    const { [id]: _removed, ...rest } = current
    return rest
  })
  order.update((current) => current.filter((existing) => existing !== id))
  // A scene that still fires at a removed device would fail with a 404 toast
  // every time it runs; one left with nothing to do is just noise.
  scenes.update((current) =>
    current
      .map((scene) => ({
        ...scene,
        commands: scene.commands.filter((command) => command.deviceId !== id),
      }))
      .filter((scene) => scene.commands.length > 0),
  )
}

// Refresh one device for the diagnostics panel without polling every device.
// The returned view follows the same authoritative reconciliation path as a
// normal command response.
export async function refreshDevice(id: string): Promise<boolean> {
  const account = accountGeneration
  const authoritativeVersion = authoritativeVersions.get(id) ?? 0
  try {
    const updated = await fetchDeviceRefresh(id)
    if (account !== accountGeneration) return false
    // A WebSocket event or command response that arrived while this read was
    // in flight is newer; do not replace it with the earlier refresh snapshot.
    if ((authoritativeVersions.get(id) ?? 0) === authoritativeVersion) {
      noteAuthoritative(id)
      devices.update((list) => list.map((device) => (device.id === id ? updated : device)))
    }
    connection.set('online')
    lastUpdated.set(Date.now())
    setError('')
    return true
  } catch (err) {
    if (account !== accountGeneration) return false
    if (err instanceof ApiError) {
      if (
        err.device?.id === id &&
        (authoritativeVersions.get(id) ?? 0) === authoritativeVersion
      ) {
        noteAuthoritative(id)
        devices.update((list) => list.map((device) => (device.id === id ? err.device! : device)))
        lastUpdated.set(Date.now())
      }
      // A device-level 4xx/5xx still proves the Setu server is reachable. Only
      // an auth rejection changes that status; transport failures can mark the
      // app offline when no live socket contradicts them.
      connection.set(err.status === 401 ? 'unauthorized' : 'online')
    } else if (!ws || ws.readyState !== WebSocket.OPEN) {
      connection.set('offline')
    }
    setError(err instanceof Error ? err.message : 'device refresh failed')
    return false
  }
}

// --- commands (optimistic, reconciled by the response + WS) ------------------

// Per-device queues preserve user invocation order at the hardware, while
// generations stop an intermediate response from replacing a newer optimistic
// intent. Both maps are bounded by the configured device count.
const commandGenerations = new Map<string, number>()
const commandQueues = new Map<string, Promise<void>>()

function sendCommandInOrder(
  id: string,
  action: CommandAction,
  value?: number | Color | string | boolean,
  account = accountGeneration,
): Promise<Device> {
  const previous = commandQueues.get(id) ?? Promise.resolve()
  const current = previous.then(() => {
    if (account !== accountGeneration) throw new Error('Account changed.')
    return sendCommand(id, action, value)
  })
  const tail = current.then(
    () => undefined,
    () => undefined,
  )
  commandQueues.set(id, tail)
  void tail.then(() => {
    if (commandQueues.get(id) === tail) commandQueues.delete(id)
  })
  return current
}

// Returns true when the command reached the device, false on failure — callers
// can use this for one-shot feedback (e.g. the WoL "Sent" pulse). Existing
// callers that ignore the result are unaffected.
export async function command(
  id: string,
  action: CommandAction,
  value?: number | Color | string | boolean,
): Promise<boolean> {
  const account = accountGeneration
  const generation = (commandGenerations.get(id) ?? 0) + 1
  commandGenerations.set(id, generation)
  const authoritativeVersion = authoritativeVersions.get(id) ?? 0
  // Snapshot only the TARGET device, not the whole list: while this command is
  // on the wire, WS events and other in-flight commands keep updating other
  // devices, and a whole-list revert on failure would wind those back too
  // (stale UI until the next event/poll corrects it, seconds later).
  const prev = get(devices).find((d) => d.id === id)
  devices.update((list) =>
    list.map((d) => (d.id === id ? { ...d, state: applyOptimistic(d, action, value) } : d)),
  )
  try {
    const updated = await sendCommandInOrder(id, action, value, account)
    if (account !== accountGeneration) return false
    if (commandGenerations.get(id) === generation) {
      noteAuthoritative(id)
      devices.update((list) => list.map((d) => (d.id === id ? updated : d)))
    }
    return true
  } catch (err) {
    if (account !== accountGeneration) return false
    if (commandGenerations.get(id) === generation) {
      if (err instanceof ApiError && err.device?.id === id) {
        // The device command failed at the transport boundary, but the server
        // successfully re-polled this device and returned its actual state.
        noteAuthoritative(id)
        devices.update((list) => list.map((d) => (d.id === id ? err.device! : d)))
      } else if (prev && (authoritativeVersions.get(id) ?? 0) === authoritativeVersion) {
        // No newer REST/WS state arrived, so this command's own snapshot is safe.
        devices.update((list) => list.map((d) => (d.id === id ? prev : d)))
      }
      setError(err instanceof Error ? err.message : 'command failed')
    }
    return false
  }
}

function applyOptimistic(
  device: Device,
  action: CommandAction,
  value?: number | Color | string | boolean,
): DeviceState {
  const next = { ...device.state }
  switch (action) {
    case 'on':
      next.on = true
      break
    case 'off':
      next.on = false
      break
    case 'set_brightness':
      next.brightness = value as number
      // On a bulb the brightness IS the device, so lighting it powers it on. On
      // a fan it is the lamp, which the hardware keeps separate from the fan —
      // predicting power there shows a fan running that never started.
      if ((value as number) > 0 && !device.capabilities.includes('speed')) next.on = true
      break
    case 'set_color':
      next.color = value as Color
      next.color_temp = 0
      next.scene = 0
      break
    case 'set_color_temp':
      next.color_temp = value as number
      next.scene = 0
      next.on = true
      break
    case 'set_scene':
      next.scene = value as number
      // Scene is exclusive with white-temp mode on the wire (matches set_color
      // above), so drop a stale color_temp locally too — otherwise the card
      // glow keeps tinting for the old Kelvin value until the next poll.
      next.color_temp = 0
      next.on = true
      break
    case 'set_scene_speed':
      next.scene_speed = value as number
      break
    case 'set_speed':
      next.speed = value as number
      // Selecting a speed starts the fan, matching what the hardware does.
      next.on = true
      break
    case 'set_sleep':
      next.sleep = value as boolean
      break
    case 'set_timer':
      next.timer_hours = value as number
      next.timer_elapsed_mins = 0
      break
    case 'set_light':
      next.light = value as boolean
      break
    case 'set_volume':
      next.volume = value as number
      break
    case 'mute':
      next.muted = !next.muted
      break
    // volume_up / volume_down / key / key_down / key_up / send_text have no
    // locally-predictable state — they're sent through as-is.
  }
  return next
}

// --- favourites (client-side presets, saved per device) ----------------------
// Favourites are a UI convenience, so they live in localStorage — no backend
// state files, keeping the server lightweight. They're per-browser.

export type Favorite = {
  id: string
  kind: 'color' | 'color_temp' | 'scene'
  value: Color | number
  label: string
  // Captured brightness (0–100). A scene whose device marks brightness as part
  // of the preset omits it; a scene that is only a colour mode keeps it.
  // Optional: older saved favourites and devices without a dimmer omit it too.
  brightness?: number
}

export const favorites = persisted<Record<string, Favorite[]>>(
  'setu.favorites',
  {},
  (value) => (isFavoritesSection(value) ? value : {}),
)

export function addFavorite(deviceId: string, fav: Omit<Favorite, 'id'>): void {
  favorites.update((all) => {
    const list = all[deviceId] ?? []
    const dup = list.some(
      (f) =>
        f.kind === fav.kind &&
        JSON.stringify(f.value) === JSON.stringify(fav.value) &&
        f.brightness === fav.brightness,
    )
    if (dup) return all
    return { ...all, [deviceId]: [...list, { ...fav, id: uid() }] }
  })
}

export function removeFavorite(deviceId: string, id: string): void {
  favorites.update((all) => ({
    ...all,
    [deviceId]: (all[deviceId] ?? []).filter((f) => f.id !== id),
  }))
}

function sceneLocksBrightness(device: Device, sceneID: number): boolean {
  return device.scenes?.find((scene) => scene.id === sceneID)?.brightness_locked === true
}

// applyFavorite re-sends a saved preset as the appropriate command, then
// restores a separately controlled brightness where that device supports it.
export async function applyFavorite(deviceId: string, fav: Favorite): Promise<void> {
  if (fav.kind === 'scene') {
    const sceneID = fav.value as number
    const device = get(devices).find((candidate) => candidate.id === deviceId)
    if (
      device &&
      !sceneLocksBrightness(device, sceneID) &&
      typeof fav.brightness === 'number' &&
      fav.brightness > 0
    ) {
      // On a fan this also turns the independent lamp on. Apply the colour mode
      // afterwards so the final command always selects the saved scene.
      const lit = await command(deviceId, 'set_brightness', fav.brightness)
      if (!lit) return
    }
    await command(deviceId, 'set_scene', sceneID)
    return
  }

  const applied =
    fav.kind === 'color'
      ? await command(deviceId, 'set_color', fav.value as Color)
      : await command(deviceId, 'set_color_temp', fav.value as number)
  if (!applied) return
  if (typeof fav.brightness === 'number' && fav.brightness > 0) {
    await command(deviceId, 'set_brightness', fav.brightness)
  }
}

// --- card expand/collapse (UI-only, persisted) -------------------------------
// Cards start collapsed (name + power + an expand button) and open on demand.
// Whether a card is expanded is a UI preference, so — like favourites — it lives
// in localStorage rather than the backend, and survives a mobile tab reload.

export const expanded = persisted<Record<string, boolean>>('setu.expanded', {}, booleanRecordOrEmpty)

export function toggleExpanded(id: string): void {
  expanded.update((map) => ({ ...map, [id]: !map[id] }))
}

// --- WebSocket: live updates with auto-reconnect -----------------------------

type WsMessage = {
  type: string
  device_id?: string
  state?: DeviceState
}

let ws: WebSocket | null = null
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let backoff = 1000
let stopped = false
let reconcileOnOpen = false
let inventoryRefreshRunning: number | null = null
let inventoryRefreshPending = false

// Inventory events can arrive in a short burst (for example, a restore plus
// grant pruning). Coalesce them, but keep one trailing refresh when an event
// lands during the current request so the final mutation cannot be missed.
async function reconcileVisibleInventory(): Promise<void> {
  const account = accountGeneration
  if (inventoryRefreshRunning === account) {
    inventoryRefreshPending = true
    return
  }
  inventoryRefreshRunning = account
  try {
    do {
      inventoryRefreshPending = false
      await Promise.all([refresh(false), loadSession()])
    } while (account === accountGeneration && inventoryRefreshPending)
  } finally {
    if (inventoryRefreshRunning === account) inventoryRefreshRunning = null
  }
}

export function connect(): void {
  stopped = false
  openSocket()
}

function openSocket(): void {
  if (!getToken()) {
    connection.set('unauthorized')
    return
  }
  // ONE socket at a time: if the current one is live (or still connecting),
  // keep it. A second socket would duplicate every event in the UI, leak a
  // server-side subscription, and leave two sets of handlers fighting over the
  // shared `ws` variable (the old onclose nulling it / scheduling a competing
  // reconnect, the old onerror closing the new socket).
  if (ws && ws.readyState !== WebSocket.CLOSING && ws.readyState !== WebSocket.CLOSED) return
  clearReconnect()
  let sock: WebSocket
  try {
    sock = new WebSocket(wsURL())
  } catch {
    scheduleReconnect()
    return
  }
  ws = sock
  // Don't blink the status chip to "connecting" when we're just recycling an
  // already-live connection (e.g. a healthy resume — see resume()): keep the
  // current status and let onopen/onclose settle it. A genuine reconnect comes
  // in via onclose, which has already set 'offline', so this still shows
  // "connecting" there.
  if (get(connection) !== 'online') connection.set('connecting')

  // Handlers close over `sock` and bail unless it still owns `ws`, so a
  // replaced/disconnected socket's late events can never clobber the live one.
  sock.onopen = () => {
    if (ws !== sock) return
    backoff = 1000
    connection.set('online')
    // An unexpected disconnect can span inventory/grant changes whose event
    // this tab never saw. Reconcile once after the transport is live again.
    if (reconcileOnOpen) {
      reconcileOnOpen = false
      void reconcileVisibleInventory()
    }
  }
  sock.onmessage = (ev) => {
    if (ws !== sock) return
    try {
      const msg = JSON.parse(ev.data as string) as WsMessage
      if (msg.type === 'inventory_changed') {
        void reconcileVisibleInventory()
        return
      }
      if (
        (msg.type !== 'snapshot' && msg.type !== 'state_changed') ||
        !msg.device_id ||
        !msg.state
      ) {
        return
      }
      const deviceID = msg.device_id
      const state = msg.state
      noteAuthoritative(deviceID)
      devices.update((list) => {
        if (list.some((d) => d.id === deviceID)) {
          return list.map((d) => (d.id === deviceID ? { ...d, state } : d))
        }
        // The socket can deliver newer state before REST adds the card.
        pendingSocketStates?.set(deviceID, state)
        return list
      })
      lastUpdated.set(Date.now())
    } catch {
      // ignore malformed frames
    }
  }
  sock.onclose = () => {
    if (ws !== sock) return
    ws = null
    if (!stopped) {
      reconcileOnOpen = true
      connection.set('offline')
      scheduleReconnect()
    }
  }
  // Close *this* socket, never whatever `ws` points at by now.
  sock.onerror = () => sock.close()
}

function scheduleReconnect(): void {
  if (stopped || reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    backoff = Math.min(backoff * 2, 15000)
    openSocket()
  }, backoff)
}

function clearReconnect(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer)
    reconnectTimer = null
  }
}

export function disconnect(): void {
  stopped = true
  reconcileOnOpen = false
  clearReconnect()
  const sock = ws
  ws = null // neutralizes sock's handlers first (they identity-check `ws`)
  sock?.close()
}

export function suspend(): void {
  inventoryRefreshPending = false
  refreshGeneration++
  pendingSocketStates = undefined
  cancelDeviceList()
  disconnect()
}

// resume re-fetches state and re-primes the socket after the tab returns to the
// foreground (mobile OSes often suspend or kill backgrounded tabs). The command
// path never waits on this: actions fire against the cached list immediately.
export function resume(): void {
  // Read the cached list immediately. Hardware updates arrive over the socket.
  void refresh('background')
  // Permissions may have changed while this tab was away.
  void loadSession()
  backoff = 1000 // foreground again — retry eagerly, not at the backed-off pace
  // A backgrounded socket can go *half-open*: the mobile OS / NAT drops the TCP
  // link without the socket ever leaving readyState OPEN. Since the client never
  // writes to the WS, nothing detects this — and openSocket() would treat the
  // zombie as live and refuse to reconnect, so live events stall silently (the
  // header even keeps reading "Live"). Drop any existing socket first — its
  // handlers identity-check `ws`, so nulling `ws` neutralizes them — then
  // reconnect fresh. Its initial snapshot also covers changes made while away.
  disconnect()
  connect()
}

// --- scenes: manual multi-device presets (snapshot + replay) -----------------
// A scene is a *manual* tile that fires several existing commands at once ("Movie
// mode" = TV on + lamp warm-dim). It remains user-triggered; scheduled and
// event-driven behavior belongs to the separate bounded automation engine. The
// editor picks which devices to include and snapshots their current look;
// stored in localStorage like every other UI pref.

export type SceneCommand = {
  deviceId: string
  action: CommandAction
  value?: number | Color | string | boolean
}
export type Scene = { id: string; name: string; commands: SceneCommand[] }

export const scenes = persisted<Scene[]>('setu.scenes', [], (value) =>
  isScenesSection(value) ? value : [],
)

// snapshotCommands turns a device's current state into the commands that would
// reproduce its look — power first, then (if on) brightness and whichever colour
// mode is active, plus volume. Mirrors the optimistic mapping in reverse. Note:
// a TV's input *source* isn't in device state, so it can't be snapshotted — the
// editor lets the user attach a source/app launch explicitly (see ScenePick).
function snapshotCommands(d: Device): SceneCommand[] {
  const caps = new Set(d.capabilities)
  const s = d.state
  const out: SceneCommand[] = []
  const activeScene = d.scenes?.find((scene) => scene.id === s.scene)
  const independentDimmableLamp = caps.has('speed') && caps.has('brightness')
  if (caps.has('switch') && !s.on) {
    out.push({ deviceId: d.id, action: 'off' })
    // A fan's lamp is its own circuit and stays meaningful with the blades
    // stopped, so it is the one thing still worth restoring on a powered-off
    // device. Everything else follows the switch.
    if (caps.has('light')) out.push({ deviceId: d.id, action: 'set_light', value: s.light })
    // A dimmable fan lamp is also independent of the motor, but is represented
    // by brightness + scene rather than the simple `light` capability.
    if (independentDimmableLamp) {
      out.push({ deviceId: d.id, action: 'set_brightness', value: s.brightness })
      if (s.brightness > 0 && activeScene)
        out.push({ deviceId: d.id, action: 'set_scene', value: activeScene.id })
    }
    return out
  }
  if (caps.has('switch')) out.push({ deviceId: d.id, action: 'on' })
  if (
    caps.has('brightness') &&
    (s.brightness > 0 || independentDimmableLamp) &&
    !activeScene?.brightness_locked
  )
    out.push({ deviceId: d.id, action: 'set_brightness', value: s.brightness })
  // A white WiZ scene can report both its scene id and the temperature it is
  // currently rendering. Scene is the selected mode and must win, matching the
  // per-device favourites behavior; otherwise a snapshot silently degrades the
  // preset into a plain fixed temperature.
  if (caps.has('scene') && s.scene > 0 && !(independentDimmableLamp && s.brightness === 0))
    out.push({ deviceId: d.id, action: 'set_scene', value: s.scene })
  else if (caps.has('color_temp') && s.color_temp > 0)
    out.push({ deviceId: d.id, action: 'set_color_temp', value: s.color_temp })
  else if (caps.has('color'))
    out.push({ deviceId: d.id, action: 'set_color', value: s.color })
  if (caps.has('speed') && s.speed > 0)
    out.push({ deviceId: d.id, action: 'set_speed', value: s.speed })
  if (caps.has('sleep')) out.push({ deviceId: d.id, action: 'set_sleep', value: s.sleep })
  if (caps.has('light')) out.push({ deviceId: d.id, action: 'set_light', value: s.light })
  if (caps.has('volume')) out.push({ deviceId: d.id, action: 'set_volume', value: s.volume })
  return out
}

// ScenePick is one included device. `launch`, when set, appends an explicit
// action the snapshot can't express — "app:<id>" launches a TV app, "key:<KEY>"
// sends a source key (e.g. key:KEY_HDMI) — so a scene can switch the TV's input.
export type ScenePick = { deviceId: string; launch?: string }

// createScene snapshots the picked devices (plus any chosen source/app) into a
// named scene. Empty picks → no-op.
export function createScene(name: string, picks: ScenePick[]): void {
  const live = get(devices)
  const commands: SceneCommand[] = []
  for (const p of picks) {
    const d = live.find((x) => x.id === p.deviceId)
    if (!d) continue
    commands.push(...snapshotCommands(d))
    if (p.launch?.startsWith('app:'))
      commands.push({ deviceId: d.id, action: 'launch_app', value: p.launch.slice(4) })
    else if (p.launch?.startsWith('key:'))
      commands.push({ deviceId: d.id, action: 'key', value: p.launch.slice(4) })
  }
  if (commands.length === 0) return
  scenes.update((list) => [...list, { id: uid(), name, commands }])
}

export function removeScene(id: string): void {
  scenes.update((list) => list.filter((s) => s.id !== id))
}

// runScene replays a scene's commands through the normal (optimistic) command
// path. Devices it referenced that no longer exist are skipped harmlessly.
// Commands for the same device run in sequence — command() tracks staleness with
// one generation counter per device, so firing a device's commands concurrently
// lets a later one silently steal an earlier one's resolution (see
// applyFavorite). Different devices still run fully concurrently.
export function runScene(scene: Scene): void {
  const live = new Set(get(devices).map((d) => d.id))
  const byDevice = new Map<string, SceneCommand[]>()
  for (const c of scene.commands) {
    if (!live.has(c.deviceId)) continue
    const list = byDevice.get(c.deviceId)
    if (list) list.push(c)
    else byDevice.set(c.deviceId, [c])
  }
  for (const cmds of byDevice.values()) {
    void (async () => {
      for (const c of cmds) {
        if (!(await command(c.deviceId, c.action, c.value))) break
      }
    })()
  }
}

// --- rooms & manual order (UI-only organisation) -----------------------------
// Both are localStorage-only and only matter once there are many devices. `rooms`
// maps deviceId → room name (absent = unassigned). `order` is the manual card
// order by id; ids missing from it fall back to server order, appended.

export const rooms = persisted<Record<string, string>>('setu.rooms', {}, stringRecordOrEmpty)

export function setRoom(deviceId: string, room: string): void {
  rooms.update((m) => {
    const next = { ...m }
    if (room) next[deviceId] = room
    else delete next[deviceId]
    return next
  })
}

export const order = persisted<string[]>('setu.order', [], stringArrayOrEmpty)

// The rank lookup depends only on `order`, which changes when the user drags a
// card — not when a device's state does. Caching it by array identity keeps a
// Map rebuild off every WebSocket event once a manual order exists; the store
// hands out a new array only on a real reorder, so the cache can never go stale.
let rankIds: string[] | null = null
let rankById = new Map<string, number>()

// orderDevices sorts a device list by the saved manual order; unknown ids keep
// their incoming (server) order, appended after the explicitly-ordered ones.
export function orderDevices(list: Device[], ids: string[]): Device[] {
  if (ids.length === 0) return list
  if (ids !== rankIds) {
    rankById = new Map(ids.map((id, i) => [id, i]))
    rankIds = ids
  }
  const rank = rankById
  return [...list].sort((a, b) => {
    const ra = rank.get(a.id) ?? Infinity
    const rb = rank.get(b.id) ?? Infinity
    // Both unranked → Infinity - Infinity is NaN, which would scramble the sort;
    // returning 0 keeps them in their incoming order (Array#sort is stable).
    return ra === rb ? 0 : ra - rb
  })
}

// moveDevice rewrites `order` so dragId sits immediately before overId, using the
// supplied display order as the base (so a first drag captures today's order).
export function moveDevice(displayIds: string[], dragId: string, overId: string): void {
  if (dragId === overId) return
  const ids = displayIds.filter((id) => id !== dragId)
  const at = ids.indexOf(overId)
  if (at < 0) return
  ids.splice(at, 0, dragId)
  // No-op if nothing actually moved — `order.set` would otherwise re-persist an
  // identical list (a localStorage write) on every such call.
  if (ids.length === displayIds.length && ids.every((id, i) => id === displayIds[i])) return
  order.set(ids)
}
