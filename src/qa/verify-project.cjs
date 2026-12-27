const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const sharp = require('./load-sharp.cjs')
const product = require('../../package.json')
const { cells, height: galleryHeight } = require('./readme-gallery.cjs')

const root = path.resolve(__dirname, '../..')
const packageRoot = path.join(root, 'dist', 'pets')
const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
const rows = [6, 8, 8, 4, 5, 8, 6, 6, 6]
const width = 1536
const height = 1872
const cellWidth = 192
const cellHeight = 208

function visibleBounds(cell) {
  let visible = 0
  let minX = cellWidth
  let minY = cellHeight
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < cellHeight; y += 1) {
    for (let x = 0; x < cellWidth; x += 1) {
      if (!cell[(y * cellWidth + x) * 4 + 3]) continue
      visible += 1
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }
  return { visible, minX, minY, maxX, maxY }
}

function cellBytes(data, pageWidth, x, y) {
  const out = Buffer.alloc(cellWidth * cellHeight * 4)
  for (let row = 0; row < cellHeight; row += 1) {
    const sourceStart = ((y * cellHeight + row) * pageWidth + x * cellWidth) * 4
    data.copy(out, row * cellWidth * 4, sourceStart, sourceStart + cellWidth * 4)
  }
  return out
}

function checkPageCells(data, atlasPath, pageLabel) {
  const usedCells = []
  let transparentResidue = 0
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 0 && (data[index] || data[index + 1] || data[index + 2])) transparentResidue += 1
  }
  assert.equal(transparentResidue, 0, `${atlasPath} ${pageLabel} has RGB residue in transparent pixels`)

  for (let row = 0; row < rows.length; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      const cell = cellBytes(data, width, column, row)
      const bounds = visibleBounds(cell)
      if (column < rows[row]) {
        assert.ok(bounds.visible > 9000, `${atlasPath} ${pageLabel} row ${row} column ${column} is too sparse`)
        assert.ok(bounds.minX >= 4 && bounds.minY >= 4 && bounds.maxX < cellWidth - 4 && bounds.maxY < cellHeight - 4,
          `${atlasPath} ${pageLabel} row ${row} column ${column} touches its cell edge`)
        usedCells.push({ row, column, bytes: cell })
      } else {
        assert.equal(bounds.visible, 0, `${atlasPath} ${pageLabel} unused cell ${row},${column} is not transparent`)
      }
    }
  }
  return { usedCells }
}

function validateManifest(manifest, dir) {
  const manifestPath = path.join(dir, 'pet.json')
  assert.equal(manifest.id, path.basename(dir), `${manifestPath} id must match its directory`)
  assert.equal(typeof manifest.displayName, 'string', `${manifestPath} needs displayName`)
  if (manifest.id === 'umaru-smooth') {
    assert.equal(manifest.displayName, product.displayName, 'the installed pet must use the project display name')
  }
  assert.equal(typeof manifest.spritesheetPath, 'string', `${manifestPath} needs spritesheetPath`)
  assert.ok(!path.isAbsolute(manifest.spritesheetPath), `${manifestPath} cannot use an absolute sprite path`)
  assert.ok(!manifest.spritesheetPath.split(/[\\/]/u).includes('..'), `${manifestPath} cannot escape its directory`)
  const atlasPath = path.join(dir, manifest.spritesheetPath)
  assert.ok(fs.existsSync(atlasPath), `${atlasPath} is missing`)
  return { manifest, atlasPath }
}

