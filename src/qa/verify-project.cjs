const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const sharp = require('./load-sharp.cjs')
const product = require('../../package.json')
const { petId, spriteName, archiveName, checkDistribution } = require('../distribution.cjs')
const { cells, height: galleryHeight } = require('./readme-gallery.cjs')

const root = path.resolve(__dirname, '../..')
const dist = path.join(root, 'dist')
const projectDir = path.join(dist, 'pets', petId)
const previewAtlas = path.join(dist, 'previews', petId + '.webp')
const archive = path.join(dist, 'packages', archiveName)
const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
const rows = [6, 8, 8, 4, 5, 8, 6, 6, 6]
const width = 1536
const height = 1872
const cellWidth = 192
const cellHeight = 208
let passedTests = 0

function pass(label) {
  passedTests++
  console.log('PASS', label)
}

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
      } else {
        assert.equal(bounds.visible, 0, `${atlasPath} ${pageLabel} unused cell ${row},${column} is not transparent`)
      }
    }
  }
}

function validateManifest(manifest, dir) {
  const manifestPath = path.join(dir, 'pet.json')
  assert.equal(manifest.id, path.basename(dir), `${manifestPath} id must match its directory`)
  assert.equal(manifest.id, petId, 'unexpected pet ID')
  assert.equal(typeof manifest.displayName, 'string', `${manifestPath} needs displayName`)
  assert.equal(manifest.displayName, product.displayName, 'the installed pet must use the project display name')
  assert.equal(typeof manifest.spritesheetPath, 'string', `${manifestPath} needs spritesheetPath`)
  assert.ok(!path.isAbsolute(manifest.spritesheetPath), `${manifestPath} cannot use an absolute sprite path`)
  assert.ok(!manifest.spritesheetPath.split(/[\\/]/u).includes('..'), `${manifestPath} cannot escape its directory`)
  assert.equal(manifest.spritesheetPath, spriteName, 'unexpected sprite filename')
  const atlasPath = path.join(dir, spriteName)
  assert.ok(fs.existsSync(atlasPath), `${atlasPath} is missing`)
  return { manifest, atlasPath }
}

function readManifest(dir) {
  const manifestPath = path.join(dir, 'pet.json')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  return validateManifest(manifest, dir)
}

async function checkPoses(data, atlasPath) {
  const seen = new Set()
  for (const [row, count] of rows.entries()) {
    for (let col = 0; col < count; col++) {
      const cell = cellBytes(data, width, col, row)
      if (row === 2) {
        const raw = { width: cellWidth, height: cellHeight, channels: 4 }
        const right = cellBytes(data, width, col, 1)
        const left = await sharp(right, { raw }).flop().raw().toBuffer()
        assert.ok(left.equals(cell), `${atlasPath} running poses must mirror each other in column ${col}`)
      }
      const key = cell.toString('base64')
      assert.ok(!seen.has(key), `${atlasPath} row ${row} column ${col} repeats a pose`)
      seen.add(key)
    }
  }
  assert.equal(seen.size, 57)
}

async function verifyStaticAtlas(atlasPath) {
  const bytes = fs.readFileSync(atlasPath)
  const metadata = await sharp(bytes, { animated: true }).metadata()
  assert.equal(metadata.pages ?? 1, 1, `${atlasPath} must contain exactly one page`)
  assert.ok(!metadata.isAnimated && !metadata.delay, `${atlasPath} must be a static atlas`)
  assert.equal(metadata.width, width, `${atlasPath} must be ${width} pixels wide`)
  assert.equal(metadata.height, height, `${atlasPath} must be ${height} pixels high`)
  assert.ok(metadata.format === 'webp' && metadata.hasAlpha, `${atlasPath} needs a transparent WebP`)
  assert.equal(metadata.channels, 4, `${atlasPath} must contain RGBA pixels`)
  const data = await sharp(bytes).ensureAlpha().raw().toBuffer()
  checkPageCells(data, atlasPath, 'static page')
  await checkPoses(data, atlasPath)
}

