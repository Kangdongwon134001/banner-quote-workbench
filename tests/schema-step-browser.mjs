import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from '../server.mjs';
const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=process.env.SCHEMA_STEP_URL||`http://127.0.0.1:${server.address().port}/schema-step/index.html`;
const browser=await chromium.launch({channel:'chrome',headless:true});
await mkdir('artifacts/schema-step',{recursive:true});
try {
  for(const viewport of [{width:1440,height:950},{width:390,height:844}]) {
    const page=await browser.newPage({viewport,acceptDownloads:true}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    const response=await page.goto(url);assert.equal(response.status(),200);
    await page.getByText('1개 단계에서 불일치 또는 오류 발견').waitFor();
    assert.equal(await page.locator('.stage.fail').count(),1);
    assert.equal(await page.locator('.check.fail').count(),2);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.screenshot({path:`artifacts/schema-step/${viewport.width}.png`,fullPage:true});
    await page.locator('#baselineBtn').click();
    await page.getByText('해결 0건 · 새 실패 0건 · 기타 변경 0건').waitFor();
    await page.locator('#preset').selectOption('safe');await page.getByText('모든 필수 검사 통과').waitFor();
    await page.getByText('해결 2건 · 새 실패 0건 · 기타 변경 0건').waitFor();
    await page.locator('#clearBaseline').click();assert.equal(await page.locator('#comparison').isVisible(),false);
    assert.equal(await page.locator('.stage.pass').count(),4);
    await page.locator('#preset').selectOption('rename');await page.getByText('2개 단계에서 불일치 또는 오류 발견').waitFor();
    await page.locator('.stage').nth(1).click();assert.match(await page.locator('.error-text').innerText(),/no such column/);
    await page.getByRole('button',{name:'확장',exact:true}).first().click();
    await page.locator('.sql-input').fill('ALTER TABLE missing ADD COLUMN x TEXT;');
    await page.locator('#runBtn').click();await page.getByText('1개 단계에서 불일치 또는 오류 발견').waitFor();
    assert.equal(await page.locator('.stage.skip').count(),2);
    const download=page.waitForEvent('download');await page.locator('#reportBtn').click();assert.match((await download).suggestedFilename(),/검사결과.json$/);
    assert.deepEqual(errors,[]);await page.close();console.log(`${viewport.width}px 통과`);
  }
} finally {await browser.close();await new Promise(r=>server.close(r));}