function readManifest(dir) {
  const manifestPath = path.join(dir, 'pet.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  return validateManifest(manifest, dir)
}

async function verifyStaticAtlas(atlasPath) {
  const metadata = await sharp(atlasPath).metadata()
  assert.equal(metadata.width, width, `${atlasPath} must be ${width} pixels wide`)
  assert.equal(metadata.height, height, `${atlasPath} must be ${height} pixels high`)
  assert.equal(metadata.channels, 4, `${atlasPath} must contain RGBA pixels`)
  assert.notEqual(metadata.isAnimated, true, `${atlasPath} must be a static atlas`)
  assert.ok(!metadata.pages || metadata.pages === 1, `${atlasPath} must contain exactly one page`)
  const { data } = await sharp(atlasPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return checkPageCells(data, atlasPath, 'static page')
}

async function verifyAnimatedAtlas(atlasPath) {
  const metadata = await sharp(atlasPath, { animated: true }).metadata()
  assert.equal(metadata.width, width, `${atlasPath} must be ${width} pixels wide`)
  assert.equal(metadata.pageHeight, height, `${atlasPath} must have ${height}-pixel pages`)
  assert.equal(metadata.pages, 34, `${atlasPath} must contain 34 animation pages`)
  assert.equal(metadata.channels, 4, `${atlasPath} must contain RGBA pixels`)
  assert.equal(metadata.loop, 0, `${atlasPath} must loop forever`)
  assert.equal(metadata.delay.reduce((sum, value) => sum + value, 0), 1640, `${atlasPath} timing must total 1640 ms`)

  const pages = []
  for (let page = 0; page < metadata.pages; page += 1) {
    const { data } = await sharp(atlasPath, { page }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const result = checkPageCells(data, atlasPath, `page ${page}`)
    pages.push({ data, usedCells: result.usedCells })
  }

  for (let page = 1; page < pages.length; page += 1) {
    for (let row = 1; row < rows.length; row += 1) {
      if (row === 7) continue
      for (let column = 0; column < 8; column += 1) {
        assert.deepEqual(cellBytes(pages[page].data, width, column, row), cellBytes(pages[0].data, width, column, row),
          `${atlasPath} changed a non-animated row ${row} on page ${page}`)
      }
    }
    for (const column of [6, 7]) {
      assert.deepEqual(cellBytes(pages[page].data, width, column, 0), cellBytes(pages[0].data, width, column, 0),
        `${atlasPath} changed idle padding column ${column}`)
      assert.deepEqual(cellBytes(pages[page].data, width, column, 7), cellBytes(pages[0].data, width, column, 7),
        `${atlasPath} changed work padding column ${column}`)
    }
  }

  const idleCells = new Set()
  const workCells = new Set()
  for (const page of pages) {
    for (const column of [0, 1, 2, 3, 4, 5]) {
      idleCells.add(cellBytes(page.data, width, column, 0).toString('base64'))
      workCells.add(cellBytes(page.data, width, column, 7).toString('base64'))
    }
  }
  assert.ok(idleCells.size >= 6, `${atlasPath} has fewer than six idle animation poses`)
  assert.ok(workCells.size >= 12, `${atlasPath} has fewer than twelve work animation poses`)
  return { usedCells: pages[0].usedCells, pages: pages.length, idleCells: idleCells.size, workCells: workCells.size }
}

async function verifyPackage(dir, { animated }) {
  const { manifest, atlasPath } = readManifest(dir)
  const result = animated ? await verifyAnimatedAtlas(atlasPath) : await verifyStaticAtlas(atlasPath)
  return { manifest, atlasPath, ...result }
}

async function verifyInstalledCopy(projectAtlas, installedAtlas) {
  if (!fs.existsSync(installedAtlas)) return false
  assert.deepEqual(fs.readFileSync(projectAtlas), fs.readFileSync(installedAtlas),
    `${installedAtlas} must match the project artifact byte-for-byte`)
  return true
}

function checkReadme(readme) {
  const images = (readme.match(/<img\b[^>]*>|!\[[^\]]*\]\([^)]*\)/gi) || [])
    .filter(tag => tag.includes('docs/images/'))
  assert.equal(images.length, 1, 'README should load one preview image')
  assert.match(images[0], /src="docs\/images\/gallery\.svg"/)
  assert.ok(images[0].includes(`height="${galleryHeight}"`), 'README must reserve the gallery height')
  const links = [...readme.matchAll(/\[([^\]]+)\]\(docs\/images\/states\/([\w-]+)\.gif\)/g)]
  assert.deepEqual(links.map(([, label, name]) => [name, label]), cells, 'missing or misordered fallback links')
}

