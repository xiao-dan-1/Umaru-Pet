// Rebuild the local Codex pet from the five transparent animation sheets.
// Node.js with sharp >= 0.35. Run with `npm run build:live` from the project.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const sharp = require('./qa/load-sharp.cjs')
const project = path.resolve(__dirname, '..')
const dest = path.join(project, 'dist', 'pets', 'umaru-live')
const previewDir = path.join(project, 'dist', 'previews')
const reportDir = path.join(project, 'reports')
const cellW = 192, cellH = 208
const dimensions = {home:[3,4],dash:[4,2],cheer:[3,3],flop:[4,2],quiet:[3,4]}
const durations = require('./timing.cjs')
const raw=(width,height)=>({raw:{width,height,channels:4}})
async function extract(name) {
  const [cols,rows]=dimensions[name]
  const {data,info}=await sharp(path.join(project, 'assets', 'strips', name+'.png')).ensureAlpha().raw().toBuffer({resolveWithObject:true})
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
  console.log(name,pieces.map(a=>`${a.index} [${a.l},${a.t}] ${a.w}x${a.h}`).join('  '))
  assert.equal(pieces.length,cols*rows)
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
    return {width:a.w,height:a.h,buf}
  })
}

// Page, first pose, scale or array of scales, vertical clearance above baseline, mirror.
const layout=[
  ['home',0,.581,[0,0,0,0,0,0]],
  ['dash',0,.454,[14,0,0,8,16,0,0,8]],
  ['dash',0,.454,[14,0,0,8,16,0,0,8],true],
  ['cheer',0,.504,[0,0,0,0]],
  ['cheer',4,.454,[0,16,33,14,0]],
  ['flop',0,[.443,.44,.426,.407,.427,.423,.416,.401],[0,0,0,0,0,0,0,0]],
  ['quiet',0,.559,[0,0,0,0,0,0]],
  ['home',6,.581,[0,0,0,0,0,0]],
  ['quiet',6,.56,[0,0,0,0,0,0]]
]
const atlasW=8*cellW,atlasH=9*cellH
const dims=raw(atlasW,atlasH)
async function build(){
  fs.mkdirSync(dest,{recursive:true})
  const sheets={}
  for(const name of Object.keys(dimensions))sheets[name]=await extract(name)
  const result=Buffer.alloc(4*atlasW*atlasH)
  for (let row=0;row<9;row++){
    const [name,start,scale,lift,flip]=layout[row]
    assert.equal(lift.length,durations[row].length)
    for(let col=0;col<lift.length;col++){
      const a=sheets[name][start+col]
      const ratio=Array.isArray(scale)?scale[col]:scale
      const w=Math.round(a.width*ratio),h=Math.round(a.height*ratio)
      const l=Math.floor((cellW-w)/2),t=201-lift[col]-h
      assert(l>=5&&t>=5,`margin ${row},${col} ${l},${t}`)
      const pixels=await sharp(a.buf,raw(a.width,a.height)).resize(w,h,{fit:'fill',kernel:'lanczos3'}).raw().toBuffer()
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const j=4*(y*w+x)
        if(pixels[j+3]<5)continue
        const tX=col*cellW+(flip?cellW-1-l-x:l+x),tY=row*cellH+t+y
        pixels.copy(result,4*(tY*atlasW+tX),j,j+4)
      }
    }
  }
  const bytes=await sharp(result,dims).webp({lossless:true,exact:true,effort:6}).toBuffer()
  const decoded=await sharp(bytes).ensureAlpha().raw().toBuffer()
  assert(decoded.equals(result),'Atlas was not encoded losslessly')
  const manifest={
    id:'umaru-live',displayName:'小埋 · 动态版',
    description:'橙色仓鼠斗篷的小埋，陪你写代码、吃薯片、翻漫画，困了就抱着零食打个盹。',
    spritesheetPath:'spritesheet.webp'
  }
  fs.writeFileSync(path.join(dest,manifest.spritesheetPath),bytes)
  fs.writeFileSync(path.join(dest,'pet.json'),JSON.stringify(manifest,null,2)+'\n')
  console.log('Base atlas',bytes.length,'bytes')
  return bytes
}

// Verify the actual decoded pixels and preview the nine states on a continuous loop.
async function previews(bytes){
  const data=await sharp(bytes).ensureAlpha().raw().toBuffer()
  const cells=[], uniques=new Set()
  for(let row=0;row<9;row++){
    const line=[]
    for(let col=0;col<8;col++){
      const buf=Buffer.alloc(cellW*cellH*4)
      let n=0
      for(let y=0;y<cellH;y++){
        const i=((row*cellH+y)*atlasW+col*cellW)*4
        data.copy(buf,y*cellW*4,i,i+cellW*4)
        for(let x=0;x<cellW;x++) if(data[i+x*4+3]){
          assert(x>=4&&x<cellW-4&&y>=4&&y<cellH-4)
          n++
        }
      }
      if(col>=durations[row].length){assert.equal(n,0);continue}
      assert(n>9500,`sparse cell ${row}, ${col}`)
      uniques.add(buf.toString('base64'))
      line.push(buf)
    }
    cells.push(line)
  }
  assert.equal(uniques.size,57)
  for(let i=0;i<8;i++){
    const reversed=await sharp(cells[1][i],raw(cellW,cellH)).flop().raw().toBuffer()
    assert(reversed.equals(cells[2][i]))
  }
  const sequence=[0,7,7,3,4,1,2,5,6,8]
  const frames=sequence.flatMap(r=>cells[r])
  const delay=sequence.flatMap(r=>durations[r])
  const gif=await sharp(Buffer.concat(frames),{raw:{width:cellW,height:cellH*frames.length,channels:4,pageHeight:cellH}})
     .gif({delay,loop:0,effort:8,dither:0.5,keepDuplicateFrames:true}).toBuffer()
  const meta=await sharp(gif,{animated:true}).metadata()
  console.log('Preview:',meta.pages,'frames;',meta.pageHeight,'px;',meta.loop,'loop;',gif.length,'bytes')
  assert.equal(meta.pages,frames.length)
  assert.deepEqual(meta.delay,delay)
  assert.equal(meta.loop,0)
  fs.mkdirSync(previewDir,{recursive:true})
  fs.mkdirSync(reportDir,{recursive:true})
  fs.writeFileSync(path.join(previewDir,'umaru-live.gif'),gif)
  await sharp(bytes).flatten({background:'#303546'}).resize(1120).png().toFile(path.join(reportDir,'umaru-live-contact.png'))
}

build().then(previews).catch(e=>{console.error(e);process.exitCode=1})
