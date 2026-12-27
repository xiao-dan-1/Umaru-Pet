const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('./load-sharp.cjs')
const { height, cells } = require('./readme-gallery.cjs')

const root = path.resolve(__dirname, '../..')
const url = 'https://readme.test/'

// Serve the README's actual HTML fragment locally. Hold the image request
// until the browser has laid out the rest of the page.
async function checkLayout(page, width, fail) {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  const fragment = readme.match(/<table>.*?<\/table>/gs)?.find(table => table.includes('docs/images/gallery.svg'))
  if (!fragment) throw new Error('README gallery table missing')
  const requested = []
  let release
  const pending = new Promise(resolve => { release = resolve })
  await page.setViewportSize({ width, height: height + 80 })
  await page.route('**/*', async route => {
    const src = route.request().url()
    if (src === url) {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body:
        `<!doctype html><style>body{margin:0}table{border-collapse:collapse;max-width:100%}
        td{padding:6px 13px;border:1px solid #aaa}img{max-width:100%}</style>${fragment}<h2>安装</h2>` })
    }
    requested.push(src)
    if (src !== url + 'docs/images/gallery.svg') return route.abort()
    await pending
    if (fail) return route.fulfill({ status: 503, body: 'Service unavailable' })
    return route.fulfill({
      path: path.join(root, 'docs/images/gallery.svg'), contentType: 'image/svg+xml',
      headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }
    })
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const position = () => page.locator('h2').evaluate(node => node.getBoundingClientRect().top)
  const before = await position()
  release()
  await page.waitForLoadState('load')
  assert.deepEqual(requested, [url + 'docs/images/gallery.svg'])
  assert.ok(before >= height && Math.abs(before - await position()) < 1, 'installation section moved')
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  assert.equal(await page.locator('img').evaluate(img => img.naturalHeight > 0), !fail)
  if (fail) assert.equal(await page.getByRole('link').getAttribute('href'), 'docs/images/actions.gif')
}

async function checkMotion(page) {
  const box = await page.locator('img').boundingBox()
  const seen = cells.map(() => new Set())
  const start = Date.now()
  do {
    const shot = await page.screenshot({ clip: box })
    const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const w = Math.floor(info.width / 3), h = Math.floor(info.height / 3)
    for (const [i, hashes] of seen.entries()) {
      let sum = 0
      // Exclude the label and borders. Only changes to the character count.
      for (let y = 8; y < h - 36; y += 3) for (let x = 8; x < w - 8; x += 3) {
        const p = 3 * ((Math.floor(i / 3) * h + y) * info.width + i % 3 * w + x)
        sum += data[p] + 2 * data[p + 1] + 3 * data[p + 2]
      }
      hashes.add(sum)
    }
    if (seen.every(set => set.size >= 3)) break
  } while (Date.now() - start < 3500)
  seen.forEach((poses, i) => assert.ok(poses.size >= 3, cells[i][0] + ' did not animate'))
}

module.exports = async function checkGallery(browser) {
  const cases = [{ width: 840 }, { width: 390 }, { width: 390, fail: true }, { width: 390, still: true }]
  for (const { width, fail = false, still = false } of cases) {
    const page = await browser.newPage({
      reducedMotion: still ? 'reduce' : 'no-preference', colorScheme: width === 390 ? 'dark' : 'light'
    })
    try {
      await checkLayout(page, width, fail)
      if (still) {
        const img = page.locator('img')
        assert.ok(await img.evaluate(el => el.currentSrc.endsWith('#still')))
        const first = await img.screenshot()
        await page.waitForTimeout(450)
        assert.ok(first.equals(await img.screenshot()), 'reduced motion preview changed')
      } else if (!fail) await checkMotion(page)
    } finally {
      await page.close()
    }
  }
  console.log('PASS README gallery: slow desktop/mobile, nine moving cells, 503 fallback, reduced motion')
}
