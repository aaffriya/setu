import { expect, test } from 'vitest'
import { userEvent } from 'vitest/browser'

test('dialog traps Tab in visible enabled controls and restores its opener', async () => {
  const { trapFocus } = await import('../../src/lib/focus-trap')
  const host = document.body.appendChild(document.createElement('div'))
  host.innerHTML = '<button>Open</button><div role="dialog" tabindex="-1"><button>First</button><button disabled>Disabled</button><button style="display:none">Hidden</button><input aria-label="Last"></div>'
  const opener = host.querySelector('button')!, dialog = host.querySelector('[role="dialog"]') as HTMLElement
  const first = dialog.querySelector('button')!, last = dialog.querySelector('input')!
  opener.focus(); const trap = trapFocus(dialog)
  try {
    await Promise.resolve(); expect(document.activeElement).toBe(dialog)
    await userEvent.keyboard('{Tab}'); expect(document.activeElement).toBe(first)
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}'); expect(document.activeElement).toBe(last)
    await userEvent.keyboard('{Tab}'); expect(document.activeElement).toBe(first)
    await userEvent.keyboard('{Tab}'); expect(document.activeElement).toBe(last)
    trap.destroy(); expect(document.activeElement).toBe(opener)
  } finally { host.remove() }
})

test('empty dialog retains focus, preserves autofocus, and yields to a successor', async () => {
  const { trapFocus } = await import('../../src/lib/focus-trap')
  const host = document.body.appendChild(document.createElement('div'))
  host.innerHTML = '<button>Open</button><div tabindex="-1"></div><section tabindex="-1"><input></section>'
  const dialog = host.querySelector('div')!, next = host.querySelector('section')!, input = next.querySelector('input')!
  const trap = trapFocus(dialog)
  try {
    await Promise.resolve(); await userEvent.keyboard('{Tab}'); expect(document.activeElement).toBe(dialog)
    trap.update(false); input.focus()
    const successor = trapFocus(next)
    await Promise.resolve(); expect(document.activeElement).toBe(input)
    trap.destroy(); expect(document.activeElement).toBe(input)
    successor.destroy()
  } finally { host.remove() }
})
