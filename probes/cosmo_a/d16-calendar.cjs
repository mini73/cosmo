const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {openTrial}=require('./browser.cjs');
(async()=>{
  const {browser,page,origin,external}=await openTrial(process.argv[2]);
  const tag='D16-'+Date.now(),e=page.locator('#editor');
  let day;
  const snapshots=[];
  async function data(){return (await page.request.get(origin+'/api/v1/planner')).json()}
  async function create(name,time){
    await page.locator('#manual').click();await e.getByLabel('제목').fill(tag+name);await e.getByLabel('유형').selectOption('event');
    await e.getByLabel('확정 날짜').fill(day);await e.getByLabel('시작').fill(time);await e.getByLabel('종료').fill('15:55');
    await e.getByRole('button',{name:'저장',exact:true}).click();
  }
  try{
    const existing=(await data()).items;
    day=Array.from({length:25},(_,i)=>'2026-12-'+String(i+4).padStart(2,'0')).find(d=>!existing.some(i=>i.fields.date===d && i.fields.start<'15:55' && i.fields.end>'15:05'));
    assert.ok(day);
    await page.goto(origin+'/static/calendar.html?day='+day);await page.locator('#grid button').first().waitFor();
    assert.equal(await page.locator('.week span').first().innerText(),'월');
    const first=await page.locator('#grid button[aria-label^="2026-12-01 "]').boundingBox();
    const tuesday=await page.locator('.week span').nth(1).boundingBox();assert.ok(Math.abs(first.x-tuesday.x)<2);
    await create('일정A','15:05');await e.waitFor({state:'hidden'});
    await create('일정B','15:15');await e.getByRole('alert').filter({hasText:tag+'일정A'}).waitFor();
    assert.equal((await data()).items.filter(i=>i.fields.title===tag+'일정B').length,0);
    await e.getByRole('button',{name:'겹쳐도 추가',exact:true}).click();await e.waitFor({state:'hidden'});
    const row=name=>page.locator('#items [data-item]').filter({hasText:tag+name});
    await row('일정B').getByRole('button',{name:'편집'}).click();await e.getByLabel('제목').fill(tag+'수정B');await e.getByLabel('시작').fill('16:05');await e.getByLabel('종료').fill('16:10');
    await e.getByLabel('항목 완료').check();await e.getByRole('button',{name:'저장',exact:true}).click();await row('수정B').getByText(/완료/).waitFor();
    let items=(await data()).items.filter(i=>i.fields.title.startsWith(tag));assert.equal(items.length,2);assert.equal(items.find(i=>i.fields.title.endsWith('수정B')).fields.done,true);
    snapshots.push(items.map(i=>({id:i.id,title:i.fields.title,done:i.fields.done,date:i.fields.date})));
    await row('수정B').getByRole('button',{name:'편집'}).click();await e.getByRole('button',{name:'직접 항목 삭제'}).click();await page.getByRole("button",{name:"일정 삭제",exact:true}).click();
    await row('수정B').waitFor({state:'hidden'});items=(await data()).items.filter(i=>i.fields.title.startsWith(tag));assert.equal(items.length,1);
    await row('일정A').getByRole('button',{name:'편집'}).click();await e.getByRole('button',{name:'직접 항목 삭제'}).click();await page.getByRole("button",{name:"일정 삭제",exact:true}).click();await row('일정A').waitFor({state:'hidden'});
    const gone=(await data()).items.filter(i=>i.fields.title.startsWith(tag));assert.equal(gone.length,0);
    const today=(await data()).today, title=tag+'오늘';
    await page.goto(origin+'/static/calendar.html?day='+today);await page.locator('#manual').click();
    await e.getByLabel('제목').fill(title);await e.getByLabel('유형').selectOption('task');await e.getByLabel('확정 날짜').fill(today);
    await e.getByRole('button',{name:'저장',exact:true}).click();await e.waitFor({state:'hidden'});
    const id=(await data()).items.find(i=>i.fields.title===title).id;
    await page.goto(origin+'/static/home.html');await page.locator('#today [data-item="'+id+'"]').waitFor();
    await page.goto(origin+'/static/calendar.html?day='+today);const item=page.locator('#items [data-item="'+id+'"]');
    await item.getByRole('button',{name:'편집'}).click();await e.getByLabel('항목 완료').check();
    await e.getByRole('button',{name:'저장',exact:true}).click();await item.getByText(/완료/).waitFor();
    await page.goto(origin+'/static/home.html');await page.locator('#overview').waitFor();
    assert.equal(await page.locator('#today [data-item="'+id+'"]').count(),0);
    await page.goto(origin+'/static/brief.html');await page.locator('#confirmed-count').waitFor();
    await page.waitForFunction(id=>document.querySelector('#items [data-item="'+id+'"]')?.textContent.includes('완료'),id);
    await page.goto(origin+'/static/calendar.html?day='+today);await item.getByRole('button',{name:'편집'}).click();
    await e.getByRole('button',{name:'직접 항목 삭제'}).click();await page.getByRole("button",{name:"일정 삭제",exact:true}).click();await item.waitFor({state:'hidden'});
    assert.deepEqual(external,[]);fs.writeFileSync(path.join(__dirname,'evidence/days/d16/manual.json'),JSON.stringify({firstDayColumn:'Tuesday',completedTodayAcrossHomeLensCalendar:id,overlapRequired:true,snapshots,remaining:gone.length,external},null,2)+'\n');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
