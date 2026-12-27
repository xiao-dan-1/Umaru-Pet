const {chromium}=require('../qa/load-playwright.cjs')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const sharp=require('../qa/load-sharp.cjs')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const checkGallery=require('./check-gallery.cjs')
;(async()=>{
 const exe=['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(f=>fs.existsSync(f))
 const browser=await chromium.launch({headless:true,executablePath:exe})
 try {
 const page=await browser.newPage({viewport:{width:850,height:820}})
 const pageErrors=[]
 page.on('pageerror',e=>pageErrors.push(String(e)))
 await page.goto(pathToFileURL(path.resolve(__dirname,'../../dist/previews/umaru-compare.html')).href)
 await page.waitForTimeout(500)
 const records=await page.locator('.cel').evaluateAll(items=>items.map(x=>{const b=x.getBoundingClientRect();return {left:Math.round(b.left),top:Math.round(b.top),width:Math.floor(b.width),height:Math.floor(b.height)}}))
 await page.screenshot({path:path.resolve(__dirname,'../../reports/umaru-compare-preview.png')})
 const session=await page.context().newCDPSession(page)
 const count=[new Set(),new Set(),new Set(),new Set()],steps=[[],[],[],[]]
 const start=Date.now()
 let total=0
 while(Date.now()-start<6720){
   const shot=Buffer.from((await session.send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true})).data,'base64')
   const {data,info}=await sharp(shot).removeAlpha().raw().toBuffer({resolveWithObject:true})
   const ts=Date.now()-start
   for(let i=0;i<4;i++){
     const {left,top,width,height}=records[i]
     let sum=0
     for(let j=0;j<height;j++) for(let k=0;k<width;k+=2) {
        const pos=(info.width*(top+j)+left+k)*3
        sum+=data[pos]+data[pos+1]*2+data[pos+2]*3
     }
     count[i].add(sum)
     if(steps[i].at(-1)?.sum!==sum)steps[i].push({ts,sum})
   }
   total++
 }
 console.log({total,unique:count.map(s=>s.size),changes:steps.map(x=>x.length),newWorkingChanges:steps[3].slice(0,20).map(x=>x.ts),newIdleChanges:steps[1].slice(0,20).map(x=>x.ts)})
 assert(count[1].size>=4&&count[3].size>=10)
 await page.locator('#theme').click()
 await page.locator('#size').click()
 await page.setViewportSize({width:390,height:760})
 assert(await page.evaluate(()=>document.body.scrollWidth<=window.innerWidth))
 await page.screenshot({path:path.resolve(__dirname,'../../reports/umaru-compare-mobile.png')})
 assert.deepEqual(pageErrors,[],`browser page errors: ${pageErrors.join(' | ')}`)
 await checkGallery(browser)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
