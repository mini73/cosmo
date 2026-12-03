const {chromium} = require('playwright');
const fs = require('node:fs');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

async function check(browser) {
  const context = await browser.newContext({offline:true});
  const page = await context.newPage();
  const html = fs.readFileSync('app/static/index.html','utf8');
  await page.setContent(html.replace(/<script[^>]*>[\s\S]*?<\/script>/,''));
  await page.addStyleTag({path:'app/static/base.css'});
  const values = [];
  for (const theme of ['default','alternate']) {
    await page.locator('html').evaluate((el,v)=>el.dataset.style=v,theme);
    const input = page.getByLabel('비밀번호', {exact:true});
    await input.focus();
    await page.keyboard.press('Tab');
    assert.ok(await page.getByRole('button',{name:'잠금 해제'}).evaluate(el=>el===document.activeElement));
    const style = await Promise.all(['button','input','[role="status"]'].map(
      sel => page.locator(sel).first().evaluate(el=>getComputedStyle(el).paddingTop)));
    assert.equal(new Set(style).size,1);
    values.push(style[0]);
  }
  assert.notEqual(values[0],values[1]);
  console.log('2 styles: 3 controls, label and keyboard focus passed');
  const actions = fs.readFileSync('app/static/actions.mjs','utf8');
  const view = fs.readFileSync('app/static/views.mjs','utf8')
    .replace('"./actions.mjs"', JSON.stringify('data:text/javascript;base64,'+Buffer.from(actions).toString('base64')));
  const moduleUrl = 'data:text/javascript;base64,'+Buffer.from(view).toString('base64');
  await page.evaluate(async url=>{
    const {renderActions} = await import(url);
    const root = document.createElement('section');
    document.body.append(root);
    window.observedActions = [];
    const state = {documentId:'U001',documentTitle:'합성 자료',suggestionId:'R001',revision:2,reviewed:true};
    for(let i=0;i<2;i++) renderActions(root,state,event=>window.observedActions.push(event));
  },moduleUrl);
  assert.deepEqual(await page.evaluate(()=>window.observedActions),[]);
  await page.getByRole('button',{name:'합성 자료'}).click();
  await page.getByRole('button',{name:'검토한 제안 승인'}).click();
  assert.deepEqual(await page.evaluate(()=>window.observedActions),[
    {type:'preview',documentId:'U001'},{type:'approve',suggestionId:'R001',revision:2}]);
  await page.getByLabel('추가할 파일').setInputFiles({name:'synthetic.txt',mimeType:'text/plain',buffer:Buffer.from('GY-001')});
  assert.equal(await page.evaluate(()=>window.observedActions.at(-1).file.name),'synthetic.txt');
  console.log('render twice: 0 writes; file, preview and approved ID/revision passed');
  const bundle=fs.readFileSync(process.argv[2],'utf8');
  const manifest=JSON.parse(bundle.match(/<script type="__bundler\/manifest">([\s\S]*?)<\/script>/)[1]);
  const three=Object.values(manifest).map(v=>zlib.gunzipSync(Buffer.from(v.data,'base64')).toString())
    .find(s=>s.includes('WebGLRenderer') && s.includes('three.min.js'));
  await page.addScriptTag({content:three});
  const result=await page.evaluate(()=>{
    const renderer=new THREE.WebGLRenderer({preserveDrawingBuffer:true});
    renderer.setSize(64,64);
    const scene=new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:0xff0000})));
    const cam=new THREE.PerspectiveCamera(50,1,.1,100);
    cam.position.z=3;
    renderer.render(scene,cam);
    const gl=renderer.getContext(), rgba=new Uint8Array(4);
    gl.readPixels(32,32,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    return {version:THREE.REVISION,adapter:ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unknown',pixel:[...rgba]};
  });
  console.log(JSON.stringify(result));
  assert.deepEqual(result.pixel,[255,0,0,255]);
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:false,args:['--disable-background-networking']});
  try {await check(browser);} finally {await browser.close();}
})().catch(e=>{console.error(String(e));process.exitCode=1;});
