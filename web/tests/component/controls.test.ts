import { flushSync, mount, unmount, type Component } from 'svelte'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { deferred } from '../helpers/runtime'

vi.mock('../../src/lib/haptics', () => ({ haptics: { tap: vi.fn(), toggle: vi.fn(), slide: vi.fn() } }))

async function rendered(component: Component<any>, props: Record<string, unknown>, use: () => Promise<void>) {
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(component, { target, props })
  flushSync()
  try { await use() } finally { await unmount(app); target.remove() }
}

test.each([false, true])('Toggle reports the next value and renders checked=%s', async checked => {
  const { default: Toggle } = await import('../../src/lib/components/Toggle.svelte')
  const onToggle = vi.fn()
  await rendered(Toggle, { checked, label: 'Lamp power', onToggle }, async () => {
    const control = page.getByRole('switch', { name: 'Lamp power' })
    await expect.element(control).toHaveAttribute('aria-checked', String(checked))
    await control.click()
    expect(onToggle).toHaveBeenCalledExactlyOnceWith(!checked)
  })
})

test('disabled Toggle rejects keyboard and programmatic click', async () => {
  const { default: Toggle } = await import('../../src/lib/components/Toggle.svelte')
  const onToggle = vi.fn()
  await rendered(Toggle, { disabled: true, onToggle }, async () => {
    const control = page.getByRole('switch')
    await expect.element(control).toBeDisabled()
    ;(control.element() as HTMLButtonElement).click()
    expect(onToggle).not.toHaveBeenCalled()
  })
})

test.each([true, false])('Wake feedback follows dispatch success=%s and blocks duplicate clicks', async ok => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const { default: WakeButton } = await import('../../src/lib/components/WakeButton.svelte')
  const result = deferred<boolean>(), onWake = vi.fn(() => result.promise)
  await rendered(WakeButton, { onWake }, async () => {
    const button = page.getByRole('button', { name: 'Wake' })
    await button.click()
    await expect.element(button).toBeDisabled()
    ;(button.element() as HTMLButtonElement).click()
    expect(onWake).toHaveBeenCalledOnce()
    result.resolve(ok); await Promise.resolve(); flushSync()
    await expect.element(button).toBeEnabled()
    await expect.element(button).toHaveTextContent(ok ? 'Sent' : 'Wake')
    await vi.advanceTimersByTimeAsync(1400); flushSync()
    await expect.element(button).toHaveTextContent('Wake')
  })
})

test.each([
  ['BrightnessSlider', 'Brightness', { value: 20 }, 0, 100, 21],
  ['ColorTempSlider', 'Color temperature', { value: 2200, min: 2700, max: 6500 }, 2700, 6500, 2800],
  ['FanSpeedSlider', 'Fan speed', { value: 0, min: 1, max: 6 }, 1, 6, 2],
  ['SceneSpeedSlider', 'Scene speed', { value: 0 }, 10, 200, 105],
] as const)('%s honors its range and emits one trailing commit', async (name, label, props, min, max, want) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const components = {
    BrightnessSlider: () => import('../../src/lib/components/BrightnessSlider.svelte'),
    ColorTempSlider: () => import('../../src/lib/components/ColorTempSlider.svelte'),
    FanSpeedSlider: () => import('../../src/lib/components/FanSpeedSlider.svelte'),
    SceneSpeedSlider: () => import('../../src/lib/components/SceneSpeedSlider.svelte'),
  }
  const { default: Control } = await components[name]()
  const onChange = vi.fn()
  await rendered(Control, { ...props, onChange }, async () => {
    const slider = page.getByRole('slider', { name: label })
    await expect.element(slider).toHaveAttribute('aria-valuemin', String(min))
    await expect.element(slider).toHaveAttribute('aria-valuemax', String(max))
    slider.element().focus(); await userEvent.keyboard('{ArrowRight}')
    await expect.element(slider).toHaveAttribute('aria-valuenow', String(want))
    await vi.advanceTimersByTimeAsync(119); expect(onChange).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1); expect(onChange).toHaveBeenCalledExactlyOnceWith(want)
  })
})

test('scene and timer selectors send numeric catalog values including timer cancellation', async () => {
  const { default: ScenePicker } = await import('../../src/lib/components/ScenePicker.svelte')
  const { default: TimerPicker } = await import('../../src/lib/components/TimerPicker.svelte')
  const onPick = vi.fn()
  await rendered(ScenePicker, { scenes: [{ id: 11, name: 'Warm', dynamic: false }, { id: 1, name: 'Ocean', dynamic: true }], value: 11, onPick }, async () => {
    await page.getByRole('combobox', { name: 'Scene' }).selectOptions('1')
    expect(onPick).toHaveBeenCalledExactlyOnceWith(1)
  })
  onPick.mockClear()
  await rendered(TimerPicker, { options: [0, 1, 2, 6], value: 2, elapsedMins: 35, onPick }, async () => {
    await expect.element(page.getByText('1h 25m left')).toBeVisible()
    await page.getByRole('combobox', { name: 'Auto-off timer' }).selectOptions('0')
    expect(onPick).toHaveBeenCalledExactlyOnceWith(0)
    expect([...document.querySelectorAll('option')].map(o => o.value)).toEqual(['0', '1', '2', '6'])
  })
})

test('TextEntry sends trimmed Unicode once, clears the draft and shows TV state', async () => {
  const { default: TextEntry } = await import('../../src/lib/components/TextEntry.svelte')
  const onSend = vi.fn()
  await rendered(TextEntry, { value: 'TV query', active: true, onSend }, async () => {
    const input = page.getByRole('textbox', { name: 'Text to send to the device' })
    await expect.element(page.getByText('On TV: TV query')).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Send text' })).toBeDisabled()
    await input.fill('  नमस्ते 📺  ')
    await page.getByRole('button', { name: 'Send text' }).click()
    expect(onSend).toHaveBeenCalledExactlyOnceWith('नमस्ते 📺')
    await expect.element(input).toHaveValue('')
  })
})

test.each(['release', 'cancel', 'pagehide', 'unmount'] as const)('RemotePad ends a held key on %s without a duplicate tap', async end => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const { default: RemotePad } = await import('../../src/lib/components/RemotePad.svelte')
  const onKey = vi.fn(), onKeyDown = vi.fn(), onKeyUp = vi.fn()
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(RemotePad, { target, props: { holdable: true, onKey, onKeyDown, onKeyUp } })
  flushSync()
  let mounted = true
  try {
    const button = page.getByRole('button', { name: 'Right', exact: true }).element() as HTMLButtonElement
    vi.spyOn(button, 'setPointerCapture').mockImplementation(() => {})
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'touch' }))
    await vi.advanceTimersByTimeAsync(349); expect(onKeyDown).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1); expect(onKeyDown).toHaveBeenCalledExactlyOnceWith('KEY_RIGHT')
    if (end === 'unmount') { await unmount(component); mounted = false }
    else if (end === 'pagehide') window.dispatchEvent(new Event('pagehide'))
    else button.dispatchEvent(new PointerEvent(end === 'cancel' ? 'pointercancel' : 'pointerup', { bubbles: true, pointerId: 1 }))
    expect(onKeyUp).toHaveBeenCalledExactlyOnceWith('KEY_RIGHT')
    if (mounted) { button.click(); expect(onKey).not.toHaveBeenCalled() }
  } finally { if (mounted) await unmount(component); target.remove() }
  expect(onKeyUp).toHaveBeenCalledOnce()
})
