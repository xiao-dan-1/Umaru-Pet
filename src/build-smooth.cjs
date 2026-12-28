// Build the installable atlas and the separate smooth preview from source art.
// Node.js with sharp >= 0.35. Run with `npm run build:smooth` from the project.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const sharp = require('./qa/load-sharp.cjs')
const product = require('../package.json')
const durations = require('./timing.cjs')
const { petId, spriteName, archiveName, checkDistribution } = require('./distribution.cjs')
const project = path.resolve(__dirname,'..')
const dist = path.join(project, 'dist')
const previews = path.join(dist, 'previews')
const dest = path.join(dist, 'pets', petId)

async function extract(folder, name, cols, rows) {
  const {data,info}=await sharp(path.join(project,'assets',folder,name+'.png')).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const {width:w,height:h}=info
  const count=w*h,owner=new Int32Array(count),q=new Int32Array(count)
  const pieces=[]
  let id=0
  // Isolate each silhouette by connectivity, including when a hand crosses a cell boundary.
  for(let start=0;start<count;start++){
    if(owner[start]||data[4*start+3]<18) continue
    let n=1,l=w,t=h,r=0,b=0
    q[0]=start
    owner[start]=++id
    for(let j=0;j<n;j++){
      const here=q[j],x=here%w,y=(here/w)|0
      l=Math.min(x,l); r=Math.max(x,r); t=Math.min(y,t); b=Math.max(y,b)
      for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++){
        for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
          const k=yy*w+xx
          if(owner[k]||data[k*4+3]<18) continue
          owner[k]=id
          q[n++]=k
        }
      }
    }
    if(n>5000) {
      const row=Math.floor((t+b)*.5*rows/h), col=Math.floor((l+r)*.5*cols/w)
      pieces.push({id,l,t,r,b,w:r-l+1,h:b-t+1,n,index:row*cols+col})
    }
  }
  pieces.sort((a,b)=>a.index-b.index)
  assert.equal(pieces.length,cols*rows, `unexpected pose count in ${name}.png`)
  return pieces.map((a,i)=>{
    assert.equal(a.index,i)
    assert(a.l>0&&a.r<w-1&&a.t>0&&a.b<h-1,`source cut off: ${name} ${i}`)
    const buf=Buffer.alloc(a.w*a.h*4)
    for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){
      const src=(a.t+y)*w+a.l+x
      if(owner[src]!==a.id)continue
      const k=4*(y*a.w+x)
      data.copy(buf,k,src*4,src*4+4)
      if(buf[k+3]>=245)buf[k+3]=255
    }
    return {width:a.w,height:a.h,left:a.l,top:a.t,buf}
  })
}

const W=192,H=208,aw=W*8,ah=H*9, opts=(width,height)=>({raw:{width,height,channels:4}})
function block(pixels,srcWidth,left,top,width,height) {
  const buf=Buffer.alloc(width*height*4)
  for (let y=0;y<height;y++){
    const from=4*((top+y)*srcWidth+left)
    pixels.copy(buf,y*4*width,from,from+4*width)
  }
  return buf
}
function place(source,target,tw,x,y,w,h){
  for(let j=0;j<h;j++){
    source.copy(target,4*((y+j)*tw+x),j*4*w,(j+1)*4*w)
  }
}
// Both outputs share these seven rows. Rows 0 and 7 come from the registered cels.
async function makeBase() {
  const pixels = Buffer.alloc(aw * ah * 4)
  const dash = await extract('strips', 'dash', 4, 2)
  const cheer = await extract('strips', 'cheer', 3, 3)
  const flop = await extract('strips', 'flop', 4, 2)
  const quiet = await extract('strips', 'quiet', 3, 4)

  async function drawRow(row, poses, scale, lift = []) {
    assert.equal(poses.length, durations[row].length)
    for (const [col, pose] of poses.entries()) {
      const ratio = Array.isArray(scale) ? scale[col] : scale
      const w = Math.round(pose.width * ratio)
      const h = Math.round(pose.height * ratio)
      const left = Math.floor((W - w) / 2)
      const top = 201 - (lift[col] ?? 0) - h
      assert(left >= 5 && top >= 5 && top + h <= H - 5, `margin ${row},${col}`)
      const data = await sharp(pose.buf, opts(pose.width, pose.height))
        .resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer()
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = 4 * (y * w + x)
        if (data[i + 3] < 5) continue
        const offset = (row * H + top + y) * aw + col * W
        data.copy(pixels, 4 * (offset + left + x), i, i + 4)
        // Mirror within the whole cell so odd widths keep their original alignment.
        if (row === 1) data.copy(pixels, 4 * (offset + H * aw + W - 1 - left - x), i, i + 4)
      }
    }
  }

  await drawRow(1, dash, .454, [14, 0, 0, 8, 16, 0, 0, 8])
  await drawRow(3, cheer.slice(0, 4), .504)
  await drawRow(4, cheer.slice(4), .454, [0, 16, 33, 14, 0])
  await drawRow(5, flop, [.443, .44, .426, .407, .427, .423, .416, .401])
  await drawRow(6, quiet.slice(0, 6), .559)
  await drawRow(8, quiet.slice(6), .56)
  return pixels
}

