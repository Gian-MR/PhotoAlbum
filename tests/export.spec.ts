import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { unzipSync, strFromU8 } from 'fflate'
import { memories, usedSources, type Album } from '../src/album/model'

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })

async function createClip(page: Page) {
  const data = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 120
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(24)
    const mimeType = MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm'
    const recorder = new MediaRecorder(stream, { mimeType })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
    recorder.start()
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = 'rgb(' + i * 20 + ',20,70)'
      ctx.fillRect(0, 0, 160, 120)
      await new Promise((r) => setTimeout(r, 45))
    }
    recorder.stop()
    await done
    stream.getTracks().forEach((t) => t.stop())
    return { mimeType, bytes: [...new Uint8Array(await new Blob(chunks).arrayBuffer())] }
  })
  return {
    name: 'shore.' + data.mimeType.split('/')[1],
    mimeType: data.mimeType,
    buffer: Buffer.from(data.bytes),
  }
}
function host(files: Record<string, Uint8Array>) {
  const types: Record<string, string> = {
    js: 'text/javascript',
    html: 'text/html',
    json: 'application/json',
    woff2: 'font/woff2',
    css: 'text/css',
    webp: 'image/webp',
    webm: 'video/webm',
    mp4: 'video/mp4',
    svg: 'image/svg+xml',
  }
  const server = createServer((req, res) => {
    const path = (req.url || '').replace(/^\/gift\//, '') || 'index.html'
    const bytes = files[path]
    if (!bytes) {
      res.writeHead(404)
      res.end()
      return
    }
    res.setHeader('Content-Type', types[path.split('.').pop()!] || 'application/octet-stream')
    res.setHeader('Accept-Ranges', 'bytes')
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
    if (range) {
      const start = Number(range[1]),
        end = Math.min(bytes.length - 1, Number(range[2] || bytes.length - 1))
      res.writeHead(206, {
        'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length,
        'Content-Length': end - start + 1,
      })
      res.end(bytes.slice(start, end + 1))
      return
    }
    res.setHeader('Content-Length', bytes.length)
    res.end(bytes)
  })
  return server
}

test('local photo and video survive reload and work in a separate published reader', async ({
  page,
  browser,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: function (type: string, ...args: unknown[]) {
        return type === 'webgl2' ? null : Reflect.apply(get, this, [type, ...args])
      },
    })
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('.stage')).toHaveAttribute('data-renderer', 'flat')
  await button(page, 'Edit album').click()
  await button(page, 'Start a new album').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start fresh' }).click()
  await page.getByLabel('Album title').fill('For you')
  await page.getByLabel('Opening message').fill('See you at the beach')
  await button(page, 'Page 1 First memories').click()
  await page.getByLabel('Page name').fill('Out on the sand')
  await page.getByLabel('Place', { exact: true }).fill('Rincón')
  await page.getByLabel('Date', { exact: true }).fill('2025-06-19')
  await button(page, 'Layouts').click()
  await button(page, 'Two prints').click()
  const clip = await createClip(page)
  await page
    .locator('input[type=file]')
    .setInputFiles([
      { name: 'sand.webp', mimeType: 'image/webp', buffer: await readFile('src/assets/sample1.webp') },
      clip,
    ])
  await expect(page.getByLabel('Memory name')).toHaveValue('sand')
  await page.getByLabel('Memory name').fill('Sunny morning')
  await button(page, 'Her').click()
  await page.getByLabel('Notes', { exact: true }).fill('Warm water')
  await expect(page.locator('.save-status')).toHaveText('Saved on device')
  await page.reload()
  await button(page, 'Memories').click()
  await page.getByRole('searchbox').fill('Warm water')
  await expect(page.locator('.memory')).toHaveCount(1)
  await page.locator('.memory').click()
  await expect(page.locator('.stage')).toHaveAttribute('data-page', '1')
  await button(page, 'Edit album').click()
  await button(page, 'Export website').click()
  await button(page, 'Prepare website').click()
  const next = page.waitForEvent('download')
  await page.getByText('Download website').click()
  const download = await next
  const files = unzipSync(await readFile(await download.path()))
  expect(JSON.parse(strFromU8(files['vercel.json']))).toEqual({ framework: null, outputDirectory: '.' })
  await expect(page.getByText(/MB of deployment files/)).toBeVisible()
  const json = strFromU8(files['album.json'])
  const album = JSON.parse(json) as Album
  expect(json).not.toContain('local:')
  expect(json).not.toContain('blob:')
  expect(album.cover.title).toBe('For you')
  expect(memories(album)[0]).toMatchObject({
    title: 'Sunny morning',
    notes: 'Warm water',
    place: 'Rincón',
    people: ['Her'],
    date: '2025-06-19',
  })
  expect(usedSources(album)).toHaveLength(4)
  for (const key of usedSources(album)) expect(files[key]?.length).toBeGreaterThan(0)
  expect(Object.keys(files).some((k) => k.includes('Editor') || k.includes('sample'))).toBe(false)
  const server = host(files)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/gift/'
  const guest = await browser.newPage({ reducedMotion: 'reduce' })
  guest.on('pageerror', (e) => errors.push(e.message))
  guest.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  try {
    await guest.goto(url)
    await expect(guest.locator('.viewer.ready')).toBeVisible()
    await expect(guest.getByText('See you at the beach', { exact: true })).toBeVisible()
    await expect(button(guest, 'Edit album')).toHaveCount(0)
    await expect(button(guest, 'Memories')).toHaveCount(0)
    await guest.locator('.brand').click({ clickCount: 3 })
    await expect(guest.locator('.garden')).toBeVisible()
    await expect(guest.locator('.stage')).toHaveAttribute('aria-busy', 'false')
    await guest.keyboard.press('Escape')
    await button(guest, 'Open album').click()
    await expect(button(guest, 'Memories')).toBeVisible()
    await button(guest, 'Page details').click()
    await guest.locator('.print-row').last().click()
    const video = guest.locator('video')
    await expect(video).toBeVisible()
    await expect(video).toHaveJSProperty('muted', true)
    await expect(video).toHaveJSProperty('controls', true)
    await expect
      .poll(() => guest.locator('video').evaluate((v) => (v as HTMLVideoElement).readyState))
      .toBeGreaterThanOrEqual(2)
    // Simulate an original file encoded in a format only the creator can play.
    await guest.locator('video').dispatchEvent('error')
    await expect(guest.getByText('This browser couldn’t play the video.')).toBeVisible()
    const original = guest.getByRole('link', { name: 'Download original' })
    await expect(original).toHaveAttribute('href', memories(album)[1].asset.src)
    await button(guest, 'Previous memory').click()
    await expect(guest.getByAltText('Sunny morning')).toBeVisible()
    await expect(original).toHaveCount(0)
    await guest.getByAltText('Sunny morning').dispatchEvent('error')
    await expect(guest.getByAltText('Sunny morning')).toHaveAttribute(
      'src',
      memories(album)[0].asset.preview,
    )
    await expect(original).toHaveAttribute('href', memories(album)[0].asset.src)
    await expect(guest.getByText('Warm water')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    await guest.close()
    server.close()
  }
})
