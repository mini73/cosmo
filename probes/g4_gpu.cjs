const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:false,args:["--disable-background-networking"]});
 try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});await page.goto("http://127.0.0.1:8765/static/demo.html");
 const result=await page.evaluate(async()=>{
  const {createScene}=await import("/static/space-scene.mjs"),canvas=document.createElement("canvas");canvas.style.width="900px";canvas.style.height="550px";document.body.replaceChildren(canvas);
  const scene=createScene(canvas,()=>{},()=>{}),docs=Array.from({length:500},(_,i)=>({id:"d"+i,title:"합성 "+i,paths:[["성능"]],position:[Math.cos(i)*12,Math.sin(i)*13,i%23-11]}));
  const edges=Array.from({length:1000},(_,i)=>({source:docs[i%500].id,target:docs[(i+1+Math.floor(i/500))%500].id,kind:"membership"}));
  scene.build([],docs,edges,"d0",[],false);
  const times=[];let last=performance.now();
  await new Promise(resolve=>{function draw(t){times.push(t-last);last=t;scene.render({x:0,y:0,z:0,yaw:t*.0003,pitch:.2,radius:50});
   if(times.length<181)requestAnimationFrame(draw);else resolve();}requestAnimationFrame(draw);});
  const gl=canvas.getContext("webgl2")||canvas.getContext("webgl"),ext=gl.getExtension("WEBGL_debug_renderer_info");
  return {nodes:+canvas.dataset.nodes,edges:+canvas.dataset.edges,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):"unknown",ms:times.slice(30),browser:navigator.userAgent};
 });assert.equal(result.nodes,500);assert.equal(result.edges,1000);fs.writeFileSync("runtime/g4-gpu.json",JSON.stringify(result));
 console.log(result.renderer,"median fps",1000/[...result.ms].sort((a,b)=>a-b)[75]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
