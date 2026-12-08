import assert from 'node:assert/strict'
import { before, after, test } from 'node:test'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { chromium } from 'playwright'

const root = resolve('..')
const artifacts = resolve('test-results/application')
let work, browser
const processes = new Set()

before(async () => {
  await mkdir(artifacts, { recursive: true })
  work = await mkdtemp(join(tmpdir(), 'setu-browser-'))
  const go = process.env.SETU_TEST_GO || 'go'
  execFileSync(go, ['build', '-o', join(work, 'setu'), './cmd/setu'], { cwd: root, stdio: 'inherit' })
  execFileSync(go, ['test', '-c', '-o', join(work, 'harness'), './internal/api'], { cwd: root, stdio: 'inherit' })
  browser = await chromium.launch()
})

after(async () => {
  for (const child of processes) await stop(child)
  await browser?.close()
  if (work) await rm(work, { recursive: true, force: true })
})

async function stop(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const exit = once(child, 'exit')
    child.kill('SIGTERM')
    const timer = setTimeout(() => child.kill('SIGKILL'), 12_000)
    try { const [code] = await exit; assert.equal(code, 0, child.output) } finally { clearTimeout(timer) }
  }
  processes.delete(child)
}

async function start(binary, state, port) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('SETU_')))
  const child = spawn(join(work, binary), binary === 'harness' ? ['-test.run=^TestBrowserHarness$', '-test.timeout=5m'] : [], {
    cwd: root, env: { ...env, SETU_TEST_BROWSER: '1', SETU_TEST_STATE_DIR: state,
      SETU_TOKEN: 'browser-test-admin', SETU_STATE_DIR: state, SETU_INTERFACE: '127.0.0.1',
      SETU_PORT: String(port || 8080), SETU_POLL_INTERVAL: '0s' },
  })
  processes.add(child)
  child.output = ''
  const origin = await new Promise((yes, no) => {
    const timer = setTimeout(() => no(new Error(`server start timeout: ${child.output}`)), 15_000)
    const data = chunk => {
      child.output += chunk.toString()
      const match = child.output.match(/SETU_TEST_ORIGIN=(http:\/\/[^\s]+)/)
      if (match || (binary === 'setu' && child.output.includes('setu listening'))) {
        clearTimeout(timer); yes(match?.[1] || `http://127.0.0.1:${port}`)
      }
    }
    child.stdout.on('data', data); child.stderr.on('data', data)
    child.once('error', error => { clearTimeout(timer); no(error) })
    child.once('exit', code => { clearTimeout(timer); no(new Error(`server exited ${code}: ${child.output}`)) })
  })
  return { child, origin }
}