function verifyGallery(readme) {
  checkReadme(readme)
  const images = path.join(root, 'docs', 'images')
  const gallery = fs.readFileSync(path.join(images, 'gallery.svg'), 'utf8')
  const originalBytes = cells.reduce((sum, [name]) =>
    sum + fs.statSync(path.join(images, 'states', name + '.gif')).size, 0)
  assert.ok(Buffer.byteLength(gallery) < originalBytes, 'gallery must be smaller than the separate GIFs')
  assert.deepEqual([...gallery.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(m => m[1]), cells.map(c => c[1]))
  assert.doesNotMatch(gallery, /<script\b|\bhref="(?!#|data:image\/webp;base64,)|@import|url\(/i)
  console.log(`PASS README: one gallery, ${Buffer.byteLength(gallery)} bytes, ${cells.length} GIF links`)
  return 7
}

async function expectFailure(label, fn) {
  let failed = false
  try { await fn() } catch (error) { failed = true; console.log(`NEGATIVE PASS ${label}: ${error.message}`) }
  assert.ok(failed, `negative test did not fail: ${label}`)
}

async function selfTest(readme) {
  await expectFailure('extra inline GIF rejected', () => checkReadme(readme + '\n![idle](docs/images/states/idle.gif)'))
  await expectFailure('unreserved gallery height rejected', () => checkReadme(readme.replace(/<img\b[^>]*>/, tag =>
    tag.replace(/ height="\d+"/, ''))))
  await expectFailure('static package rejects animated atlas', () => verifyPackage(path.join(packageRoot, 'umaru-smooth'), { animated: false }))
  const dir = path.join(packageRoot, 'umaru-smooth')
  const { manifest } = readManifest(dir)
  await expectFailure('manifest identity mismatch rejected', () => validateManifest({ ...manifest, id: 'wrong-id' }, dir))
  await expectFailure('display name suffix rejected', () => validateManifest({ ...manifest, displayName: product.displayName + ' (test)' }, dir))
}

async function main() {
  const packageSpecs = [
    { name: 'umaru-live', animated: false, label: 'Base atlas' },
    { name: 'umaru-smooth', animated: true, label: product.displayName },
  ]
  // A fresh build does not create the optional local reference.
  if (fs.existsSync(path.join(packageRoot, 'umaru'))) {
    packageSpecs.unshift({ name: 'umaru', animated: false, label: 'Local reference' })
  }
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  let assertions = verifyGallery(readme)
  for (const spec of packageSpecs) {
    const result = await verifyPackage(path.join(packageRoot, spec.name), spec)
    assertions += result.usedCells.length + 5
    const installed = path.join(codexHome, 'pets', spec.name)
    if (spec.animated) assertions += 1
    if (fs.existsSync(installed)) {
      const sprite = path.join(installed, result.manifest.spritesheetPath)
      assert.ok(await verifyInstalledCopy(result.atlasPath, sprite), `${sprite} missing`)
      assertions += 1
      if (spec.animated) {
        const manifest = path.join(installed, 'pet.json')
        assert.ok(await verifyInstalledCopy(path.join(packageRoot, spec.name, 'pet.json'), manifest), `${manifest} missing`)
        assertions += 1
      }
    }
    console.log(`PASS ${spec.label}: ${spec.animated ? `${result.pages} pages, ${result.idleCells} idle poses, ${result.workCells} work poses` : 'static atlas'}`)
  }
  if (process.argv.includes('--self-test')) { await selfTest(readme); assertions += 5 }
  assert.ok(assertions > 0, 'verification executed zero assertions')
  console.log(`VERIFY PASS: ${assertions} assertions, ${packageSpecs.length} atlases, geometry, timing and transparent cells checked.`)
  if (!process.argv.includes('--self-test')) console.log('VERIFY NOTE: negative mutation tests were not run. Use npm run verify:self-test.')
}

main().catch((error) => { console.error(`VERIFY FAIL: ${error.stack || error.message}`); process.exitCode = 1 })