async function verifyAnimatedAtlas(atlasPath) {
  const bytes = fs.readFileSync(atlasPath)
  const metadata = await sharp(bytes, { animated: true }).metadata()
  assert.equal(metadata.width, width, `${atlasPath} must be ${width} pixels wide`)
  assert.equal(metadata.pageHeight, height, `${atlasPath} must have ${height}-pixel pages`)
  assert.equal(metadata.pages, 34, `${atlasPath} must contain 34 animation pages`)
  assert.equal(metadata.channels, 4, `${atlasPath} must contain RGBA pixels`)
  assert.equal(metadata.loop, 0, `${atlasPath} must loop forever`)
  assert.equal(metadata.delay.reduce((sum, value) => sum + value, 0), 1640, `${atlasPath} timing must total 1640 ms`)

  let firstPage
  const idleCells = new Set()
  const workCells = new Set()
  for (let page = 0; page < metadata.pages; page += 1) {
    const data = await sharp(bytes, { page, pages: 1 }).ensureAlpha().raw().toBuffer()
    checkPageCells(data, atlasPath, `page ${page}`)
    if (page === 0) firstPage = data
    else {
      for (const row of [1, 2, 3, 4, 5, 6, 8]) {
        const start = row * cellHeight * width * 4
        const end = start + cellHeight * width * 4
        assert.ok(data.subarray(start, end).equals(firstPage.subarray(start, end)),
          `${atlasPath} changed row ${row} on page ${page}`)
      }
    }
    // The preview animates even when the browser keeps the crop in its first column.
    idleCells.add(cellBytes(data, width, 0, 0).toString('base64'))
    workCells.add(cellBytes(data, width, 0, 7).toString('base64'))
  }
  assert.ok(idleCells.size >= 6, `${atlasPath} has fewer than six idle animation poses`)
  assert.ok(workCells.size >= 12, `${atlasPath} has fewer than twelve work animation poses`)
  return { pages: metadata.pages, idleCells: idleCells.size, workCells: workCells.size }
}

async function verifyPackage(dir) {
  const { atlasPath } = readManifest(dir)
  await verifyStaticAtlas(atlasPath)
}

function verifyInstalledCopy(installedDir) {
  for (const file of ['pet.json', spriteName]) {
    const installed = path.join(installedDir, file)
    assert.ok(fs.readFileSync(installed).equals(fs.readFileSync(path.join(projectDir, file))),
      `${installed} must match the project artifact byte-for-byte`)
  }
}

function verifyArchive(dir) {
  const { manifest } = readManifest(dir)
  const files = ['pet.json', manifest.spritesheetPath]
  const entries = files.map(file => manifest.id + '/' + file)
  const windows = process.platform === 'win32'
  const tool = windows ? 'tar.exe' : 'unzip'
  const list = execFileSync(tool, windows ? ['-tf', archive] : ['-Z1', archive], { encoding: 'utf8', windowsHide: true })
  assert.deepEqual(list.trimEnd().split(/\r?\n/).sort(), [...entries].sort(), 'unexpected ZIP entries')
  for (const [i, entry] of entries.entries()) {
    const expected = fs.readFileSync(path.join(dir, files[i]))
    const args = windows ? ['-xOf', archive, entry] : ['-p', archive, entry]
    const bytes = execFileSync(tool, args, { maxBuffer: Math.max(expected.length, 64 * 1024) + 1, windowsHide: true })
    assert.ok(bytes.equals(expected), `ZIP entry ${entry} differs from its package file`)
  }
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
  pass(`README: one gallery, ${Buffer.byteLength(gallery)} bytes, ${cells.length} GIF links`)
}

async function expectFailure(label, fn, expected) {
  await assert.rejects(async () => fn(), expected, label)
  pass('mutation: ' + label)
}