async function api(origin, path, method = 'GET', body, token = 'browser-test-admin', status = 200) {
  const response = await fetch(origin + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  assert.equal(response.status, status, `${method} ${path}: ${await response.clone().text()}`)
  return response.status === 204 ? undefined : response.json()
}

async function contextFor(origin, token = 'browser-test-admin') {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await context.addInitScript(({ token }) => {
    if (!localStorage.getItem('setu.token')) localStorage.setItem('setu.token', token)
  }, { token })
  await context.tracing.start({ screenshots: true, snapshots: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin)
  return { context, page, errors }
}

test('shipping binary embeds the built app, enforces auth, registers all drivers and shuts down cleanly', { timeout: 60_000 }, async () => {
  const listener = createServer()
  listener.listen(0, '127.0.0.1'); await once(listener, 'listening')
  const port = listener.address().port
  await new Promise(resolve => listener.close(resolve))
  const state = join(work, 'shipping-state')
  const { child, origin } = await start('setu', state, port)
  try {
    assert.equal((await fetch(origin + '/healthz')).status, 200)
    assert.equal((await fetch(origin + '/api/session')).status, 401)
    assert.equal((await api(origin, '/api/session')).admin, true)
    assert.deepEqual(await api(origin, '/api/devices'), [])
    const types = await api(origin, '/api/device-types')
    assert.deepEqual(types.map(t => `${t.brand}/${t.driver}`).sort(), ['Atomberg/fan', 'Atomberg/fan_light', 'Samsung/tizen', 'WiZ/color_bulb', 'WiZ/tunable_white', 'WoL/device'].sort())
    const html = await (await fetch(origin)).text()
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^" ]+)"/g)].map(match => match[1])
    assert.ok(assets.some(path => path.endsWith('.js')), 'production entry JS was not embedded')
    for (const path of assets) {
      const response = await fetch(origin + path)
      assert.equal(response.status, 200)
      assert.match(response.headers.get('cache-control'), /immutable/)
    }
    assert.equal((await fetch(origin + '/assets/missing.js')).status, 404)
    assert.equal((await fetch(origin + '/api/recover')).status, 200)
    const { context, page, errors } = await contextFor(origin)
    try {
      await page.getByRole('button', { name: 'Settings', exact: true }).waitFor()
      await page.getByRole('heading', { name: 'No devices yet' }).waitFor()
      const secondTab = await context.newPage()
      await secondTab.goto(origin)
      await secondTab.evaluate(() => localStorage.setItem('setu.token', 'expired-fixture'))
      await page.getByRole('heading', { name: 'Connect to Setu' }).waitFor()
      await secondTab.close()
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  } finally { await stop(child) }
})

test('built browser, real API, devices, grants, events and persisted restart agree', { timeout: 120_000 }, async () => {
  const state = join(work, 'journey-state')
  let server = await start('harness', state)
  const { context, page, errors } = await contextFor(server.origin)
  let guestContext
  try {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: /^Devices/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Devices', exact: true })
    await dialog.getByRole('button', { name: /Add by hand/ }).click()
    await dialog.getByRole('combobox', { name: 'Device type' }).selectOption('Light')
    await dialog.getByRole('combobox', { name: 'Device brand' }).selectOption('Fixture')
    await dialog.getByRole('combobox', { name: 'Device model' }).selectOption({ label: 'Test White Lamp' })
    await dialog.getByRole('textbox', { name: 'Device name', exact: true }).fill('Desk lamp')
    await dialog.getByRole('textbox', { name: 'MAC address' }).fill('02:00:00:00:00:01')
    const added = page.waitForResponse(r => r.url().endsWith('/api/devices') && r.request().method() === 'POST')
    await dialog.getByRole('button', { name: 'Add device', exact: true }).click()
    const lamp = await (await added).json()
    assert.equal(lamp.name, 'Desk lamp')
    const name = dialog.getByRole('textbox', { name: `Name for ${lamp.name}`, exact: true })
    await name.fill('Reading lamp')
    const renamed = page.waitForResponse(r => r.request().method() === 'PATCH')
    await name.press('Tab'); await renamed
    await dialog.getByRole('button', { name: 'Close devices' }).click()
    await page.getByRole('button', { name: 'Close settings' }).click()
    const commanded = page.waitForResponse(r => r.url().endsWith('/command'))
    await page.getByRole('switch', { name: 'Reading lamp', exact: true }).click()
    await commanded
    await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')
    assert.equal((await api(server.origin, '/api/devices'))[0].state.on, true)

    // Model a phone backgrounding the page, then returning after a change it
    // could not have heard on the suspended socket.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await api(server.origin, `/api/devices/${lamp.id}/command`, 'POST', { action: 'off' })
    assert.equal(await page.getByRole('switch', { name: 'Reading lamp' }).getAttribute('aria-checked'), 'true')
    const resumeRequests = []
    const recordResumeRequest = request => {
      const url = new URL(request.url())
      if (url.pathname === '/api/devices' || url.pathname === '/api/session') {
        resumeRequests.push(url.pathname + url.search)
      }
    }
    page.on('request', recordResumeRequest)
    const resumed = page.waitForResponse(r => r.url().endsWith('/api/devices?refresh=background'))
    const socket = page.waitForEvent('websocket')
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'visibilityState')
      document.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('online'))
    })
    assert.equal((await resumed).status(), 200)
    await socket
    await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false')
    assert.equal(await page.getByText('Setu did not respond within 8 seconds.').count(), 0)

    // Both foreground events belong to one resume. Once this later user
    // interaction completes, the reconnect must still have made one request each.
    // The account screen must expose a generated token until deliberately saved.
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: /^People/ }).click()
    const people = page.getByRole('dialog', { name: 'People', exact: true })
    page.off('request', recordResumeRequest)
    assert.deepEqual(resumeRequests.sort(), ['/api/devices?refresh=background', '/api/session'])
    await people.getByRole('button', { name: '+ Add person', exact: true }).click()
    await people.getByRole('textbox', { name: 'Name', exact: true }).fill('Guest')
    assert.equal(await people.getByRole('checkbox').isChecked(), false)
    await people.getByRole('checkbox', { name: /Reading lamp/ }).check()
    const created = page.waitForResponse(r => r.url().endsWith('/api/users') && r.request().method() === 'POST')
    await people.getByRole('button', { name: 'Create and show token' }).click()
    const guest = await (await created).json()
    await people.getByText(guest.token, { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    assert.equal(await people.isVisible(), true)
    assert.equal(await people.getByRole('button', { name: 'Save or dismiss token before closing people' }).isDisabled(), true)
    await people.getByRole('button', { name: 'I’ve saved it' }).click()
    await people.getByRole('button', { name: 'Close people' }).click()
    await page.getByRole('button', { name: 'Close settings' }).click()

    const guestBrowser = await contextFor(server.origin, guest.token)
    guestContext = guestBrowser.context
    await guestBrowser.page.getByRole('switch', { name: 'Reading lamp' }).waitFor()
    await api(server.origin, `/api/devices/${lamp.id}/command`, 'POST', { action: 'off' }, guest.token)
    await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false')
    await api(server.origin, `/api/devices/${lamp.id}`, 'DELETE', undefined, guest.token, 403)
    await api(server.origin, `/api/users/${guest.user.id}`, 'PATCH', { devices: [] })
    await guestBrowser.page.getByRole('switch', { name: 'Reading lamp' }).waitFor({ state: 'detached' })
    await api(server.origin, `/api/devices/${lamp.id}/command`, 'POST', { action: 'on' }, guest.token, 403)

    // Execute an actual server automation and observe its device event in the UI.
    const current = await api(server.origin, '/api/automations')
    const update = await api(server.origin, '/api/automations', 'PUT', { version: 1, revision: current.revision, paused: false, items: [{ id: 'night', name: 'Night', enabled: true, trigger: { type: 'webhook', webhook: {} }, actions: [{ device_id: lamp.id, action: 'on' }] }] })
    const hook = update.generated_tokens.night
    await api(server.origin, '/api/automation-hooks/night', 'POST', undefined, hook, 202)
    await page.waitForFunction(() => document.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'true')

    // The service worker must preserve the built shell and browser preferences offline.
    await page.evaluate(async () => { localStorage.setItem('setu.theme', 'dark'); await navigator.serviceWorker.ready })
    await page.reload(); await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    await context.setOffline(true); await page.reload()
    await page.getByRole('heading', { name: 'Reading lamp' }).waitFor()
    assert.equal(await page.evaluate(() => localStorage.getItem('setu.token')), 'browser-test-admin')
    await context.setOffline(false)
    const stored = JSON.parse(await readFile(join(state, 'setu.json'), 'utf8'))
    assert.equal(stored.devices[0].name, 'Reading lamp')
    assert.ok(!JSON.stringify(stored).includes(guest.token))
    await guestContext.close(); guestContext = undefined
    await context.close()
    await stop(server.child)
    server = await start('harness', state)
    assert.equal((await api(server.origin, '/api/devices'))[0].name, 'Reading lamp')
    assert.equal((await api(server.origin, '/api/automations')).items[0].id, 'night')
    assert.deepEqual(await api(server.origin, '/api/devices', 'GET', undefined, guest.token), [])
    assert.deepEqual(errors, [])
    assert.deepEqual(guestBrowser.errors, [])
  } catch (error) {
    if (!page.isClosed()) {
      await page.screenshot({ path: join(artifacts, 'journey-failure.png') })
      await context.tracing.stop({ path: join(artifacts, 'journey-trace.zip') })
    }
    throw error
  } finally { await guestContext?.close(); await context.close(); await stop(server.child) }
})

