import { expect, test, vi } from 'vitest'

test('masonry measures real card heights, repacks on resize/order changes and releases removed children', async () => {
  const { masonry } = await import('../../src/lib/masonry')
  const node = document.body.appendChild(document.createElement('div'))
  node.style.cssText = 'display:grid;grid-template-columns:200px 200px;width:416px;column-gap:16px'
  const cards = [80, 140, 60].map(height => {
    const child = node.appendChild(document.createElement('div'))
    child.style.height = `${height}px`; return child
  })
  const observe = vi.spyOn(ResizeObserver.prototype, 'observe')
  const unobserve = vi.spyOn(ResizeObserver.prototype, 'unobserve')
  const disconnect = vi.spyOn(ResizeObserver.prototype, 'disconnect')
  const action = masonry(node)
  try {
    expect(cards.map(c => c.style.gridRowEnd)).toEqual(['span 96', 'span 156', 'span 76'])
    expect(cards[2].getBoundingClientRect().top - cards[0].getBoundingClientRect().bottom).toBe(16)
    cards[0].style.height = '100px'
    await expect.poll(() => cards[0].style.gridRowEnd).toBe('span 116')
    node.prepend(cards[2])
    await expect.poll(() => node.firstElementChild).toBe(cards[2])
    const top = cards[2].getBoundingClientRect().top
    expect(cards[0].getBoundingClientRect().top).toBe(top)
    cards[1].remove()
    await expect.poll(() => unobserve.mock.calls.some(([el]) => el === cards[1])).toBe(true)
    expect(observe.mock.calls.filter(([el]) => el === cards[0])).toHaveLength(1)
  } finally { action.destroy(); node.remove() }
  expect(disconnect).toHaveBeenCalledOnce()
  expect(node.style.gridAutoRows).toBe('')
  expect(cards[0].style.gridRowEnd).toBe('')
})

test('masonry handles empty and hidden grids and disconnects both observers', async () => {
  const { masonry } = await import('../../src/lib/masonry')
  const node = document.body.appendChild(document.createElement('div'))
  node.style.display = 'none'
  const disconnected = vi.spyOn(MutationObserver.prototype, 'disconnect')
  const action = masonry(node)
  try {
    const child = node.appendChild(document.createElement('div'))
    await expect.poll(() => child.style.gridRowEnd).toBe('span 16')
    expect(node.style.gridAutoRows).toBe('1px')
  } finally { action.destroy(); node.remove() }
  expect(disconnected).toHaveBeenCalledOnce()
})
