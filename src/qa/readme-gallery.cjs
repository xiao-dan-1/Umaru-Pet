const assert = require('node:assert/strict')
const sharp = require('./load-sharp.cjs')

// Presentation order only. The atlas uses Codex's fixed row order.
const cells = [
  ['idle', '待机'], ['waving', '挥手'], ['review', '查看结果'],
  ['running-right', '向右跑'], ['running', '正在工作'], ['running-left', '向左跑'],
  ['jumping', '跳跃'], ['waiting', '等待回复'], ['failed', '任务失败']
]
const w = 132, h = 143
const rowHeight = 186
const height = rowHeight * 3

// An independently timed strip per action avoids a large shared loop and
// animated images inside SVG, which some browsers freeze on the first frame.
async function strip(name, frames, width, frameHeight) {
  const poses = []
  const period = frames.reduce((ms, frame) => ms + frame.delay, 0)
  let elapsed = 0
  const keys = frames.map(({ pixels, delay }) => {
    let index = poses.findIndex(pose => pixels.equals(pose))
    if (index < 0) index = poses.push(pixels) - 1
    const at = Number((100 * elapsed / period).toFixed(5))
    elapsed += delay
    return `${at}%{transform:translateY(${-index * h}px)}`
  })
  assert.ok(poses.length > 1, name + ' has no motion')
  const raw = { width, height: frameHeight * poses.length, channels: 4 }
  const webp = await sharp(Buffer.concat(poses), { raw })
    .resize(w, h * poses.length, { fit: 'fill' })
    .webp({ quality: 80, alphaQuality: 80, smartSubsample: true, effort: 4 }).toBuffer()
  return {
    css: `@keyframes pose-${name}{${keys.join('')}}\n#${name}{animation:pose-${name} ${period}ms steps(1,end) infinite var(--play,running)}`,
    image: `<image id="${name}" width="${w}" height="${h * poses.length}" href="data:image/webp;base64,${webp.toString('base64')}"/>`
  }
}

async function buildGallery(actions, width, frameHeight) {
  assert.deepEqual([...actions.keys()].sort(), cells.map(([name]) => name).sort())
  const styles = [], tiles = []
  for (const [index, [name, label]] of cells.entries()) {
    const frames = actions.get(name)
    let image
    if (name === 'running-left') {
      // The base builder checks that all eight left frames mirror the right.
      assert.deepEqual(frames.map(f => f.delay), actions.get('running-right').map(f => f.delay))
      image = `<use href="#running-right" transform="translate(${w} 0) scale(-1 1)"/>`
    } else {
      const track = await strip(name, frames, width, frameHeight)
      styles.push(track.css)
      image = track.image
    }
    const x = (index % 3) * 100 / 3, y = Math.floor(index / 3) * rowHeight
    // The outer viewport tracks the available column width. The inner one
    // clips to exactly one frame even on phones where the image scales down.
    tiles.push(`<svg x="${x}%" y="${y}" width="33.333333%" height="${rowHeight}">
  <svg y="6" width="100%" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMax meet">
    <svg width="${w}" height="${h}" overflow="hidden">${image}</svg>
  </svg>
  <text x="50%" y="${rowHeight - 13}">${label}</text>
</svg>`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" id="still" width="100%" height="${height}" lang="zh-CN">
<title>Umaru Pet · 九种动作</title>
<style>
text{font:600 16px system-ui,"Microsoft YaHei",sans-serif;text-anchor:middle;fill:#1f2328}
.base{fill:#fff}.band{fill:#f6f8fa}
.grid{stroke:#d1d9e0;fill:none;shape-rendering:crispEdges}
@media(prefers-color-scheme:dark){text{fill:#f0f6fc}.base{fill:#0d1117}.band{fill:#151b23}.grid{stroke:#3d444d}}
:root:target{--play:paused}
@media(prefers-reduced-motion:no-preference){
${styles.join('\n')}
}
</style>
<rect class="base" width="100%" height="100%"/>
<rect class="band" y="${rowHeight}" width="100%" height="${rowHeight}"/>
${tiles.join('\n')}
<g class="grid">
  <line x1="33.333333%" x2="33.333333%" y2="100%"/>
  <line x1="66.666667%" x2="66.666667%" y2="100%"/>
  <line x2="100%" y1="${rowHeight}" y2="${rowHeight}"/>
  <line x2="100%" y1="${2 * rowHeight}" y2="${2 * rowHeight}"/>
</g>
</svg>\n`
}

module.exports = { buildGallery, height, cells }