test('built mobile UI captures and replays a scene, exports backup and restores it across restart', { timeout: 90_000 }, async () => {
  const state = join(work, 'backup-state')
  let server = await start('harness', state)
  const lamp = await api(server.origin, '/api/devices', 'POST', { brand: 'Fixture', driver: 'white', name: 'Backup lamp', mac: '02:00:00:00:00:02' }, undefined, 201)
  await api(server.origin, `/api/devices/${lamp.id}/command`, 'POST', { action: 'on' })
  await api(server.origin, `/api/devices/${lamp.id}/command`, 'POST', { action: 'set_brightness', value: 55 })
  const { context, page, errors } = await contextFor(server.origin)
  try {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    const box = await settings.boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 320)
    assert.ok(box.y >= 0 && box.y + box.height <= 640)
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).position), 'fixed')
    await page.getByRole('button', { name: /^Scenes/ }).click()
    await page.getByRole('button', { name: 'New scene', exact: true }).click()
    const draft = page.getByRole('dialog', { name: 'New scene', exact: true })
    assert.equal(await draft.getByRole('button', { name: 'Save scene', exact: true }).isDisabled(), true)
    await draft.getByRole('textbox', { name: 'Scene name' }).fill('Reading')
    await draft.getByRole('button', { name: 'Save scene', exact: true }).click()
    assert.equal(await settings.isVisible(), true)
    await api(server.origin, `/api/devices/${lamp.id}/command`, 'POST', { action: 'off' })
    await page.getByRole('button', { name: /^Scenes/ }).click()
    const replayed = page.waitForResponse(async r => r.url().endsWith('/command') && r.request().postDataJSON()?.action === 'set_brightness')
    await page.getByRole('dialog', { name: 'Scenes', exact: true }).getByRole('button', { name: 'Reading', exact: true }).click()
    await replayed
    const replay = (await api(server.origin, '/api/devices'))[0].state
    assert.equal(replay.on, true); assert.equal(replay.brightness, 55)

    const downloaded = page.waitForEvent('download')
    await settings.getByRole('button', { name: 'Download backup', exact: true }).click()
    const download = await downloaded
    const backupBytes = await readFile(await download.path())
    const backup = JSON.parse(backupBytes)
    assert.equal(backup.sections.devices[0].id, lamp.id)
    assert.equal(backup.sections.scenes[0].name, 'Reading')
    assert.ok(!backupBytes.toString().includes('browser-test-admin'))
    assert.equal(backup.sections.users, undefined)
    await api(server.origin, `/api/devices/${lamp.id}`, 'DELETE', undefined, undefined, 204)
    await settings.getByLabel('Restore one backup file').setInputFiles({ name: 'setu-backup.json', mimeType: 'application/json', buffer: backupBytes })
    await settings.getByText(/^Will restore:/).waitFor()
    const reloaded = page.waitForEvent('load')
    await settings.getByRole('button', { name: 'Restore backup', exact: true }).click()
    await reloaded
    await page.getByRole('heading', { name: 'Backup lamp', exact: true }).waitFor()
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('setu.scenes'))[0].name), 'Reading')
    assert.equal(await page.evaluate(() => localStorage.getItem('setu.token')), 'browser-test-admin')
    await context.close(); await stop(server.child)
    server = await start('harness', state)
    const restored = await api(server.origin, '/api/devices')
    assert.equal(restored.length, 1); assert.equal(restored[0].id, lamp.id)
    assert.deepEqual(errors, [])
  } catch (error) {
    if (!page.isClosed()) {
      await page.screenshot({ path: join(artifacts, 'backup-failure.png') })
      await context.tracing.stop({ path: join(artifacts, 'backup-trace.zip') })
    }
    throw error
  } finally { await context.close(); await stop(server.child) }
})
