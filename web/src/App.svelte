<script lang="ts">
  import { onMount, onDestroy } from 'svelte'
  import { get } from 'svelte/store'
  import { fade, fly } from 'svelte/transition'
  import { flip } from 'svelte/animate'
  import {
    devices,
    connection,
    lastError,
    lastUpdated,
    rooms,
    order,
    orderDevices,
    moveDevice,
    setRoom,
    refresh,
    connect,
    disconnect,
    resume,
    suspend,
    command,
    session,
    loadSession,
    forgetAccountState,
    type ConnectionStatus,
  } from './lib/store'
  import { getStoredToken, getToken, setToken, signalActivity } from './lib/api'
  import { getTheme, setTheme, type Theme } from './lib/theme'
  import { canInstall, isStandalone, isIOS, secureContext, promptInstall } from './lib/pwa'
  import DeviceCard from './lib/components/DeviceCard.svelte'
  import Scenes from './lib/components/Scenes.svelte'
  import Automations from './lib/components/Automations.svelte'
  import RoomControls from './lib/components/RoomControls.svelte'
  import DeviceDiagnostics from './lib/components/DeviceDiagnostics.svelte'
  import Devices from './lib/components/Devices.svelte'
  import Users from './lib/components/Users.svelte'
  import BackupRestore from './lib/components/BackupRestore.svelte'
  import { trapFocus } from './lib/focus-trap'
  import { masonry } from './lib/masonry'

  let token = $state(getToken())
  let tokenDraft = $state(getToken())
  let showSettings = $state(false)
  let openDevicesOnSettingsMount = $state(false)
  type SettingsTool = 'scenes' | 'automations' | 'rooms' | 'diagnostics' | 'devices' | 'people'
  let activeSettingsTool = $state<SettingsTool | ''>('')
  let themeChoice = $state<Theme>(getTheme())
  let confirmReset = $state(false)
  let initialRefreshDone = $state(false)
  let refreshing = $state(false)
  let settingsScrollY = 0
  const manualRefreshFeedbackMs = 300

  // Keep the app behind Settings exactly where it is. Locking the page also
  // stops touch/wheel gestures that begin on dialog padding from scrolling the
  // device list underneath (notably in iOS standalone mode).
  $effect(() => {
    if (!showSettings) return
    const scrollY = settingsScrollY
    document.body.style.setProperty('--setu-scroll-lock-top', `${-scrollY}px`)
    document.documentElement.classList.add('setu-scroll-locked')
    return () => {
      document.documentElement.classList.remove('setu-scroll-locked')
      document.body.style.removeProperty('--setu-scroll-lock-top')
      window.scrollTo(0, scrollY)
    }
  })

  // Forget the reset confirmation whenever the dialog closes.
  $effect(() => {
    if (!showSettings) {
      confirmReset = false
      activeSettingsTool = ''
      openDevicesOnSettingsMount = false
    }
  })

  function setSettingsTool(tool: SettingsTool, open: boolean) {
    if (open) activeSettingsTool = tool
    else if (activeSettingsTool === tool) activeSettingsTool = ''
  }

  const themes: Theme[] = ['system', 'light', 'dark']
  function chooseTheme(t: Theme) {
    themeChoice = t
    setTheme(t) // applies live
  }
  // Reset wipes every client-side preference (scenes, rooms, layout, theme, …)
  // but keeps the access token so the user stays signed in.
  function resetApp() {
    suspend()
    forgetAccountState()
    try {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index)
        if (key?.startsWith('setu.') && key !== 'setu.token') localStorage.removeItem(key)
      }
    } catch {
      // storage disabled — nothing to clear
    }
    location.reload()
  }

  // Show the connect card when we have no token, or the server rejected it.
  let needsToken = $derived(!token || $connection === 'unauthorized')

  // What this account may do. Until the server has answered — an older Setu, or
  // one we cannot reach — assume everything and let it refuse what it must:
  // hiding a tool the person is entitled to would be the worse failure, and the
  // server re-checks all of this anyway.
  //
  // People is the deliberate exception. Its `users` flag exists only on a server
  // that has the screen at all, so an unanswered session means "not available"
  // rather than "assume yes" — offering a screen whose endpoints are not even
  // mounted would be the worse failure there.
  let isAdmin = $derived($session?.admin ?? true)
  let canModify = $derived($session === null || $session.admin || $session.role === 'modify')
  let canManageUsers = $derived(($session?.admin ?? false) && ($session?.users ?? false))
  let accountName = $derived($session?.name ?? '')

  // --- list organisation (search / rooms / manual order) ---------------------
  let query = $state('')
  let activeRoom = $state('')
  let organizing = $state(false)
  let searching = $state(false)
  let hasDevices = $derived(!needsToken && $devices.length > 0)

  // Room names actually in use by the current devices (for the filter chips).
  let roomNames = $derived.by(() => {
    const set = new Set<string>()
    for (const d of $devices) {
      const r = $rooms[d.id]
      if (r) set.add(r)
    }
    return [...set].sort()
  })
  // If the active room filter disappears (its last device was reassigned), drop it.
  $effect(() => {
    if (activeRoom && !roomNames.includes(activeRoom)) activeRoom = ''
  })

  // The grid list: manual order applied, then filtered by room + search. The same
  // filter applies while organizing, so reordering within a room view is coherent
  // (moveDevice still rewrites the *global* order — see endDrag).
  let displayDevices = $derived.by(() => {
    const ordered = orderDevices($devices, $order)
    const q = query.trim().toLowerCase()
    // Default case (no manual order, no active filter): pass the list straight
    // through — no copy/sort/filter allocation on each WS state update.
    if (!q && !activeRoom) return ordered
    return ordered.filter((d) => {
      if (activeRoom && ($rooms[d.id] ?? '') !== activeRoom) return false
      if (q && !`${d.name} ${d.brand} ${d.model ?? ''}`.toLowerCase().includes(q))
        return false
      return true
    })
  })

  // --- offline "updated Xs ago" hint -----------------------------------------
  // Tick a clock only while not live, so the relative label stays current without
  // a timer running on the happy path.
  let now = $state(Date.now())
  $effect(() => {
    if ($connection === 'online') return
    now = Date.now()
    const t = setInterval(() => (now = Date.now()), 5000)
    return () => clearInterval(t)
  })
  let agoLabel = $derived.by(() => {
    if ($connection === 'online' || !$lastUpdated) return ''
    const secs = Math.max(0, Math.round((now - $lastUpdated) / 1000))
    if (secs < 60) return `${secs}s ago`
    const mins = Math.round(secs / 60)
    return mins < 60 ? `${mins}m ago` : `${Math.round(mins / 60)}h ago`
  })

  // If we have no devices and stay stuck "connecting" (a hung/unreachable server
  // that never refuses), fall back to the clear "can't reach" screen after a
  // few seconds instead of spinning forever. Resets the moment things change.
  let stalled = $state(false)
  $effect(() => {
    if ($devices.length > 0 || $connection !== 'connecting') {
      stalled = false
      return
    }
    const t = setTimeout(() => (stalled = true), 8000)
    return () => clearTimeout(t)
  })

  // --- drag-to-reorder (organize mode) ---------------------------------------
  // The dragged card lifts and follows the pointer (a transform, so it's smooth
  // and cheap); the card under the pointer is highlighted as the drop target. We
  // commit the reorder only on release — no mid-drag reflow, no localStorage
  // churn — and the grid's flip animation settles the card into its new slot.
  // Pointer-based → works on touch and mouse. No library.
  let draggingId = $state<string | null>(null)
  let overId = $state<string | null>(null)
  let dragDX = $state(0)
  let dragDY = $state(0)
  let startX = 0
  let startY = 0
  function startDrag(e: PointerEvent, id: string) {
    draggingId = id
    overId = null
    startX = e.clientX
    startY = e.clientY
    dragDX = 0
    dragDY = 0
    // Capture keeps the drag tracking when the finger leaves the handle, but a
    // pointer that is no longer active makes it throw — and an uncaught throw
    // here would skip the listeners below, leaving a card that lifts and then
    // never follows or drops. Same guard, same reason, as Slider.svelte.
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    } catch {
      /* non-fatal: the window listeners below still drive the drag */
    }
    window.addEventListener('pointermove', onDragMove)
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', cancelDrag)
  }
  function onDragMove(e: PointerEvent) {
    if (!draggingId) return
    dragDX = e.clientX - startX
    dragDY = e.clientY - startY
    // The dragged card has pointer-events:none, so elementFromPoint sees the card
    // beneath it — that's the drop target to highlight.
    const t = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)
      ?.closest<HTMLElement>('[data-devid]')?.dataset.devid
    overId = t && t !== draggingId ? t : null
  }
  function endDrag() {
    if (draggingId && overId) {
      // Reorder within the *full* global order (not the filtered view) so a drag
      // inside a room keeps every other device in place.
      const ids = orderDevices(get(devices), get(order)).map((d) => d.id)
      moveDevice(ids, draggingId, overId)
    }
    cancelDrag()
  }
  function cancelDrag() {
    draggingId = null
    overId = null
    dragDX = 0
    dragDY = 0
    window.removeEventListener('pointermove', onDragMove)
    window.removeEventListener('pointerup', endDrag)
    window.removeEventListener('pointercancel', cancelDrag)
  }
  // The drag-lift visual (transform + shadow) goes on an INNER wrapper, never on
  // the grid item itself: the masonry action writes grid-row-end/align-self to the
  // grid item's inline style, and a `style={…}` binding there would clobber it on
  // every drag frame (collapsing the card). Stacking (relative z-50) is applied to
  // the grid item via a class instead, which leaves its inline style untouched.
  function dragStyle(id: string): string {
    if (draggingId !== id) return ''
    return `transform: translate(${dragDX}px, ${dragDY}px) scale(1.03); transition: none; pointer-events: none; cursor: grabbing; box-shadow: 0 22px 50px -12px rgba(2,6,23,.5);`
  }

  // Foregrounding can emit visibilitychange, pageshow and online almost at once.
  // Coalesce them into one refresh + socket recycle so resume never starts a
  // small storm of duplicate REST requests and short-lived sockets.
  let resumeTimer: ReturnType<typeof setTimeout> | undefined
  let started = false
  function scheduleResume() {
    if (document.visibilityState !== 'visible') return
    clearTimeout(resumeTimer)
    resumeTimer = setTimeout(() => {
      resumeTimer = undefined
      if (document.visibilityState === 'visible') startOrResume()
    }, 100)
  }
  function cancelScheduledResume() {
    clearTimeout(resumeTimer)
    resumeTimer = undefined
  }
  function onVisibility() {
    if (document.visibilityState === 'visible') scheduleResume()
    else onPageHide()
  }
  function onPageShow(event: PageTransitionEvent) {
    // A fresh document already refreshes in onMount. pageshow matters when the
    // browser restores this mounted instance from its back/forward cache.
    if (event.persisted) scheduleResume()
  }
  function onPageHide() {
    cancelScheduledResume()
    cancelDrag()
    suspend()
  }

  function refreshDevices(after?: () => void) {
    initialRefreshDone = false
    return refresh('background')
      .then((loaded) => {
        if (loaded) after?.()
      })
      .finally(() => {
        initialRefreshDone = true
      })
  }

  async function manualRefresh() {
    if (refreshing) return
    refreshing = true
    try {
      // A fast/no-poll refresh can finish before the browser paints one frame.
      // Keep only the visual feedback alive briefly; the backend remains instant.
      await Promise.all([
        refresh(true),
        new Promise<void>((resolve) => setTimeout(resolve, manualRefreshFeedbackMs)),
      ])
    } finally {
      refreshing = false
    }
  }

  // Manifest shortcuts (long-press / jump-list) launch the app at /?do=all_off|all_on.
  // Fire the matching power command at every switchable device, then strip the
  // param before waiting for an authenticated device list so a reload cannot
  // replay a pending shortcut.
  function takeLaunchAction(): (() => void) | undefined {
    const params = new URLSearchParams(location.search)
    const action = params.get('do')
    if (action !== 'all_off' && action !== 'all_on') return
    params.delete('do')
    const qs = params.toString()
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + location.hash)
    return () => {
      const want = action === 'all_off' ? 'off' : 'on'
      for (const d of get(devices)) {
        if (d.capabilities.includes('switch')) void command(d.id, want)
      }
    }
  }

  function reloadChangedAccount() {
    const stored = getStoredToken()
    if (stored === undefined || stored === token) return false
    suspend()
    forgetAccountState()
    location.reload()
    return true
  }

  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key === 'setu.token') reloadChangedAccount()
  }

  function startOrResume() {
    if (reloadChangedAccount()) return
    if (started) {
      resume()
      return
    }
    started = true
    void refreshDevices(takeLaunchAction())
    void loadSession()
    connect()
  }

  onMount(() => {
    if (document.visibilityState === 'visible') startOrResume()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('storage', onStorage)
    window.addEventListener('online', scheduleResume)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('pagehide', onPageHide)
  })

  // Clean up listeners and the socket so nothing leaks (matters on mobile).
  onDestroy(() => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('online', scheduleResume)
    window.removeEventListener('pageshow', onPageShow)
    window.removeEventListener('pagehide', onPageHide)
    onPageHide()
  })

  function saveToken() {
    token = tokenDraft.trim()
    // Drop the previous account's cached devices before anything paints from
    // them (see forgetAccountState).
    forgetAccountState()
    setToken(token)
    showSettings = false
    void refreshDevices()
    // A different token can be a different person with different permissions.
    void loadSession()
    // Drop any existing socket first: it authenticated with the previous
    // token, and connect() alone deliberately refuses to replace a live one
    // (the one-socket rule in store.ts).
    disconnect()
    connect()
  }

  function rememberSettingsScroll() {
    settingsScrollY = window.scrollY
  }

  function openSettings(event: MouseEvent) {
    tokenDraft = token
    openDevicesOnSettingsMount = false
    // Pointer activation captures on pointerdown, before focus can move the
    // viewport. Keyboard/programmatic activation has no pointerdown.
    if (event.detail === 0) rememberSettingsScroll()
    showSettings = true
  }

  function openDeviceSettings(event: MouseEvent) {
    openSettings(event)
    openDevicesOnSettingsMount = true
  }

  function focusSettingsOnMount(node: HTMLElement) {
    // Settings deliberately starts on its dialog so the access-token field
    // never opens the mobile keyboard. Other dialogs keep their own autofocus.
    queueMicrotask(() => {
      if (node.isConnected) node.focus({ preventScroll: true })
    })
  }

  function closeSearch() {
    searching = false
    query = ''
  }
  function focusOnMount(node: HTMLInputElement) {
    node.focus()
  }
  function onWindowKey(e: KeyboardEvent) {
    signalActivity()
    if (e.key !== 'Escape') return
    if (showSettings && !activeSettingsTool) showSettings = false
    else if (searching) closeSearch()
    else if (organizing) organizing = false
  }

  const statusLabel: Record<ConnectionStatus, string> = {
    connecting: 'Connecting…',
    online: 'Live',
    offline: 'Offline',
    unauthorized: 'Locked',
  }
  const statusDot: Record<ConnectionStatus, string> = {
    connecting: 'bg-amber-400',
    online: 'bg-emerald-400',
    offline: 'bg-rose-400',
    unauthorized: 'bg-rose-400',
  }
  // No token is a neutral signed-out state. Reserve "Locked" for a token the
  // server actually rejected, rather than showing an error before any attempt.
  let visibleStatusLabel = $derived(token ? statusLabel[$connection] : 'Not connected')
  let visibleStatusDot = $derived(token ? statusDot[$connection] : 'bg-ink/30')
  let visibleStatusPulses = $derived(
    Boolean(token) && ($connection === 'connecting' || $connection === 'online'),
  )

  const iconBtn =
    'grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink/5 text-ink/70 transition hover:bg-ink/10 hover:text-ink disabled:cursor-wait disabled:opacity-50 min-[360px]:h-9 min-[360px]:w-9'
  const chip = 'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition'
  // Cards use two fixed, usable widths rather than stretching continuously with
  // portrait windows: 288px at the 320px minimum viewport, then 320px.
  const deviceGrid =
    'grid justify-center gap-4 [grid-template-columns:repeat(auto-fit,288px)] min-[352px]:[grid-template-columns:repeat(auto-fit,320px)]'
  const skeletonCards = [0, 1, 2, 3]
