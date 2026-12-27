const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function loadPlaywright() {
  try {
    return require('playwright')
  } catch {}

  const candidates = [
    process.env.CODEX_PLAYWRIGHT_PATH,
    path.join(
      os.homedir(),
      '.cache',
      'codex-runtimes',
      'codex-primary-runtime',
      'dependencies',
      'node',
      'node_modules',
      'playwright',
    ),
  ].filter(Boolean)

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      return require(candidate)
    } catch {}
  }

  throw new Error(
    'playwright is required. Install it locally or set CODEX_PLAYWRIGHT_PATH to the playwright package directory.',
  )
}

module.exports = loadPlaywright()
