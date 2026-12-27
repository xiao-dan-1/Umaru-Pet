const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function loadSharp() {
  try {
    return require('sharp')
  } catch {}

  const candidates = [
    process.env.CODEX_SHARP_PATH,
    path.join(
      os.homedir(),
      '.cache',
      'codex-runtimes',
      'codex-primary-runtime',
      'dependencies',
      'node',
      'node_modules',
      'sharp',
    ),
  ].filter(Boolean)

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      return require(candidate)
    } catch {}
  }

  throw new Error(
    'sharp is required. Install it locally or set CODEX_SHARP_PATH to the sharp package directory.',
  )
}

module.exports = loadSharp()
