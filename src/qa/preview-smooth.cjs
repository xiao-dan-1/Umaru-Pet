// The README shows the installable atlas. The comparison also shows the 34-page preview.
const sharp = require('./load-sharp.cjs')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const durations = require('../timing.cjs')
const { petId, spriteName } = require('../distribution.cjs')
const { buildGallery } = require('./readme-gallery.cjs')

const root = path.resolve(__dirname, '../..')
const previews = path.join(root, 'dist', 'previews')
const images = path.join(root, 'docs', 'images')
// Atlas row order is independent of the order in the combined demo.
const stateNames = [
  'idle', 'running-right', 'running-left',
  'waving', 'jumping', 'failed',
  'waiting', 'running', 'review'
]
const width = 192
const height = 208
const stride = width * 8 * 4

function copyCell(page, row, column, target, columns = 1, slot = 0) {
  for (let y = 0; y < height; y++) {
    const start = (row * height + y) * stride + column * width * 4
    page.copy(target, (y * columns + slot) * width * 4, start, start + width * 4)
  }
}

async function encode(frames, columns) {
  const delay = frames.map(frame => frame.delay)
  const raw = { width: columns * width, height: frames.length * height, channels: 4, pageHeight: height }
  const gif = await sharp(Buffer.concat(frames.map(frame => frame.pixels)), { raw })
    .gif({ delay, loop: 0, keepDuplicateFrames: true, effort: 7, dither: 0.4 }).toBuffer()
  const check = await sharp(gif, { animated: true }).metadata()
  assert.equal(check.width, columns * width)
  assert.equal(check.pageHeight, height)
  assert.equal(check.pages, frames.length)
  assert.equal(check.loop, 0)
  assert.deepEqual(check.delay, delay)
  return gif
}

async function preview() {
  const installed = fs.readFileSync(path.join(root, 'dist', 'pets', petId, spriteName))
  const { data: sheet, info } = await sharp(installed, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.equal(info.width, 8 * width)
  assert.equal(info.height, stateNames.length * height)
  const actions = durations.map((rowDelays, row) => rowDelays.map((delay, column) => {
    const pixels = Buffer.alloc(width * height * 4)
    copyCell(sheet, row, column, pixels)
    return { pixels, delay }
  }))

  const previewSheet = fs.readFileSync(path.join(previews, petId + '.webp'))
  const meta = await sharp(previewSheet, { animated: true }).metadata()
  const pair = []
  let time = 0
  for (let i = 0; i < meta.pages; i++) {
    const page = await sharp(previewSheet, { page: i, pages: 1 }).ensureAlpha().raw().toBuffer()
    // Quantize the cumulative time to GIF ticks without drifting over the loop.
    const delay = (Math.round((time + meta.delay[i]) / 10) - Math.round(time / 10)) * 10
    time += meta.delay[i]
    const pixels = Buffer.alloc(width * 2 * height * 4)
    for (const [slot, row] of [0, 7].entries()) {
      copyCell(page, row, 0, pixels, 2, slot)
    }
    pair.push({ pixels, delay })
  }
  assert.equal(time, 1640)
  assert.equal(stateNames.length, actions.length)
  assert.equal(new Set(stateNames).size, actions.length)
  const order = [3, 4, 1, 2, 0, 7, 6, 5, 8]
  assert.deepEqual([...order].sort(), actions.map((_, row) => row))
  assert.ok(actions.every(frames => frames.length > 1))
  const sequence = order.flatMap(row => actions[row])
  const sideBySide = await encode(pair, 2)
  const allActions = await encode(sequence, 1)
  const gallery = await buildGallery(new Map(stateNames.map((name, i) => [name, actions[i]])), width, height)
  fs.mkdirSync(previews, { recursive: true })
  const states = path.join(images, 'states')
  fs.mkdirSync(states, { recursive: true })
  for (const [row, name] of stateNames.entries()) {
    const frames = actions[row]
    assert.ok(frames.some(frame => !frame.pixels.equals(frames[0].pixels)), name + ' has no motion')
    fs.writeFileSync(path.join(states, name + '.gif'), await encode(frames, 1))
    console.log(name, frames.length, 'frames', frames.reduce((ms, f) => ms + f.delay, 0), 'ms')
  }
  fs.writeFileSync(path.join(previews, petId + '.gif'), sideBySide)
  fs.writeFileSync(path.join(images, 'idle-work.gif'), sideBySide)
  fs.writeFileSync(path.join(images, 'actions.gif'), allActions)
  fs.writeFileSync(path.join(images, 'gallery.svg'), gallery)
  console.log('README gallery:', Buffer.byteLength(gallery), 'bytes')
  console.log('Umaru Pet GIFs:', pair.length, 'paired frames,', sequence.length, 'frames across', actions.length, 'actions')

  const template = fs.readFileSync(path.join(__dirname, 'compare.template.html'), 'utf8')
  fs.writeFileSync(path.join(previews, 'umaru-compare.html'), template
    .replace('INSTALLED_DATA', installed.toString('base64'))
    .replace('PREVIEW_DATA', previewSheet.toString('base64'))
    .replace('IDLE_DELAYS', JSON.stringify(durations[0]))
    .replace('WORK_DELAYS', JSON.stringify(durations[7])))
}

preview().catch(error => { console.error(error); process.exitCode = 1 })