// Keep the cloak, feet, bag and right hand on one fixed registration.
// The lids, lips and moving arm are discrete drawings picked from the cel sheet.
async function makeActors(){
  const poses=await extract('smooth', 'cels', 4, 4)
  const sheets=poses.map(({buf,width,height,left,top},i)=>{
    const result=Buffer.alloc(264*276*4)
    const x=left-[26,339,653,966][i%4]+1, y=top-[12,326,640,953][i>>2]+1
    assert(x>=0&&x+width<=264&&y>=0&&y+height<=276)
    place(buf,result,264,x,y,width,height)
    return result
  })
  const render=async(index,rest,height)=>{
    const layer=sheets[index], locked=Buffer.from(sheets[0])
    for (let y=0;y<276;y++)for(let x=0;x<264;x++) {
      const eye=x>=70&&x<=196&&y>=64&&y<125
      const face=x>=62&&x<=200&&y>=63&&y<156
      const grab=x>=64&&x<145&&y>=124&&y<=214
      if(rest?eye:face||grab) {
        const n=4*(y*264+x)
        layer.copy(locked,n,n,n+4)
      }
    }
    const output=Buffer.alloc(4*W*H)
    const image=await sharp(locked,opts(264,276)).resize(180,height,{fit:'fill',kernel:'lanczos3'}).raw().toBuffer()
    for(let k=3;k<image.length;k+=4)if(image[k]<6)image.fill(0,k-3,k+1)
    place(image,output,W,6,202-height,180,height)
    return output
  }
  const idles=[],work=[]
  for(let i=0;i<4;i++)idles.push(await render(i,true,188))
  for(let i=4;i<16;i++)work.push(await render(i,false,188))
  // Small registered variation in scale with a constant floor baseline.
  idles.push(await render(0,true,187),await render(0,true,186))
  return {idles,work}
}
// The work cycle uses 12 real drawings over the same 820 ms as the old six.
// The independently timed blink lasts 340 ms, fully shut for 80 ms.
// The two tracks share a 1640 ms period. No update depends on Codex's current column.
const workTimes=[0,90,150,210,270,330,390,450,550,620,690,750]
const keys=[]
for (let beat of [0,820])workTimes.forEach((t,i)=>keys.push({t:t+beat,work:[5,6,7,8,9,10,11,12,13,14,4,15][i]}))
for(let [t,idle] of [[240,4],[500,0],[720,1],[785,2],[855,3],[935,2],[1000,1],[1060,0],[1320,4],[1540,5]]){
  keys.push({t,idle})
}
keys.sort((a,b)=>a.t-b.t)
let rest=5, snacking=5
const story=keys.map((e,i)=>{
  rest=e.idle??rest
  snacking=e.work??snacking
  const dur=(keys[i+1]?.t??1640)-e.t
  assert(dur>=25)
  return [rest,snacking,dur]
})
const lengths=story.map(s=>s[2])
const period=lengths.reduce((a,b)=>a+b,0)
function actor(sets,step,row){
  return row===0 ? sets.idles[story[step][0]] : sets.work[story[step][1]-4]
}
async function encodeStaticAtlas(sets, base) {
  const pixels = Buffer.from(base)
  const blink = [0, 4, 1, 3, 2, 5]
  for (const [column, pose] of blink.entries()) {
    place(sets.idles[pose], pixels, aw, W * column, 0, W, H)
    // Six evenly spaced drawings span reaching, biting, chewing and lowering the hand.
    place(sets.work[column * 2], pixels, aw, W * column, 7 * H, W, H)
  }
  const bytes = await sharp(pixels, opts(aw, ah)).webp({ lossless: true, exact: true, effort: 6 }).toBuffer()
  const meta = await sharp(bytes, { animated: true }).metadata()
  assert.equal(meta.pages ?? 1, 1)
  assert.equal(meta.width, aw)
  assert.equal(meta.height, ah)
  assert.equal(meta.channels, 4)
  const decoded = await sharp(bytes).ensureAlpha().raw().toBuffer()
  assert(decoded.equals(pixels), 'Atlas was not encoded losslessly')
  return bytes
}
async function contact(sets){
  const pixels=Buffer.alloc(4*W*4*H*4)
  for(let i=0;i<16;i++) place(i<4?sets.idles[i]:sets.work[i-4],pixels,W*4,W*(i%4),H*Math.floor(i/4),W,H)
  await sharp(pixels,opts(4*W,4*H)).flatten({background:'#36323c'}).png().toFile(path.join(project,'reports','umaru-smooth-contact.png'))
}

