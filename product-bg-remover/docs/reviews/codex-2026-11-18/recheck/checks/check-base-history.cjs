const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const ROOT=path.resolve(process.argv[2]||process.cwd());
const OUT=path.resolve(process.argv[3]||path.join(__dirname,'../evidence'));fs.mkdirSync(OUT,{recursive:true});
const {chromium}=require(path.join(ROOT,'node_modules/playwright'));
(async()=>{
const {serve}=await import(pathToFileURL(path.join(ROOT,'scripts/static_server.mjs')).href);
const server=await serve(path.join(ROOT,'dist'),4729),browser=await chromium.launch();
try {
const page=await browser.newPage();await page.goto('http://localhost:4729');
const worker=fs.readdirSync(path.join(ROOT,'dist/assets')).find(x=>x.startsWith('segmentation.worker-'));
const cases=JSON.parse(fs.readFileSync(path.join(ROOT,'evaluation/real/cases.json'),'utf8'));
const strokes=JSON.parse(fs.readFileSync(path.join(ROOT,'evaluation/real/strokes.json'),'utf8'));
const results=[];
for(const id of ['coco269866_microwave','coco228981_cell-phone','coco426253_microwave']) {
 const c=cases.find(c=>c.sample_id===id),st=strokes[id].strokes;
 const result=await page.evaluate(async({worker,c,st})=>{
  const w=new Worker('/assets/'+worker);
  const job=req=>new Promise(resolve=>{w.onmessage=e=>resolve(e.data);w.postMessage(req)});
  await job({type:'init',vendorUrl:'/vendor/opencv/opencv.js'});
  let b64=window.__photoData;
  const imgBlob=await(await fetch(b64)).blob(),bmp=await createImageBitmap(imgBlob);
  const canvas=new OffscreenCanvas(bmp.width,bmp.height),ctx=canvas.getContext('2d');ctx.drawImage(bmp,0,0);bmp.close();
  const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer;
  let jid=0;const basic={type:'segment',imageId:1,width:canvas.width,height:canvas.height,rgba,roi:c.roi,postprocess:false,rngSeed:12345};
  const base1=await job({...basic,jobId:++jid,mode:'rect',iterations:1,strokes:[]});
  const base3=await job({...basic,jobId:++jid,mode:'rect',iterations:3,strokes:[]});
  const a=await job({...basic,jobId:++jid,mode:'mask',iterations:3,strokes:st,baseLabels:base1.labels});
  const b=await job({...basic,jobId:++jid,mode:'mask',iterations:3,strokes:st,baseLabels:base3.labels});
  w.terminate();
  if(a.type!=='result'||b.type!=='result')return {error:[a.message,b.message]};
  const x=new Uint8Array(a.binary),y=new Uint8Array(b.binary),l1=new Uint8Array(base1.labels),l3=new Uint8Array(base3.labels);
  return {sample:c.sample_id,unrecordedBaseIterations:[1,3],appliedSettings:{roi:c.roi,iterations:3,postprocess:false,mode:'mask',strokes:st},differentBaseLabels:l1.reduce((n,v,i)=>n+(v!==l3[i]),0),differentResultPixels:x.reduce((n,v,i)=>n+(v!==y[i]),0),foregroundCounts:[x.reduce((n,v)=>n+!!v,0),y.reduce((n,v)=>n+!!v,0)]};
 },await (async()=>{await page.evaluate(data=>window.__photoData=data,'data:image/jpeg;base64,'+fs.readFileSync(path.join(ROOT,'evaluation',c.image)).toString('base64'));return {worker,c,st}})());
 results.push(result);
}
fs.writeFileSync(path.join(OUT,'base-history-check.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify(results.map(({appliedSettings,...r})=>r),null,2));
}finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
