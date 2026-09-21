import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'

vi.mock('../../src/lib/haptics', () => ({ haptics: { slide: vi.fn() } }))

test('slider shows keyboard changes immediately and commits only the last settled value', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const { default: Harness } = await import('../fixtures/SliderCommitHarness.svelte')
  const onCommit = vi.fn()
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Harness, { target, props: { onCommit } })
  try {
    flushSync()
    const slider = page.getByRole('slider', { name: 'Brightness' })
    await expect.element(slider).toHaveAttribute('aria-valuenow', '20')
    slider.element().focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(slider).toHaveAttribute('aria-valuenow', '25')
    await vi.advanceTimersByTimeAsync(99)
    expect(onCommit).not.toHaveBeenCalled()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(slider).toHaveAttribute('aria-valuenow', '30')
    await vi.advanceTimersByTimeAsync(99)
    expect(onCommit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    flushSync()
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(30)
    await expect.element(slider).toHaveAttribute('aria-valuenow', '30')
  } finally {
    await unmount(component)
    target.remove()
  }
})

test('slider still commits the scheduled value after its control unmounts', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  const { default: Harness } = await import('../fixtures/SliderCommitHarness.svelte')
  const onCommit = vi.fn()
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Harness, { target, props: { onCommit } })
  try {
    flushSync()
    const slider = page.getByRole('slider', { name: 'Brightness' })
    slider.element().focus()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(slider).toHaveAttribute('aria-valuenow', '25')
    expect(onCommit).not.toHaveBeenCalled()
  } finally {
    await unmount(component)
    target.remove()
  }
  expect(document.querySelector('[role="slider"]')).toBeNull()
  await vi.advanceTimersByTimeAsync(100)
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(25)
  expect(vi.getTimerCount()).toBe(0)
})

test.each(['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'hover'] as const)('slider ends its exact pointer on %s, rejects secondary input and clamps track taps', async end => {
  const { default: Slider } = await import('../../src/lib/components/Slider.svelte')
  const target = document.body.appendChild(document.createElement('div'))
  target.style.width = '200px'
  const oninput = vi.fn()
  const component = mount(Slider, { target, props: { value: 20, step: 5, label: 'Level', oninput } })
  flushSync()
  try {
    const el = page.getByRole('slider', { name: 'Level' }).element() as HTMLElement
    const { left, width } = el.getBoundingClientRect()
    expect(width).toBe(200)
    const pointer = (type: string, fraction: number, extra: PointerEventInit = {}, dispatch: EventTarget = el) => dispatch.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'mouse', buttons: 1, clientX: left + width * fraction, ...extra }))
    pointer('pointerdown', 0.5, { button: 2 }); expect(oninput).not.toHaveBeenCalled()
    pointer('pointerdown', 0.53); expect(oninput).toHaveBeenLastCalledWith(55)
    pointer('pointerdown', 1, { pointerId: 2 }); pointer('pointermove', 1, { pointerId: 2 })
    expect(oninput).toHaveBeenCalledOnce()
    pointer('pointerup', 0.5, { pointerId: 2 }, window)
    pointer('pointermove', 1.5); expect(oninput).toHaveBeenLastCalledWith(100)
    pointer('pointermove', -0.5); expect(oninput).toHaveBeenLastCalledWith(0)
    if (end === 'blur') window.dispatchEvent(new Event('blur'))
    else if (end === 'hover') pointer('pointermove', 0.7, { buttons: 0 })
    else pointer(end, 0.7, {}, end === 'lostpointercapture' ? el : window)
    pointer('pointermove', 0.8)
    expect(oninput).toHaveBeenCalledTimes(3)
    pointer('pointerdown', 0.7); expect(oninput).toHaveBeenLastCalledWith(70)
  } finally { await unmount(component); target.remove() }
})

test('slider keyboard endpoints and disabled control perform no extra command', async () => {
  const { default: Slider } = await import('../../src/lib/components/Slider.svelte')
  for (const disabled of [false, true]) {
    const target = document.body.appendChild(document.createElement('div'))
    const oninput = vi.fn()
    const component = mount(Slider, { target, props: { value: 20, min: 10, max: 90, label: 'Level', disabled, oninput } })
    flushSync()
    try {
      const el = page.getByRole('slider', { name: 'Level' }).element()
      for (const key of ['Home', 'End', 'Enter']) el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      expect(oninput.mock.calls).toEqual(disabled ? [] : [[10], [90]])
      expect(el.getAttribute('tabindex')).toBe(disabled ? '-1' : '0')
    } finally { await unmount(component); target.remove() }
  }
})
