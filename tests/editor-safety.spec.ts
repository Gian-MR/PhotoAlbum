import { expect, test, type Page } from '@playwright/test'
import { H, W } from '../src/album/model'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test.use({ reducedMotion: 'reduce' })

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await button(page, 'Edit album').click()
  await expect(button(page, 'Add text')).toBeVisible()
})

test('keyboard activation during the second thumbnail cannot prune the first upload', async ({
  page,
}) => {
  await button(page, 'Start fresh').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start fresh' }).click()
  await button(page, 'Page 1 First memories').click()
  await expect(page.locator('.save-status')).toHaveText('Saved on device')

  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob
    let count = 0
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      if (++count === 2) {
        HTMLCanvasElement.prototype.toBlob = encode
        window.addEventListener('resume-thumbnail', () => encode.call(this, callback, type, quality), {
          once: true,
        })
        document.body.dataset.paused = 'yes'
      } else encode.call(this, callback, type, quality)
    }
  })
  await button(page, 'Add text').focus()
  await page
    .locator('input[type=file]')
    .setInputFiles(['src/assets/sample0.webp', 'src/assets/sample1.webp'])
  await expect(page.locator('body')).toHaveAttribute('data-paused', 'yes')
  await expect(page.locator('.busy')).toContainText('Adding 2 of 2')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Space')
  await expect(page.locator('.selection')).toHaveCount(0)
  await page.evaluate(() => window.dispatchEvent(new Event('resume-thumbnail')))
  // Wait for this batch's save cycle, since the previous draft also says "Saved".
  await expect(page.locator('.history')).toHaveAttribute('data-save', 'saving')
  await expect(page.getByLabel('Memory name')).toHaveValue('sample0')
  await expect(page.locator('.save-status')).toHaveText('Saved on device')
  await page.reload()
  await button(page, 'Memories').click()
  await expect(page.locator('button.memory')).toHaveCount(2)
  await expect
    .poll(() =>
      page
        .locator('button.memory img')
        .evaluateAll(
          (images) => images.filter((image) => (image as HTMLImageElement).naturalWidth > 0).length,
        ),
    )
    .toBe(2)
})

test('mobile inspector confines focus and restores the opener on dismissal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const add = button(page, 'Add text')
  const inspector = page.getByRole('dialog', { name: 'Inspector' })
  const close = button(page, 'Close inspector')
  await add.press('Enter')
  await expect(inspector).toBeVisible()
  const text = inspector.getByLabel('Text', { exact: true })
  await expect(text).toBeFocused()
  await page.locator('[aria-label="Preview"]').evaluate((el) => (el as HTMLElement).focus())
  await expect(text).toBeFocused()
  await close.focus()
  await page.keyboard.press('Shift+Tab')
  await expect(inspector.getByRole('slider', { name: 'Top' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(text).toHaveValue('Write a note')
  await text.press('Escape')
  await expect(inspector).toBeHidden()
  await expect(add).toBeFocused()
  const edit = button(page, 'Edit text')
  await edit.click()
  await close.click()
  await expect(edit).toBeFocused()
  await edit.click()
  await page.mouse.click(10, 10)
  await expect(edit).toBeFocused()
})

test('widening Pages restores the desktop page inspector and keyboard access', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.current-page').click()
  await expect(button(page, 'Close inspector')).toBeFocused()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Pages' })).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.page-rail .page-list')).toBeVisible()
  await expect(page.locator('.page-list')).toHaveCount(1)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('Album title')).toBeVisible()
  await button(page, 'Add text').focus()
  await expect(button(page, 'Add text')).toBeFocused()
})

test('keyboard nudges stop at the pointer limits on all four edges', async ({ page }) => {
  await button(page, 'Decorate').click()
  await button(page, 'Heart').click()
  const selection = page.locator('.selection')
  for (const [name, property, size, dimension, backward, forward] of [
    ['Left', 'left', W, 'Width', 'ArrowLeft', 'ArrowRight'],
    ['Top', 'top', H, 'Height', 'ArrowUp', 'ArrowDown'],
  ] as const) {
    const slider = page.getByRole('slider', { name, exact: true })
    const length = Number(await page.getByRole('slider', { name: dimension, exact: true }).inputValue())
    const position = () =>
      selection.evaluate((node, key) => parseFloat((node as HTMLElement).style[key]), property)
    await slider.press('Home')
    await button(page, 'Add media').press('Shift+' + backward)
    await expect.poll(position).toBeCloseTo(((-0.75 * length) / size) * 100, 3)
    await slider.press('End')
    await button(page, 'Add media').press(forward)
    await expect.poll(position).toBeCloseTo(((size - 0.25 * length) / size) * 100, 3)
  }
})
