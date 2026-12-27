// All README animations come from the same installed-format WebP.
const sharp = require('./load-sharp.cjs')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const durations = require('../timing.cjs')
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
  const file = path.join(root, 'dist', 'pets', 'umaru-smooth', 'spritesheet.webp')
  const meta = await sharp(file, { animated: true }).metadata()
  const actions = durations.map(() => [])
  const pair = []
  let time = 0
  for (let i = 0; i < meta.pages; i++) {
    const page = await sharp(file, { page: i, pages: 1 }).ensureAlpha().raw().toBuffer()
    // Quantize the cumulative time to GIF ticks without drifting over the loop.
    const delay = (Math.round((time + meta.delay[i]) / 10) - Math.round(time / 10)) * 10
    time += meta.delay[i]
    const pixels = Buffer.alloc(width * 2 * height * 4)
    for (const [slot, row] of [0, 7].entries()) {
      copyCell(page, row, 0, pixels, 2, slot)
      const pose = Buffer.alloc(width * height * 4)
      copyCell(page, row, 0, pose)
      const last = actions[row].at(-1)
      if (last && last.pixels.equals(pose)) last.delay += delay
      else actions[row].push({ pixels: pose, delay })
    }
    pair.push({ pixels, delay })
    if (i === 0) {
      // The other seven rows advance by column, independent of WebP page.
      for (const row of [1, 2, 3, 4, 5, 6, 8]) {
        actions[row] = durations[row].map((delay, column) => {
          const pixels = Buffer.alloc(width * height * 4)
          copyCell(page, row, column, pixels)
          return { pixels, delay }
        })
      }
    }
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
  fs.writeFileSync(path.join(previews, 'umaru-smooth.gif'), sideBySide)
  fs.writeFileSync(path.join(images, 'idle-work.gif'), sideBySide)
  fs.writeFileSync(path.join(images, 'actions.gif'), allActions)
  fs.writeFileSync(path.join(images, 'gallery.svg'), gallery)
  console.log('README gallery:', Buffer.byteLength(gallery), 'bytes')
  console.log('Umaru Pet GIFs:', pair.length, 'paired frames,', sequence.length, 'frames across', actions.length, 'actions')

  const template = fs.readFileSync(path.join(__dirname, 'compare.template.html'), 'utf8')
  const base = path.join(root, 'dist', 'pets', 'umaru-live', 'spritesheet.webp')
  fs.writeFileSync(path.join(previews, 'umaru-compare.html'), template
    .replace('ORIGINALDATA', fs.readFileSync(base).toString('base64'))
    .replace('SMOOTHDATA', fs.readFileSync(file).toString('base64')))
}

preview().catch(error => { console.error(error); process.exitCode = 1 })
