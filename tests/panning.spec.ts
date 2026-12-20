import { expect, test } from '@playwright/test'

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  reducedMotion: 'reduce',
})

test('pan over a selected layer, then switch back to moving it', async ({ page, browserName }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const pan = button('Pan canvas')
  const viewport = page.locator('.art-scroll')
  const offset = () => viewport.evaluate((el) => [el.scrollLeft, el.scrollTop])
  const selection = page.locator('.selection')
  const geometry = () => selection.evaluate((el) => el.getAttribute('style'))

  await page.goto('/')
  await button('Edit album').tap()
  await button('Zoom canvas in').tap()
  await button('Zoom canvas in').tap()
  await button('Decorate').tap()
  await button('Heart').tap()
  await expect(pan).toHaveAttribute('aria-pressed', 'false')
  const original = await geometry()
  // Playwright's touchscreen API only supports taps. Exercise actual touch drags
  // in Chromium and the same controls with a pointing device in WebKit.
  const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : null
  async function drag(target = selection) {
    const box = await target.boundingBox()
    if (!box) throw new Error('Missing drag target')
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    if (session) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x - 64, y: y - 52 }],
      })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x - 64, y - 52, { steps: 5 })
      await page.mouse.up()
    }
  }

  await pan.tap()
  await expect(pan).toHaveAttribute('aria-pressed', 'true')
  await drag()
  await expect.poll(offset).toEqual([64, 52])
  expect(await geometry()).toBe(original)
  await drag(page.locator('.handle.scale'))
  await expect.poll(offset).toEqual([128, 104])
  expect(await geometry()).toBe(original)

  await pan.tap()
  await expect(pan).toHaveAttribute('aria-pressed', 'false')
  await drag()
  await expect.poll(geometry).not.toBe(original)
  expect(await offset()).toEqual([128, 104])
  await expect(page.locator('.handle.scale')).toBeVisible()

  const moved = await geometry()
  await pan.press('Space')
  await pan.press('ArrowLeft')
  await expect.poll(async () => (await offset())[0]).toBeLessThan(128)
  await pan.press('Escape')
  await expect(pan).toHaveAttribute('aria-pressed', 'false')
  expect(await geometry()).toBe(moved)
  await pan.tap()
  await page.getByTitle('Fit page').tap()
  await expect.poll(offset).toEqual([0, 0])
  await button('Deselect').tap()
  await expect(pan).toBeDisabled()
  await expect(pan).toHaveAttribute('aria-pressed', 'false')
})
