const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const product = require('../package.json')

// The installed ID stays fixed even if the name on the card changes.
const petId = 'umaru-smooth'
const spriteName = 'spritesheet.webp'
const archiveName = product.name + '.zip'

// Check existing entries before building. Never delete a user's files to make a build pass.
function checkDistribution(dist, { allowMissing = false } = {}) {
  function check(dir, folders, files, optional = []) {
    if (allowMissing && !fs.existsSync(dir)) return
    const entries = fs.readdirSync(dir, { withFileTypes: true })
    for (const entry of entries) {
      const allowed = entry.isDirectory() ? folders : entry.isFile() ? [...files, ...optional] : []
      assert.ok(allowed.includes(entry.name), `unregistered output: ${path.join(dir, entry.name)}`)
    }
    if (!allowMissing) {
      for (const name of [...folders, ...files]) {
        assert.ok(entries.some(entry => entry.name === name), `missing output: ${path.join(dir, name)}`)
      }
    }
  }

  check(dist, ['pets', 'packages', 'previews'], [])
  check(path.join(dist, 'pets'), [petId], [])
  check(path.join(dist, 'pets', petId), [], ['pet.json', spriteName])
  check(path.join(dist, 'packages'), [], [archiveName])
  check(path.join(dist, 'previews'), [], [petId + '.webp'], [petId + '.gif', 'umaru-compare.html'])
}

module.exports = { petId, spriteName, archiveName, checkDistribution }
