import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { expect, test, vi } from 'vitest'
import { page } from 'vitest/browser'
import { controlledFetch, device } from '../helpers/runtime'

vi.mock('../../src/lib/store', () => ({ devices: writable([device('fan', {}, { capabilities: ['switch', 'speed', 'sleep', 'light', 'timer'], timer_options: [0, 1, 2, 6] })]) }))
vi.mock('../../src/lib/haptics', () => ({ haptics: { tap: vi.fn() } }))

async function editor(props: Record<string, unknown>, use: (net: ReturnType<typeof controlledFetch>) => Promise<void>) {
  const net = controlledFetch()
  const { default: Automations } = await import('../../src/lib/components/Automations.svelte')
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(Automations, { target, props }); flushSync()
  try {
    await page.getByRole('button', { name: /^Automations/ }).click()
    expect(net.calls[0].url).toBe('/api/automations')
    net.reply(0, { version: 1, revision: 7, paused: false, presence: true, items: [], runs: [] })
    await expect.element(page.getByText('Loading…')).not.toBeInTheDocument()
    await use(net)
  } finally { await unmount(app); target.remove() }
}

test('incomplete schedule, presence and recovery drafts cannot save', async () => {
  await editor({}, async ({ calls }) => {
    await page.getByRole('button', { name: '+ New automation', exact: true }).click()
    const save = page.getByRole('button', { name: 'Save', exact: true })
    await expect.element(save).toBeDisabled()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Evening')
    for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) await page.getByRole('button', { name: day, exact: true }).click()
    await expect.element(save).toBeDisabled()
    await page.getByRole('button', { name: 'Mon', exact: true }).click()
    await expect.element(save).toBeEnabled()
    await page.getByRole('button', { name: 'Presence', exact: true }).click()
    await expect.element(save).toBeDisabled()
    await page.getByRole('textbox', { name: 'MAC address to watch' }).fill('02:00:00:00:00:01')
    await expect.element(save).toBeEnabled()
    await page.getByRole('button', { name: 'Online', exact: true }).click()
    const minutes = page.getByRole('spinbutton', { name: 'minutes', exact: true })
    await minutes.fill('0'); await expect.element(save).toBeDisabled()
    await minutes.fill('1441'); await expect.element(save).toBeDisabled()
    await minutes.fill('1'); await expect.element(save).toBeEnabled()
    expect(calls).toHaveLength(1)
  })
})

test.each([
  ['set_timer', 'Timer duration', '6', 6],
  ['set_light', 'Light state', 'false', false],
  ['set_sleep', 'Sleep mode state', 'true', true],
] as const)('automation editor saves %s as a typed value with the current revision', async (action, label, pick, value) => {
  await editor({}, async ({ calls, reply }) => {
    await page.getByRole('button', { name: '+ New automation', exact: true }).click()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('  Evening  ')
    await page.getByRole('button', { name: 'Webhook', exact: true }).click()
    await page.getByRole('combobox', { name: 'Device action' }).selectOptions(action)
    await page.getByRole('combobox', { name: label }).selectOptions(pick)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    expect(calls).toHaveLength(2)
    expect(calls[1].init.method).toBe('PUT')
    const body = JSON.parse(calls[1].init.body as string)
    expect(body).toMatchObject({ version: 1, revision: 7, paused: false, items: [{ name: 'Evening', trigger: { type: 'webhook' }, actions: [{ device_id: 'fan', action, value }] }] })
    reply(1, { state: { ...body, revision: 8 }, generated_tokens: { [body.items[0].id]: 'synthetic-webhook-secret' } })
    await expect.element(page.getByText('synthetic-webhook-secret', { exact: true })).toBeVisible()
  })
})

test('conflict keeps the unsaved automation draft visible for correction', async () => {
  await editor({}, async ({ reply }) => {
    await page.getByRole('button', { name: '+ New automation', exact: true }).click()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('My unsaved rule')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    reply(1, { error: 'Automations changed; reload before saving.' }, 409)
    await expect.element(page.getByText('Automations changed; reload before saving.')).toBeVisible()
    await expect.element(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('My unsaved rule')
    await expect.element(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
  })
})

test.each([true, false])('restricted automation view hides global pause and honors modify=%s', async canModify => {
  await editor({ isAdmin: false, canModify }, async ({ calls }) => {
    await expect.element(page.getByRole('button', { name: 'Pause all', exact: true })).not.toBeInTheDocument()
    if (canModify) await expect.element(page.getByRole('button', { name: '+ New automation', exact: true })).toBeEnabled()
    else await expect.element(page.getByRole('button', { name: '+ New automation', exact: true })).not.toBeInTheDocument()
    expect(calls).toHaveLength(1)
  })
})