// Encode a full canvas first, then use lossless WebP animation rectangles to
// update one row at a time. No app files, timers or preferences are modified.
function chunk(tag,body){
  const header=Buffer.alloc(8)
  header.write(tag,0,4,'ascii')
  header.writeUInt32LE(body.length,4)
  return Buffer.concat([header,body,Buffer.alloc(body.length&1)])
}
async function encodeRect(pixels,width,height,left,top,delay){
  assert(!(left%2||top%2))
  const encoded=await sharp(pixels,opts(width,height)).webp({lossless:true,exact:true,effort:5}).toBuffer()
  assert.equal(encoded.toString('ascii',12,16),'VP8L')
  const offset=Buffer.alloc(16)
  ;[left/2,top/2,width-1,height-1,delay].forEach((v,i)=>offset.writeUIntLE(v,i*3,3))
  offset[15]=2 // replace the specified rectangle, retain the rest of the canvas
  return chunk('ANMF',Buffer.concat([offset,encoded.subarray(12)]))
}
function rowOnSheet(pixels,row,cel){
  for(let c=0;c<6;c++)place(cel,pixels,aw,W*c,row*H,W,H)
}
async function encodePreview(sets,base){
  const vp8=Buffer.alloc(10)
  vp8[0]=0x12
  vp8.writeUIntLE(aw-1,4,3)
  vp8.writeUIntLE(ah-1,7,3)
  const chunks=[Buffer.from('WEBP'),chunk('VP8X',vp8),chunk('ANIM',Buffer.alloc(6))]
  const pixels=Buffer.from(base)
  for(let r of [0,7])rowOnSheet(pixels,r,actor(sets,0,r))
  chunks.push(await encodeRect(pixels,aw,ah,0,0,lengths[0]))
  for(let step=1;step<story.length;step++){
    const changes=[0,7].filter(row=>actor(sets,step,row)!==actor(sets,step-1,row))
    assert.equal(changes.length,1)
    const row=changes[0], a=actor(sets,step-1,row), b=actor(sets,step,row)
    let x0=W,y0=H,x1=0,y1=0
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const at=4*(y*W+x)
      if(a.readUInt32LE(at)===b.readUInt32LE(at))continue
      x0=Math.min(x,x0); x1=Math.max(x,x1); y0=Math.min(y,y0); y1=Math.max(y,y1)
    }
    x0&=~1; y0&=~1
    rowOnSheet(pixels,row,b)
    const width=W*5+x1+1-x0, height=y1+1-y0, top=row*H+y0
    assert(width>0&&height>0)
    const rect=block(pixels,aw,x0,top,width,height)
    chunks.push(await encodeRect(rect,width,height,x0,top,lengths[step]))
  }
  const bytes=chunk('RIFF',Buffer.concat(chunks))
  const meta=await sharp(bytes,{animated:true}).metadata()
  assert.equal(meta.pages,story.length)
  assert.equal(meta.loop,0)
  assert.equal(meta.width,aw)
  assert.equal(meta.pageHeight,ah)
  assert.deepEqual(meta.delay,lengths)
  console.log('Preview',bytes.length,'bytes,',period,'ms,',meta.pages,'pages')
  return bytes
}
function packagePet(manifest) {
  const { execFileSync } = require('node:child_process')
  const packages = path.join(dist, 'packages')
  fs.mkdirSync(packages, { recursive: true })
  const archive = path.join(packages, archiveName)
  const files = [petId + '/pet.json', petId + '/' + manifest.spritesheetPath]
  const options = { cwd: path.dirname(dest), windowsHide: true }
  if (process.platform === 'win32') {
    execFileSync('tar.exe', ['-a', '-cf', archive, ...files], options)
  } else {
    execFileSync('zip', ['-q', '-FS', archive, ...files], options)
  }
  console.log('Packaged', manifest.displayName, archive)
}

async function build(){
  checkDistribution(dist, { allowMissing: true })
  fs.mkdirSync(path.join(project,'reports'),{recursive:true})
  fs.mkdirSync(previews,{recursive:true})
  const sets=await makeActors()
  await contact(sets)
  const base = await makeBase()
  const staticBytes = await encodeStaticAtlas(sets, base)
  const previewBytes = await encodePreview(sets, base)
  fs.mkdirSync(dest,{recursive:true})
  const manifest = {
    id: petId,
    displayName: product.displayName,
    description: '你写代码，小埋吃薯片。等你回复时打个盹，任务一完成就翻开漫画。',
    spritesheetPath: spriteName
  }
  fs.writeFileSync(path.join(dest,manifest.spritesheetPath),staticBytes)
  fs.writeFileSync(path.join(dest,'pet.json'),JSON.stringify(manifest,null,2)+'\n')
  fs.writeFileSync(path.join(previews, petId + '.webp'), previewBytes)
  console.log('Static package atlas', staticBytes.length, 'bytes')
  packagePet(manifest)
  checkDistribution(dist)
}
build().catch(e=>{console.error(e);process.exitCode=1})
