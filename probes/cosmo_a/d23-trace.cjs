// Record control identities only. This preload is used solely by the disposable browser suites.
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const inventory = fs.readFileSync(process.env.COSMO_INVENTORY, 'utf8').split('\n');
const rows = [];
let screen, i;
for(const line of inventory){
  const section = line.match(/^### .*· `([a-z-]+)\.html` \(/);
  if(section){screen=section[1]; i=0;}
  const match=line.match(/^\| L\d+ \| (.*?) \| `([^`]+)` \|/);
  if(match) rows.push({screen,i:++i,label:match[1],selector:match[2]});
}
if(rows.length!==191) throw Error('D01 denominator changed');
const fields=['format','origin','status','tag','bundle','axis','label','unclassified','personal','scope','history','derived','date_kind',null,'start','end'];
const links=(pairs)=>Object.fromEntries(pairs.map(([i,sel])=>[i,sel]));
const aliases={
  index:{6:'details:has(> #note) > summary',21:'#unlock [type=submit]'},
  home:links([[1,'.tools [href="/static/search.html"]'],[2,'.tools [href="/"]'],[6,'[aria-labelledby="h-today"] .actions a'],[7,'[aria-labelledby="h-todo"] .actions a'],[8,'[aria-labelledby="h-rep"] .actions a'],[9,'[aria-labelledby="h-space"] .actions a']]),
  search:{2:'#find [type=submit]',4:'.filter-more > summary',...Object.fromEntries(fields.flatMap((name,j)=>name?[[j+5,'#find [name="'+name+'"]']]:[])),21:'#find [type=reset]'},
  evidence:{1:'a.intake-return',5:'details:has(> #edit) > summary',31:'details:has(> #permission) > summary'},
  space:{20:'details:has(> #legend) > summary'},
  brief:{1:'#domain, #domain-tabs button',5:'#local-tools > summary',6:'#local-tools [href="/static/search.html#analysis"]',7:'#domain,#domain-tabs button',9:'#chat [type=submit]'},
  retention:{2:'a[download]',4:'main a[href="/static/demo.html"]'},
  settings:links([[1,'main [href="/"]'],[2,'main [href="/#subscription"]'],[4,'main [href="/static/search.html#analysis"]'],[5,'main [href="/static/retention.html"]'],[6,'main [href="/static/space.html"]'],[7,'main [href="/static/demo.html"]']])
};
for(const r of rows) r.current=aliases[r.screen]?.[r.i]||r.selector;
const launch=chromium.launch.bind(chromium);
chromium.launch=async(...args)=>{
  const browser=await launch(...args);
  const create=browser.newContext.bind(browser);
  browser.newContext=async(...opts)=>{
    const context=await create(...opts);
    await context.exposeBinding('__cosmoTrialControl',(_,r)=>{
      fs.appendFileSync(process.env.COSMO_CONTROL_TRACE,JSON.stringify({suite:process.env.COSMO_SUITE||path.basename(process.argv[1]),...r})+'\n');
    });
    await context.addInitScript(rows=>{
      if(location.hostname!=='127.0.0.1'||!location.port||location.port==='8765')return;
      const screen=location.pathname==='/auth/callback'?'subscription-callback':location.pathname.split('/').pop().replace('.html','')||'index';
      const mapping=rows.filter(r=>r.screen===screen);
      const seen=new Set();
      function record(event){
        const node=event.target;
        if(!(node instanceof Element))return;
        const type=event.type;
        const target=node.closest('a,button,summary,input,select,textarea,canvas')||node;
        for(const row of mapping){
          if(!(target.matches(row.current) || row.current==='#collection' && ['paste','drop'].includes(type) && target.closest('#collection')))continue;
          if(row.current==='#collection' && !['paste','drop'].includes(type))continue;
          if(['INPUT','SELECT','TEXTAREA'].includes(target.tagName) && !['input','change'].includes(type))continue;
          if(type==='click' && !event.isTrusted)continue;
          if(['pointerup','keydown'].includes(type) && !target.matches('canvas,input[type=range]'))continue;
          const key=row.i+'/'+type;if(seen.has(key))continue;seen.add(key);
          window.__cosmoTrialControl({screen,i:row.i,type});
        }
      }
      for(const event of ['input','change','click','drop','paste','pointerup','keydown'])addEventListener(event,record,true);
    },rows);
    return context;
  };
  return browser;
};
