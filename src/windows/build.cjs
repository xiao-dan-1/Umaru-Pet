// Compile a standalone Windows companion. No runtime dependencies on Node or sharp.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const sharp = require('../qa/load-sharp.cjs')

const root = path.resolve(__dirname, '../..')
const folder = path.join(root, 'dist', 'windows')
const resources = path.join(root, 'reports', 'windows')
const atlas = path.join(root, 'dist', 'pets', 'umaru-smooth', 'spritesheet.webp')
const width = 192, height = 208

async function workFrames() {
  const meta = await sharp(atlas, { animated: true }).metadata()
  assert.equal(meta.width, width * 8)
  assert.equal(meta.pageHeight, height * 9)
  const frames = []
  for (let page = 0; page < meta.pages; page++) {
    const pixels = await sharp(atlas, { page, pages: 1 })
      .extract({ left: 0, top: height * 7, width, height }).ensureAlpha().raw().toBuffer()
    const last = frames.at(-1)
    if (last && last.pixels.equals(pixels)) last.delay += meta.delay[page]
    else frames.push({ pixels, delay: meta.delay[page] })
  }
  const cycle = frames.slice(0, frames.length / 2)
  assert.deepEqual(cycle, frames.slice(cycle.length))
  assert.equal(cycle.length, 12)
  assert.equal(cycle.reduce((ms, frame) => ms + frame.delay, 0), 820)
  for (const { pixels, delay } of cycle) {
    assert.ok(delay > 0 && delay <= 255)
    // The registered work cels change only x=46..145, y=54..162.
    // Blend into the native hood and never cover the outline or notification badge.
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const fade = Math.min(1, (x - 35) / 10, (156 - x) / 10, (y - 40) / 12, (176 - y) / 12)
      if (fade <= 0) pixels.fill(0, i, i + 4)
      else pixels[i + 3] = Math.round(pixels[i + 3] * fade)
    }
  }
  const raw = { width, height: height * cycle.length, channels: 4 }
  await sharp(Buffer.concat(cycle.map(f => f.pixels)), { raw }).png().toFile(path.join(resources, 'work.png'))
  fs.writeFileSync(path.join(resources, 'delay.bin'), Buffer.from(cycle.map(f => f.delay)))
}

async function build() {
  if (process.platform !== 'win32') throw Error('Build this optional helper on Windows.')
  fs.mkdirSync(folder, { recursive: true })
  fs.mkdirSync(resources, { recursive: true })
  await workFrames()
  const fx = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
  const output = path.join(folder, 'UmaruPet.exe')
  const refs = ['WindowsBase', 'PresentationCore', 'PresentationFramework', 'UIAutomationTypes', 'UIAutomationClient']
  execFileSync(path.join(fx, 'csc.exe'), [
    '/nologo', '/target:winexe', '/optimize+', '/codepage:65001', '/out:' + output,
    '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:System.Xaml.dll',
    ...refs.map(name => '/r:' + path.join(fx, 'WPF', name + '.dll')),
    '/resource:' + path.join(resources, 'work.png') + ',work',
    '/resource:' + path.join(resources, 'delay.bin') + ',delays',
    '/resource:' + path.join(root, 'docs', 'images', 'umaru.png') + ',icon',
    path.join(__dirname, 'WorkLoop.cs')
  ], { cwd: root, windowsHide: true, stdio: 'inherit' })
  execFileSync(output, ['--self-test'], { windowsHide: true, timeout: 12000, stdio: 'inherit' })
  console.log('Built', output)
}

build().catch(error => { console.error(error); process.exitCode = 1 })
