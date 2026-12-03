const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const [base,out]=process.argv.slice(2);
assert(new URL(base).hostname==="127.0.0.1" && new URL(base).port!=="8765");
(async()=>{
  const browser=await chromium.launch({channel:"chrome",headless:false,args:["--disable-background-networking"]});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:800}});
    await p.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    await p.goto(base+"/static/demo.html");
    const result=await p.evaluate(async()=>{
      const {createScene}=await import("/static/space-scene.mjs");
      const {Navigation}=await import("/static/space-state.mjs");
      const canvas=document.createElement("canvas");
      canvas.width=900;canvas.height=550;document.body.replaceChildren(canvas);
      const nav=new Navigation(),scene=createScene(canvas,()=>{},()=>{throw Error("context lost")});
      const docs=Array.from({length:500},(_,i)=>({id:"d"+i,format:"txt",paths:[["성능"]],position:[Math.cos(i)*12,Math.sin(i)*13,i%23-11]}));
      const edges=Array.from({length:1000},(_,i)=>({source:docs[i%500].id,target:docs[(i+1+Math.floor(i/500))%500].id,kind:"membership"}));
      scene.build([],docs,edges,"d0",[],false);
      const load=[Number(canvas.dataset.nodes),Number(canvas.dataset.edges)];
      const center=scene.position("d0");
      Object.assign(nav.state.camera,{x:center[0],y:center[1],z:center[2],radius:85});
      const gl=canvas.getContext("webgl2")||canvas.getContext("webgl"),ext=gl.getExtension("WEBGL_debug_renderer_info");
      const renderer=gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER);
      async function measure(mode){
        let previous;const ms=[];
        await new Promise(resolve=>{
          function draw(t){
            if(previous!==undefined)ms.push(t-previous);previous=t;
            if(mode==="move")nav.state.camera.x=center[0]+5*Math.sin(t*.001);
            else nav.state.camera.yaw=t*.0003;
            scene.render(nav.state.camera);
            if(ms.length<180)requestAnimationFrame(draw);else resolve();
          }requestAnimationFrame(draw);
        });
        return ms.slice(30);
      }
      const move=await measure("move"),rotate=await measure("rotate");
      const before=JSON.stringify(nav.state.camera);
      const serial=nav.begin(["성능"]);nav.state.camera.x+=5;nav.cancel();
      const cancelled=!nav.finish(serial)&&before===JSON.stringify(nav.state.camera);
      scene.build([{key:"group:성능",name:"성능",count:500}],[],[],null,[],false);
      scene.render(nav.state.camera);
      const collapsed=[Number(canvas.dataset.nodes),Number(canvas.dataset.edges)];
      scene.dispose();
      return {renderer,browser:navigator.userAgent,load,collapsed,cancelled,move,rotate};
    });
    fs.writeFileSync(path.join(out,"gpu.json"),JSON.stringify(result,null,1)+"\n");
    assert.deepEqual(result.load,[500,1000]);assert.deepEqual(result.collapsed,[1,0]);assert(result.cancelled);
    const fps=a=>1000/[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
    console.log("GPU",result.renderer,"move / rotate median fps",fps(result.move),fps(result.rotate));
    assert(/Apple M4/i.test(result.renderer) && !/swiftshader/i.test(result.renderer));
    assert(fps(result.move)>=30 && fps(result.rotate)>=30);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