async function selfTest(readme) {
  await expectFailure('extra inline GIF rejected', () => checkReadme(readme + '\n![idle](docs/images/states/idle.gif)'),
    /README should load one preview image/)
  await expectFailure('unreserved gallery height rejected', () => checkReadme(readme.replace(/<img\b[^>]*>/, tag =>
    tag.replace(/ height="\d+"/, ''))), /README must reserve the gallery height/)
  const { manifest } = readManifest(projectDir)
  await expectFailure('manifest identity mismatch', () => validateManifest({ ...manifest, id: 'wrong-id' }, projectDir),
    /id must match its directory/)
  await expectFailure('unexpected display name', () => validateManifest({ ...manifest, displayName: 'wrong-name' }, projectDir),
    /must use the project display name/)
  await expectFailure('escaping sprite path', () => validateManifest({ ...manifest, spritesheetPath: '../other.webp' }, projectDir),
    /cannot escape its directory/)
  await expectFailure('unregistered sprite filename', () => validateManifest({ ...manifest, spritesheetPath: 'other.webp' }, projectDir),
    /unexpected sprite filename/)

  const tempDir = fs.realpathSync(os.tmpdir())
  const tempRoot = fs.mkdtempSync(path.join(tempDir, 'umaru-pet-self-test-'))
  const dir = path.join(tempRoot, 'pets', petId)
  try {
    fs.cpSync(dist, tempRoot, { recursive: true })
    checkDistribution(tempRoot)
    for (const name of ['umaru', 'umaru-live', 'unknown']) {
      const extra = path.join(tempRoot, 'pets', name)
      fs.mkdirSync(extra)
      await expectFailure('unregistered pet directory ' + name, () => checkDistribution(tempRoot), /unregistered output/)
      fs.rmdirSync(extra)
    }
    const zip = path.join(tempRoot, 'packages', archiveName)
    const extraZip = path.join(tempRoot, 'packages', 'obsolete.zip')
    fs.copyFileSync(zip, extraZip)
    await expectFailure('second ZIP before build', () => checkDistribution(tempRoot, { allowMissing: true }), /unregistered output/)
    fs.unlinkSync(extraZip)
    fs.unlinkSync(zip)
    await expectFailure('missing installation ZIP', () => checkDistribution(tempRoot), /missing output/)
    fs.copyFileSync(archive, zip)
    fs.writeFileSync(path.join(dir, 'extra.webp'), '')
    await expectFailure('extra file in a pet package', () => checkDistribution(tempRoot), /unregistered output/)
    fs.unlinkSync(path.join(dir, 'extra.webp'))
    const sprite = path.join(dir, manifest.spritesheetPath)
    fs.appendFileSync(path.join(dir, 'pet.json'), '\n')
    await expectFailure('installed manifest byte mismatch', () => verifyInstalledCopy(dir),
      /pet\.json must match the project artifact byte-for-byte/)
    fs.copyFileSync(path.join(projectDir, 'pet.json'), path.join(dir, 'pet.json'))
    fs.copyFileSync(previewAtlas, sprite)
    await expectFailure('atlas differs between ZIP and package', () => verifyArchive(dir),
      /spritesheet\.webp differs from its package file/)
    await expectFailure('animated preview in a pet package', () => verifyPackage(dir), /must contain exactly one page/)
    const previewPage = sharp(fs.readFileSync(previewAtlas), { page: 0, pages: 1 })
    fs.writeFileSync(sprite, await previewPage.clone().webp({ lossless: true, exact: true }).toBuffer())
    await expectFailure('first preview page used as a static pet', () => verifyPackage(dir), /row 0 column 1 repeats a pose/)
    const pixels = await sharp(path.join(projectDir, manifest.spritesheetPath)).ensureAlpha().raw().toBuffer()
    const wrongDirection = Buffer.from(pixels)
    const rowBytes = cellHeight * width * 4
    pixels.copy(wrongDirection, 2 * rowBytes, rowBytes, 2 * rowBytes)
    await expectFailure('wrong horizontal direction', () => checkPoses(wrongDirection, sprite), /running poses must mirror/)
    const top = 7 * cellHeight
    const repeatedWork = await previewPage.extract({ top, left: 0, width, height: cellHeight }).ensureAlpha().raw().toBuffer()
    repeatedWork.copy(pixels, top * width * 4)
    fs.writeFileSync(sprite, await sharp(pixels, { raw: { width, height, channels: 4 } })
      .webp({ lossless: true, exact: true }).toBuffer())
    await expectFailure('six identical work poses in a static pet', () => verifyPackage(dir), /row 7 column 1 repeats a pose/)
  } finally {
    assert.equal(path.dirname(fs.realpathSync(tempRoot)), tempDir)
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function main() {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  verifyGallery(readme)
  checkDistribution(dist)
  pass(`one pet directory (${petId}), one ZIP and registered previews`)
  await verifyPackage(projectDir)
  pass(`${petId}: single-page RGBA atlas, margins, transparency, 57 distinct poses and mirrored running rows`)
  const installed = path.join(codexHome, 'pets', petId)
  if (fs.existsSync(installed)) {
    verifyInstalledCopy(installed)
    pass(`${petId}: installed manifest and atlas match byte-for-byte`)
  }
  verifyArchive(projectDir)
  pass('installation ZIP: two entries matching the verified static package')
  const preview = await verifyAnimatedAtlas(previewAtlas)
  pass(`smooth preview: ${preview.pages} pages, ${preview.idleCells} idle poses, ${preview.workCells} work poses`)
  if (process.argv.includes('--self-test')) await selfTest(readme)
  assert.ok(passedTests > 0, 'verification executed zero tests')
  console.log(`VERIFY PASS: ${passedTests} tests, one static pet package and one animated preview.`)
  if (!process.argv.includes('--self-test')) console.log('VERIFY NOTE: negative mutation tests were not run. Use npm run verify:self-test.')
}

main().catch((error) => { console.error(`VERIFY FAIL: ${error.stack || error.message}`); process.exitCode = 1 })