</script>

<svelte:window onkeydown={onWindowKey} onpointerdown={signalActivity} />

<div class="app-shell min-h-[100dvh] min-w-[320px]">
  <!-- One cohesive, full-width, sticky frosted app bar. -->
  <header
    class="sticky top-0 z-20 border-b border-ink/10 bg-[rgb(var(--page))]/80 backdrop-blur-xl"
    style="padding-top: max(0.6rem, env(safe-area-inset-top))"
  >
    <div class="mx-auto max-w-3xl px-4 lg:max-w-5xl xl:max-w-7xl">
      <div class="flex h-14 items-center gap-1 min-[360px]:gap-2">
        {#if searching}
          <svg class="h-5 w-5 shrink-0 text-ink/40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input
            class="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink/40"
            type="search"
            placeholder="Search devices…"
            bind:value={query}
            use:focusOnMount
            aria-label="Search devices"
          />
          <button onclick={closeSearch} class={iconBtn} aria-label="Close search">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        {:else}
          <div class="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-indigo-500 to-fuchsia-500 shadow-lg shadow-indigo-500/30">
            <svg class="h-5 w-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M3 16h18" /><path d="M5 16a7 7 0 0114 0" /><path d="M12 9v7M8 12.5V16M16 12.5V16" />
            </svg>
          </div>
          <h1 class="hidden text-lg font-semibold tracking-tight min-[360px]:block">सेतु</h1>
          <span
            class="flex items-center gap-1.5 rounded-full bg-ink/5 px-2.5 py-1 text-xs text-ink/60"
            title={visibleStatusLabel}
          >
            <span class="relative flex h-2 w-2">
              {#if visibleStatusPulses}
                <span class="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 {visibleStatusDot}"></span>
              {/if}
              <span class="relative inline-flex h-2 w-2 rounded-full {visibleStatusDot}"></span>
            </span>
            <!-- status always visible; the precise "· Xs ago" stays for sm+ to save width on phones -->
            <span>{visibleStatusLabel}</span>{#if agoLabel}<span class="hidden sm:inline">&nbsp;· {agoLabel}</span>{/if}
          </span>

          <div class="ml-auto flex items-center gap-1 min-[360px]:gap-1.5">
            {#if organizing}
              <button
                type="button"
                onclick={() => (organizing = false)}
                class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-indigo-500 px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-600"
                aria-label="Done arranging devices"
              >
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
                Done
              </button>
            {:else}
              {#if hasDevices}
                <button
                  onclick={manualRefresh}
                  class={iconBtn}
                  disabled={refreshing}
                  aria-label={refreshing ? 'Refreshing device status' : 'Refresh device status'}
                  title={refreshing ? 'Refreshing…' : 'Refresh'}
                >
                  {#if refreshing}
                    <svg class="h-5 w-5 origin-center animate-spin motion-reduce:animate-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 10-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
                  {:else}
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 10-2.3 5.7" /><path d="M20 4v7h-7" /></svg>
                  {/if}
                </button>
                <button onclick={() => (searching = true)} class={iconBtn} aria-label="Search devices">
                  <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" />
                  </svg>
                </button>
              {/if}
              <button
                onpointerdown={rememberSettingsScroll}
                onclick={openSettings}
                class={iconBtn}
                aria-label="Settings"
              >
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z" />
                </svg>
              </button>
            {/if}
          </div>
        {/if}
      </div>

      <!-- Room filter chips: present in every mode once devices are grouped, so the
           header height never changes (no card jump on search / organize). -->
      {#if hasDevices && roomNames.length}
        <div class="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-2 [&::-webkit-scrollbar]:hidden" style="scrollbar-width:none">
          <button onclick={() => (activeRoom = '')} class="{chip} {activeRoom === '' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'bg-ink/5 text-ink/60 hover:bg-ink/10'}">All</button>
          {#each roomNames as room (room)}
            <button onclick={() => (activeRoom = activeRoom === room ? '' : room)} class="{chip} {activeRoom === room ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'bg-ink/5 text-ink/60 hover:bg-ink/10'}">{room}</button>
          {/each}
        </div>
      {/if}
    </div>
  </header>

  <div class="mx-auto max-w-3xl px-4 pb-16 pt-4 lg:max-w-5xl xl:max-w-7xl">
    {#if needsToken}
      <div in:fade={{ duration: 200 }} class="mx-auto mt-12 w-full max-w-sm rounded-3xl border border-ink/10 bg-ink/[0.06] p-6 text-center backdrop-blur-xl">
        <div class="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-ink/10">
          <svg class="h-6 w-6 text-ink/80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <rect x="4" y="11" width="16" height="9" rx="2" />
            <path d="M8 11V7a4 4 0 118 0v4" />
          </svg>
        </div>
        <h2 class="text-lg font-semibold">Connect to Setu</h2>
        <p class="mt-1 text-sm text-ink/50">Enter your access token — the one Setu was started with (<code class="rounded bg-ink/10 px-1">SETU_TOKEN</code>), or the one you were given.</p>
        <input
          class="mt-4 w-full rounded-xl border border-ink/10 bg-ink/5 px-4 py-2.5 text-center outline-none ring-indigo-400/50 focus:ring-2"
          type="password"
          placeholder="access token"
          bind:value={tokenDraft}
          onkeydown={(e) => e.key === 'Enter' && saveToken()}
        />
        <button
          onclick={saveToken}
          class="mt-3 w-full rounded-xl bg-gradient-to-r from-indigo-500 to-fuchsia-500 py-2.5 font-medium text-white shadow-lg shadow-indigo-500/30 transition hover:opacity-95 active:scale-[0.99]"
        >
          Connect
        </button>
      </div>
    {:else if $devices.length === 0 && !stalled && (!initialRefreshDone || $connection === 'connecting')}
      <!-- Cold start with no cache: paint card-shaped placeholders immediately. -->
      <main
        in:fade={{ duration: 180 }}
        class={deviceGrid}
        aria-label="Loading devices"
        aria-busy="true"
      >
        {#each skeletonCards as n (n)}
          <article class="rounded-3xl border border-ink/10 bg-ink/[0.06] p-5 backdrop-blur-xl">
            <div class="animate-pulse">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0 flex-1">
                  <div class="h-5 w-2/3 rounded-full bg-ink/10"></div>
                  <div class="mt-2 h-3 w-1/3 rounded-full bg-ink/10"></div>
                </div>
                <div class="h-8 w-14 rounded-full bg-ink/10"></div>
              </div>
              <div class="mt-6 space-y-4">
                <div class="h-4 w-full rounded-full bg-ink/10"></div>
                <div class="h-9 w-full rounded-2xl bg-ink/10"></div>
                <div class="grid grid-cols-4 gap-2">
                  <div class="h-8 rounded-xl bg-ink/10"></div>
                  <div class="h-8 rounded-xl bg-ink/10"></div>
                  <div class="h-8 rounded-xl bg-ink/10"></div>
                  <div class="h-8 rounded-xl bg-ink/10"></div>
                </div>
              </div>
            </div>
          </article>
        {/each}
      </main>
    {:else if $devices.length === 0 && ($connection === 'offline' || $connection === 'connecting')}
      <!-- Can't reach the server and nothing cached: say so, don't show blank. -->
      <div in:fade={{ duration: 200 }} class="flex flex-1 flex-col items-center justify-center py-20 text-center">
        <div class="grid h-16 w-16 place-items-center rounded-3xl bg-rose-500/10 ring-1 ring-rose-500/20">
          <svg class="h-8 w-8 text-rose-500 dark:text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M1 1l22 22" /><path d="M16.7 11.1A6.6 6.6 0 0121 12.5M5 12.5a6.6 6.6 0 014.4-1.9M2 8.8A11 11 0 016.2 6.7M22 8.8a11 11 0 00-6.3-2.6 11 11 0 00-3 .1M8.5 15.9a3.5 3.5 0 014.7.3" /><path d="M12 20h.01" />
          </svg>
        </div>
        <h2 class="mt-4 text-lg font-semibold">Can’t reach Setu</h2>
        <p class="mt-1.5 max-w-xs text-sm leading-relaxed text-ink/50">
          {$lastError || 'The Setu server isn’t responding. Check that it’s running and that you’re on the same network.'}
        </p>
        <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            onclick={resume}
            class="rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-5 py-2 text-sm font-medium text-white shadow-lg shadow-indigo-500/30 transition hover:opacity-95 active:scale-[0.99]"
          >
            Retry
          </button>
          <a
            href="/api/recover"
            class="rounded-full border border-ink/10 bg-ink/5 px-3 py-2 text-xs font-medium text-ink/60 transition hover:bg-ink/10 hover:text-ink"
          >
            Fix app cache
          </a>
        </div>
      </div>
    {:else if $devices.length === 0}
      <div in:fade={{ duration: 200 }} class="flex flex-1 flex-col items-center justify-center py-20 text-center">
        <div class="grid h-20 w-20 place-items-center rounded-3xl bg-ink/5 ring-1 ring-ink/10">
          <svg class="h-10 w-10 text-ink/40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
            <path d="M3 16h18" />
            <path d="M5 16a7 7 0 0114 0" />
            <path d="M12 9v7M8 12.5V16M16 12.5V16" />
          </svg>
        </div>
        {#if canModify}
          <h2 class="mt-5 text-xl font-semibold">No devices yet</h2>
          <p class="mt-2 max-w-xs text-sm leading-relaxed text-ink/50">
            Scan your network for devices, or add one by hand. Nothing to edit, nothing to restart.
          </p>
          <button
            onclick={openDeviceSettings}
            class="mt-4 rounded-full bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-5 py-2 text-sm font-medium text-white shadow-lg shadow-indigo-500/30 transition hover:opacity-95 active:scale-[0.99]"
          >
            Add a device
          </button>
        {:else}
          <!-- This account has devices it may use, or it has none shared with it
               yet. Offering "Add a device" here would be a button the server
               refuses. -->
          <h2 class="mt-5 text-xl font-semibold">Nothing shared with you yet</h2>
          <p class="mt-2 max-w-xs text-sm leading-relaxed text-ink/50">
            Ask whoever set up Setu to share a device with your account, and it will appear here.
          </p>
        {/if}
      </div>
    {:else if displayDevices.length === 0}
      <div in:fade={{ duration: 150 }} class="flex flex-col items-center justify-center py-16 text-center">
        <p class="text-sm text-ink/50">No devices match your filter.</p>
        <button
          onclick={() => {
            query = ''
            activeRoom = ''
          }}
          class="mt-3 rounded-full bg-ink/5 px-4 py-1.5 text-xs font-medium text-ink/70 transition hover:bg-ink/10"
        >
          Clear filters
        </button>
      </div>
    {:else}
      <!-- Cards stay fixed while the window changes: 288px at the app's 320px
           minimum viewport, and 320px once there is room for the regular card.
           Only the column count changes after that.
           `use:masonry` packs cards tightly column-by-column so an expanded
           (tall) card doesn't leave a gap beside the short ones — see masonry.ts.
           (The action owns grid-auto-rows, so without it this stays a normal grid.) -->
      <main
        class={deviceGrid}
        use:masonry
      >
        {#each displayDevices as device, i (device.id)}
          <div
            data-devid={device.id}
            class="rounded-3xl {overId === device.id ? 'ring-2 ring-indigo-400/80' : ''} {draggingId === device.id ? 'relative z-50' : ''}"
            in:fly={{ y: 16, duration: 280, delay: Math.min(i * 45, 270) }}
            animate:flip={{ duration: 220 }}
          >
            <!-- Inner wrapper carries the drag-lift transform so the grid item's
                 inline style stays owned by the masonry action (see dragStyle). -->
            <div class="rounded-3xl" style={dragStyle(device.id)}>
            {#if organizing}
              <div class="mb-2 flex items-center gap-2">
                <button
                  type="button"
                  onpointerdown={(e) => startDrag(e, device.id)}
                  aria-label={`Drag to reorder ${device.name || device.id}`}
                  class="grid h-9 w-9 shrink-0 cursor-grab touch-none place-items-center rounded-xl bg-ink/10 text-ink/50 transition hover:bg-ink/15 hover:text-ink/70 active:cursor-grabbing"
                >
                  <svg class="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" />
                    <circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" />
                    <circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" />
                  </svg>
                </button>
                <input
                  list="setu-rooms"
                  class="h-9 min-w-0 flex-1 rounded-xl border border-ink/10 bg-ink/5 px-3 text-sm text-ink/80 outline-none ring-indigo-400/50 placeholder:text-ink/40 focus:ring-2"
                  type="text"
                  maxlength="24"
                  placeholder="Room (e.g. Living room)"
                  value={$rooms[device.id] ?? ''}
                  onchange={(e) => setRoom(device.id, e.currentTarget.value.trim())}
                  aria-label={`Room for ${device.name || device.id}`}
                />
              </div>
            {/if}
            <DeviceCard {device} collapsed={organizing} />
            </div>
          </div>
        {/each}
      </main>
      <datalist id="setu-rooms">
        {#each roomNames as room (room)}<option value={room}></option>{/each}
      </datalist>
    {/if}
  </div>
</div>

{#if $lastError && !needsToken}
  <div
    in:fly={{ y: 20, duration: 200 }}
    out:fade
    class="fixed inset-x-0 z-20 mx-auto w-fit max-w-[90vw] rounded-full border border-rose-500/30 bg-rose-500/15 px-4 py-2 text-sm text-rose-700 backdrop-blur-md dark:border-rose-400/30 dark:bg-rose-500/20 dark:text-rose-100"
    style="bottom: calc(env(safe-area-inset-bottom, 0px) + 1.5rem)"
  >
    {$lastError}
  </div>
{/if}

{#if showSettings}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="settings-backdrop fixed inset-0 z-30 grid place-items-center overflow-hidden overscroll-none"
    transition:fade={{ duration: 150 }}
    onclick={(e) => e.target === e.currentTarget && (showSettings = false)}
  >
    <div
      class="settings-dialog w-full max-w-sm overflow-y-auto overscroll-contain rounded-3xl bg-panel p-6 shadow-2xl outline-none"
      role="dialog"
      aria-modal={activeSettingsTool === ''}
      aria-label="Settings"
      tabindex="-1"
      use:focusSettingsOnMount
      use:trapFocus={activeSettingsTool === ''}
    >
      <div class="flex items-center gap-2">
        <div class="min-w-0 flex-1">
          <h2 class="text-lg font-semibold">Settings</h2>
          {#if accountName}
            <p class="truncate text-xs text-ink/45">
              Signed in as {accountName}{isAdmin ? '' : canModify ? ' · manager' : ' · control only'}
            </p>
          {/if}
        </div>
        <button type="button" onclick={() => (showSettings = false)} class="grid h-8 w-8 place-items-center rounded-full bg-ink/5 text-ink/60 transition hover:bg-ink/10" aria-label="Close settings">×</button>
      </div>
      <label class="mt-4 block text-sm text-ink/60" for="token-input">Access token</label>
      <input
        id="token-input"
        class="mt-1.5 w-full rounded-xl border border-ink/10 bg-ink/5 px-4 py-2.5 outline-none ring-indigo-400/50 focus:ring-2"
        type="password"
        autocomplete="off"
        placeholder="access token"
        bind:value={tokenDraft}
        onkeydown={(e) => e.key === 'Enter' && saveToken()}
      />
      <button
        type="button"
        onclick={saveToken}
        class="mt-2 w-full rounded-xl bg-gradient-to-r from-indigo-500 to-fuchsia-500 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-500/30 transition hover:opacity-95"
      >
        Save token
      </button>

      <span class="mt-4 flex items-center justify-between gap-2 text-sm text-ink/60">
        <span>Theme</span>
        <span class="text-xs text-ink/40">Applies immediately</span>
      </span>
      <div class="mt-1.5 grid grid-cols-3 gap-1 rounded-xl bg-ink/5 p-1">
        {#each themes as t (t)}
          <button
            onclick={() => chooseTheme(t)}
            aria-pressed={themeChoice === t}
            class="rounded-lg py-2 text-sm font-medium capitalize transition
                   {themeChoice === t ? 'bg-panel text-ink shadow-sm' : 'text-ink/55 hover:text-ink/80'}"
          >
            {t}
          </button>
        {/each}
      </div>

      <span class="mt-4 block text-sm text-ink/60">Device tools</span>
      <div class="mt-1.5 space-y-1.5">
        <!-- Managing which devices exist needs the "modify" permission; the
             server refuses it either way, so an account that cannot do it is not
             offered the screen. Not gated on hasDevices: an empty install is
             exactly when you scan. -->
        {#if canModify}
          <Devices
            disabled={needsToken}
            startOpen={openDevicesOnSettingsMount}
            canRemove={isAdmin}
            onmodalchange={(open) => setSettingsTool('devices', open)}
          />
        {/if}
        <button
          type="button"
          onclick={() => {
            organizing = true
            showSettings = false
          }}
          disabled={!hasDevices}
          aria-pressed={organizing}
          class="flex w-full items-center gap-3 rounded-xl bg-ink/5 px-3 py-2.5 text-left transition hover:bg-ink/10 disabled:opacity-40"
        >
          <span class="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-500/10 text-indigo-500 dark:text-indigo-300">
            <svg class="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-medium text-ink/75">Arrange devices</span>
            <span class="block text-xs text-ink/40">Order devices and assign rooms</span>
          </span>
          <span class="text-lg text-ink/30" aria-hidden="true">›</span>
        </button>
        <RoomControls
          disabled={$connection !== 'online'}
          onmodalchange={(open) => setSettingsTool('rooms', open)}
        />
        <Scenes
          disabled={$connection !== 'online'}
          onmodalchange={(open) => setSettingsTool('scenes', open)}
        />
        <Automations
          disabled={$connection !== 'online'}
          {canModify}
          {isAdmin}
          onmodalchange={(open) => setSettingsTool('automations', open)}
        />
        <DeviceDiagnostics
          disabled={!hasDevices}
          onmodalchange={(open) => setSettingsTool('diagnostics', open)}
        />
      </div>

      {#if canManageUsers}
        <span class="mt-4 block border-t border-ink/10 pt-4 text-sm text-ink/60">Administration</span>
        <div class="mt-1.5">
          <Users
            disabled={needsToken}
            onmodalchange={(open) => setSettingsTool('people', open)}
          />
        </div>
      {/if}

      {#if !isStandalone}
        <span class="mt-4 block text-sm text-ink/60">Install</span>
        {#if $canInstall}
          <button
            onclick={promptInstall}
            class="mt-1.5 w-full rounded-xl bg-ink/5 py-2.5 text-sm font-medium text-ink/80 transition hover:bg-ink/10"
          >
            Install Setu as an app
          </button>
        {:else if isIOS}
          <p class="mt-1.5 text-xs leading-relaxed text-ink/50">
            In Safari, tap the Share button, then “Add to Home Screen”.
          </p>
        {:else if !secureContext}
          <p class="mt-1.5 text-xs leading-relaxed text-ink/50">
            Installing needs a secure (HTTPS) connection. Serve Setu over HTTPS — set
            <code class="rounded bg-ink/10 px-1">SETU_TLS_CERT</code> and
            <code class="rounded bg-ink/10 px-1">SETU_TLS_KEY</code>, or reach it via Tailscale.
          </p>
        {:else}
          <p class="mt-1.5 text-xs leading-relaxed text-ink/50">
            Use your browser’s menu to install (look for “Install” or “Add to Home Screen”).
          </p>
        {/if}
      {/if}

      <!-- A backup reads and rewrites the whole installation — including devices
           a given account may not even see — so it stays with the administrator. -->
      {#if isAdmin}
        <BackupRestore />
      {/if}

      <div class="mt-4 border-t border-ink/10 pt-4">
        <button
          onclick={() => (confirmReset ? resetApp() : (confirmReset = true))}
          class="w-full rounded-xl py-2.5 text-sm font-medium transition
                 {confirmReset
            ? 'bg-rose-500 text-white hover:bg-rose-600'
            : 'bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300'}"
        >
          {confirmReset ? 'Tap again to reset everything' : 'Reset app'}
        </button>
        <p class="mt-1.5 text-xs leading-relaxed text-ink/40">
          Clears scenes, rooms, favourites, layout and theme on this device. Your access token stays, so you won’t need to sign in again.
        </p>
      </div>
    </div>
  </div>
{/if}
