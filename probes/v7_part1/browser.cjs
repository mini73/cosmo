const {
  chromium
} = require('playwright');
const {
  execFileSync
} = require('node:child_process');
const assert = require('node:assert/strict');
const {
  TRIAL_PROJECT,
  TRIAL_PORT,
  TRIAL_OWNER_PASSWORD: pass
} = process.env;
assert.match(TRIAL_PROJECT, /^cosmo-v7-trial-[0-9a-f]{16}$/);
assert.ok(Number(TRIAL_PORT) > 1024 && pass);
const origin = 'http://127.0.0.1:' + TRIAL_PORT;
const docker = (...args) => execFileSync('docker', ['compose', '-p', TRIAL_PROJECT, '-f', __dirname + '/compose.yaml', 'exec', '-T', 'product', ...args], {
  encoding: 'utf8'
}).trim();
const waitText = (page, selector, txt) => page.locator(selector).filter({
  hasText: txt
}).first().waitFor();
(async () => {
  const b = await chromium.launch({
    channel: 'chrome'
  });
  try {
    const c = await b.newContext();
    await c.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    const p = await c.newPage();
    p.setDefaultTimeout(9000);
    await p.goto(origin);
    const code = docker('python', '-m', 'app.bootstrap', 'setup-code');
    await p.locator('#registration summary').click();
    await p.locator('[name=code]').fill(code);
    await p.locator('#setup [name=password]').fill(pass);
    await p.locator('#confirm-password').fill(pass);
    await p.locator('#setup button').click();
    await waitText(p, '#auth-status', '등록했습니다');
    await p.locator('#owner-password').fill('wrong-synthetic');
    await p.locator('#unlock button[type=submit]').click();
    await waitText(p, '#unlock #auth-status', '인증 실패');
    await p.locator('#owner-password').fill(pass);
    await p.locator('#unlock button[type=submit]').click();
    await p.waitForURL(origin + '/static/home.html');
    await p.locator('.home .tools a[href="/"]').click();
    await p.locator('#collection').waitFor();
    const upload = async (name, body) => {
      await p.locator('#files').setInputFiles({
        name: name + '.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(body)
      });
      await waitText(p, '#collected a', name);
    };
    const calls = [];
    c.on('request', r => {
      if (r.method() === 'POST') calls.push(new URL(r.url()).pathname);
    });
    const check = name => console.log('PASS', name);
    const api = (path, body) => p.evaluate(async ([path, body]) => {
      const opt = body === undefined ? {} : {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': (await (await fetch('/api/v1/status')).json()).csrf
        },
        body: JSON.stringify(body)
      };
      const r = await fetch(path, opt);
      return [r.status, await r.json().catch(() => null)];
    }, [path, body]);
    const overview = async () => (await api('/api/v1/planner'))[1];
    const go = async path => {
      await p.goto(origin + path);
    };
    await waitText(p, '#stored-count', '0건');
    const files = [['윤년', '윤년 과제\n제출 마감 2월 29일'], ['기한', '기한 과제\n제출 마감 2026-12-04'], ['미정', '미정 과제\n마감 미기재'], ['회의', '회의 후속: 합성 업무\n기한 2026-12-05']];
    await p.locator('#planner-permit').check();
    let resumeFirst, firstReached;
    const reached = new Promise(resolve => firstReached = resolve),
      gate = new Promise(resolve => resumeFirst = resolve);
    await p.route('**/review-context', async route => {
      const response = await route.fetch();
      firstReached();
      await gate;
      await route.fulfill({
        response
      });
    }, {
      times: 1
    });
    await upload(...files[0]);
    await reached;
    await waitText(p, '#collected li', '미조회');
    for (const file of files.slice(1)) await upload(...file);
    const rows = p.locator('#collected li');
    const row = n => rows.filter({
      has: p.locator('a[href*="originals"]').filter({
        hasText: n + '.txt'
      })
    });
    const link = n => row(n).locator('a[href*=brief]');
    await link('기한').waitFor({
      timeout: 30000
    });
    await p.locator('#reload-history').click();
    await link('윤년').waitFor({
      timeout: 30000
    });
    resumeFirst();
    const original = await link('윤년').getAttribute('href');
    await p.waitForTimeout(150);
    assert.equal(await link('윤년').getAttribute('href'), original);
    const version = n => row(n).locator('a[href*=originals]').getAttribute('href').then(s => s.split('/').pop());
    const first = await version('윤년');
    await p.locator('#previous').selectOption(first);
    await upload('개정', '개정 과제\n제출 마감 2026-12-07');
    const second = await version('개정');
    assert.notEqual(first, second);
    await link('개정').waitFor({
      timeout: 30000
    });
    const detail = await c.newPage();
    await detail.goto(origin + (await link('개정').getAttribute('href')));
    await waitText(detail, '#proposals .entry', '개정 과제');
    assert.equal(await detail.locator('#proposals .entry').count(), 1);
    assert.equal(new URL(detail.url()).searchParams.get('source'), second);
    assert.equal(new URL(detail.url()).searchParams.get('generation'), '1');
    await detail.close();
    await p.locator('#previous').selectOption('');
    await upload('일반', '알림 없는 합성 텍스트');
    await waitText(p, '#collected li', 'Lens 대기 0건');
    assert.equal((await api('/api/v1/planner/sources/' + second, {
      allowed: false
    }))[0], 200);
    await p.locator('#reload-history').click();
    await waitText(p, '#collected li', 'Lens 자료 허용 꺼짐');
    assert.equal(await link('개정').count(), 0);
    assert.equal((await api('/api/v1/extractions/' + first + '/reprocess', {}))[0], 200);
    await p.waitForFunction(async version => {
      const data = await (await fetch('/api/v1/collection')).json();
      return data.files.some(f => f.version === version && f.generation === 2 && f.extraction === 'ready' && !f.proposal_processing);
    }, first, {
      timeout: 40000
    });
    assert.equal((await api('/api/v1/planner/sources/' + first + '/2/review-context'))[1].pending.length, 0);
    await p.locator('#reload-history').click();
    await link('윤년').waitFor();
    assert.equal(await link('윤년').getAttribute('href'), original);
    check('업로드: 2개 파일·새 버전·0건·조회 전·늦은 응답·허용 철회·재추출 회차');
    const panel = p.locator('#url-panel');
    assert.ok(await panel.evaluate(el=>el.open));
    await panel.locator('summary').press('Space');
    await panel.locator('summary').focus();
    await p.keyboard.press('Enter');
    await p.locator('#public-url').fill('https://cosmo.example/synthetic');
    await panel.locator('summary').press('Space');
    await panel.locator('summary').press('Enter');
    assert.equal(await p.locator('#public-url').inputValue(), 'https://cosmo.example/synthetic');
    assert.equal(calls.filter(x => x === '/api/v1/links').length, 0);
    const [req] = await Promise.all([p.waitForRequest(r => r.url().endsWith('/api/v1/links') && r.method() === 'POST'), p.locator('#url-form button').click()]);
    assert.deepEqual(req.postDataJSON(), {
      url: 'https://cosmo.example/synthetic',
      caption_rights: false
    });
    await waitText(p, '#collected li', '저장 당시 사본');
    assert.equal(new URL(p.url()).pathname, '/');
    await upload('연속', '계속 추가하는 합성 본문');
    check('공개 URL 키보드·사본·연속 추가');
    await go('/static/brief.html');
    await p.locator('#proposals .entry').first().waitFor();
    assert.equal(await p.locator('#domain').inputValue(), '전체');
    const ask = async txt => {
      await p.locator('#question').fill(txt);
      await p.locator('#chat button').click();
    };
    const selectDomain = async domain => {
      if(await p.locator('#domain').isVisible())return p.locator('#domain').selectOption(domain);
      return p.locator('#domain-tabs').getByRole('button',{name:domain,exact:true}).click();
    };
    const draft='전체에서 작성한 업무 질문';
    await p.locator('#question').fill(draft);await p.locator('#question').press('Enter');
    assert.equal(await p.locator('#question').inputValue(),draft);
    assert.equal(calls.filter(x => x.endsWith('/chat')).length,0);
    await selectDomain('업무');
    await p.locator('#chat button').click();await waitText(p,'#messages',draft);
    assert.ok((await overview()).chat.some(c => c.domain==='업무' && c.question===draft));
    for (const d of ['업무', '과제']) {
      await selectDomain(d);
      await ask('합성 질문 ' + d);
      await waitText(p, '#messages', '합성 질문 ' + d);
    }
    assert.equal(calls.filter(x => x.endsWith('/chat')).length, 3);
    await selectDomain('전체');
    await waitText(p, '#messages', '합성 질문 업무');
    await waitText(p, '#messages', '합성 질문 과제');
    check('전체 읽기·전송 0회, 대화 분야 선택 및 분야별 질문');
    const proposal = n => p.locator('#proposals .entry').filter({
      hasText: n
    });
    const act = async (n, verb) => {
      const target = proposal(n);
      await target.getByRole('button', {
        name: verb,
        exact: true
      }).click();
    };
    await act('합성 업무', '보류');
    await p.locator('#review-history summary').click();
    const held=p.locator('#past-proposals .entry').filter({hasText:'합성 업무'});
    await waitText(p, '#past-proposals', '보류');
    assert.equal(await held.locator('.lens-observation').count(), 1);
    assert.equal((await held.ariaSnapshot()).split('Lens 관측').length, 2);
    await held.getByRole('button',{name:'재검토'}).click();
    await proposal('합성 업무').getByRole('button', {
      name: '검토',
      exact: true
    }).waitFor();
    await act('합성 업무', '거절');
    await proposal('합성 업무').waitFor({
      state: 'detached'
    });
    assert.ok((await overview()).proposals.some(q => q.state === 'rejected'));
    assert.match(await held.innerText(),/거절/);
    check('보류·재검토·거절과 접근성 표식');
    const data = await overview(),
      yr = data.proposals.find(q => q.version === first);
    const path = '/api/v1/planner/proposals/' + yr.id + '/approve';
    const body = (fields, revision = yr.revision) => ({
      key: require('node:crypto').randomUUID(),
      fields,
      revision
    });
    const counts = () => docker('python', '-c', "from app.db import connect\nwith connect() as c: print(c.execute('SELECT (SELECT count(*) FROM planner_item),(SELECT count(*) FROM planner_approval),(SELECT count(*) FROM planner_action)').fetchone())");
    const before = counts();
    for (const [date, rev, code] of [['', yr.revision, 400], ['2027-02-29', yr.revision, 400], ['2028-02-29', yr.revision + 1, 409]]) assert.equal((await api(path, body({
      ...yr.draft,
      date
    }, rev)))[0], code);
    assert.equal(counts(), before);
    assert.equal((await overview()).proposals.find(q => q.id === yr.id).state, 'discovered');
    await act('윤년 과제', '검토');
    const approve = p.getByRole('button', {
        name: '승인하여 등록'
      }),
      day = p.getByLabel('확정 날짜'),
      year = p.locator('dialog input[type=number]');
    const posts = calls.filter(x => x.endsWith('/approve')).length;
    assert.ok(await approve.isDisabled());
    await year.press('Enter');
    await year.fill('20');
    assert.ok(await approve.isDisabled());
    if(!await day.isVisible())await p.locator('#editor').getByText('제안 내용 편집',{exact:true}).click();
    await day.fill('2028-02-29');
    assert.equal(await year.inputValue(), '');
    assert.ok(await approve.isEnabled());
    await year.fill('2027');
    assert.ok(await approve.isDisabled());
    await year.fill('2028');
    assert.equal(await day.inputValue(), '2028-02-29');
    assert.ok(await approve.isEnabled());
    await p.getByRole('button', {
      name: '날짜 비우기'
    }).click();
    assert.ok(await approve.isDisabled());
    assert.equal(calls.filter(x => x.endsWith('/approve')).length, posts);
    await day.fill('2028-02-29');
    const cite = p.locator('dialog a[href*=evidence]').first();
    const [evidence] = await Promise.all([c.waitForEvent('page'), cite.click()]);
    await evidence.waitForLoadState();
    assert.ok(evidence.url().includes('#block-'));
    await evidence.close();
    assert.equal(await day.inputValue(), '2028-02-29');
    const twin = await c.newPage();
    await twin.goto(p.url());
    await twin.locator('#proposals .entry').filter({
      hasText: '윤년 과제'
    }).getByRole('button', {
      name: '검토',
      exact: true
    }).click();
    const twinDate=twin.getByLabel('확정 날짜');
    if(!await twinDate.isVisible())await twin.locator('#editor').getByText('제안 내용 편집',{exact:true}).click();
    await twinDate.fill('2028-02-29');
    await approve.click();
    await p.locator('dialog').waitFor({
      state: 'hidden'
    });
    await twin.getByRole('button', {
      name: '승인하여 등록'
    }).click();
    await twin.locator('dialog').waitFor({
      state: 'hidden'
    });
    await twin.close();
    let updated = await overview();
    assert.equal(updated.items.filter(i => i.proposal === yr.id).length, 1);
    assert.equal(updated.items.find(i => i.proposal === yr.id).fields.date, '2028-02-29');
    assert.deepEqual(updated.proposals.find(q => q.id === yr.id).facts, yr.facts);
    const undated = updated.proposals.find(q => q.draft.title === '미정 과제');
    assert.equal((await api('/api/v1/planner/proposals/' + undated.id + '/approve', body(undated.draft, undated.revision)))[0], 201);
    check('서버 거부 400·409/무변경, 윤년·무일자·근거 복귀·두 탭 승인 한 건');
    const template = {
      ...yr.draft,
      title: '합성 확정 마감',
      kind: 'deadline',
      date: '2026-12-04'
    };
    assert.equal((await api('/api/v1/planner/items', body(template)))[0], 201);
    await go('/');
    await p.locator('#collection').waitFor();
    await p.locator('#planner-permit').check();
    await upload('달력미정', '달력 미정 과제');
    await p.locator('#collected a[href*=brief]').waitFor({
      timeout: 30000
    });
    await go('/static/calendar.html');
    const cell = p.locator('#grid [aria-label^="2026-12-04"]');
    await cell.waitFor();
    assert.ok(!(await p.locator('#candidates').isChecked()));
    const writes = calls.length;
    const dbBefore = counts();
    for (const width of [390, 1440]) {
      await p.setViewportSize({
        width,
        height: 900
      });
      await p.locator('#candidates').check();
      assert.equal(await cell.getAttribute('aria-label'), '2026-12-04 확정 1 제안 1');
      assert.equal(await cell.locator('.cand').count(), 1);
      assert.ok(await cell.locator('.cand').isVisible());
      assert.match(await cell.locator('.cand').textContent(), /제안\s*1/);
      assert.equal(await cell.locator('.cand-l').evaluate(e => Math.round(e.getBoundingClientRect().width) === 1), width === 390);
      await p.locator('#kind').selectOption('task');
      assert.equal(await cell.locator('.cand').count(), 0);
      await waitText(p, '#proposals', '달력 미정 과제');
      await p.locator('#show-undated').uncheck();
      assert.equal(await p.locator('#proposals .entry').count(), 0);
      await p.locator('#show-undated').check();
      await p.locator('#kind').selectOption('deadline');
      await waitText(p, '#proposals', '기한 과제');
      await p.locator('#grid [aria-label^="2026-12-05"]').click();
      assert.equal(await p.locator('#proposals .entry').count(), 0);
      await cell.click();
      await p.locator('#kind').selectOption('');
    }
    assert.equal(calls.length, writes);
    assert.equal(counts(), dbBefore);
    await act('기한 과제', '검토');
    assert.equal(await day.inputValue(), '2026-12-04');
    await approve.click();
    await p.locator('dialog').waitFor({
      state: 'hidden'
    });
    assert.equal(await cell.getAttribute('aria-label'), '2026-12-04 확정 2');
    assert.equal(await cell.locator('.cand').count(), 0);
    check('달력 390/1440px, 필터·읽기 전용·확정 1→2, 제안 1→0');
    const state = (await api('/api/v1/assistant/state'))[1];
    assert.ok(state);
    assert.equal(calls.filter(x => x.includes('/analyze') || x.includes('/assistant/ask')).length, 0);
    console.log('AI 상태', state.message);
    docker('python', '-c', "from app.db import connect\nwith connect() as c: c.execute(\"UPDATE owner SET last_seen=now()-interval '16 minutes' WHERE id=1\")");
    await p.waitForURL(origin + '/', {
      timeout: 20000
    });
    await p.locator('#unlock').waitFor();
    await p.goBack();
    await p.waitForURL(origin + '/', {
      timeout: 10000
    });
    await p.locator('#unlock').waitFor();
    assert.ok(!(await p.locator('#collection').isVisible()));
    assert.ok(!(await p.locator('body').innerText()).includes('윤년 과제'));
    await p.locator('#owner-password').fill(pass);
    await p.locator('#unlock button[type=submit]').click();
    await p.waitForURL(origin + '/static/home.html');
    await p.locator('.home .tools a[href="/"]').click();
    await p.locator('#collection').waitFor();
    await p.locator('#history-list a').first().waitFor();
    for (const width of [390, 1440]) {
      await p.setViewportSize({width, height:900});
      const stages = p.getByRole('list', {name:'처리 단계'}).first();
      assert.equal(await stages.locator('li').count(), 3);
      assert.ok(await stages.evaluate(e => getComputedStyle(e).listStyleType === 'none' &&
        getComputedStyle(e).display === 'flex' && e.getBoundingClientRect().right <= innerWidth));
    }
    check('자료별 처리 단계 목록 390px·1440px');
    check('유휴 15분 만료·뒤로 가기·자료 보유 시 재로그인');
    await go('/static/search.html#analysis');
    const image = p.getByRole('checkbox', {name: '이번 요청에 선택한 이미지 원본 전체 포함'});
    assert.equal(await image.isChecked(), false);
    await image.check();
    await p.locator('#ask').click();
    await waitText(p, '#ai-status', '이미지 원본 전송은 자료 한 개');
    assert.equal(await image.isChecked(), false);
    assert.equal(calls.filter(x => x.endsWith('/assistant/ask')).length, 0);
    await p.locator('#ask').click();
    await waitText(p, '#ai-status', '전송할 자료를 선택');
    assert.equal(calls.filter(x => x.endsWith('/assistant/ask')).length, 0);
    await p.locator('#q').fill('달력 미정 과제');
    await p.locator('#find button[type=submit]').click();
    await p.locator('#exact button').filter({hasText: '달력미정'}).click();
    await p.locator('#add-source').click();
    await p.locator('#ask').click();
    await waitText(p, '#ai-status', '추가 비용 차단이 미검증');
    assert.equal((await api('/api/v1/assistant/state'))[1].dispatches, 0);
    check('이미지 요청 명시 선택, 비용 미확인 안내와 AI 송신 0회');
  } finally {
    await b.close();
  }
})().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
