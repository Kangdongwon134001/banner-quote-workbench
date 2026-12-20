import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { startCandidate } from '../candidates/shared/server.mjs';

const browser = await chromium.launch({ channel:'chrome', headless:true });
async function exercise(kind, fn) {
  const server = startCandidate(kind);
  await new Promise(resolve => server.on('listening',resolve));
  const page = await browser.newPage({ viewport:{width:1100,height:850} });
  const errors = []; page.on('pageerror',e=>errors.push(e.message));
  try {
    await page.goto('http://127.0.0.1:'+server.address().port);
    await fn(page);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
    let focused = false;
    for (let i=0; i<5 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate(()=>document.activeElement !== document.body);
    }
    assert.equal(focused,true);
    assert.deepEqual(errors,[]);
    console.log(kind + ' 브라우저 검증 통과');
  } finally { await page.close(); await new Promise(resolve=>server.close(resolve)); }
}
try {
  await exercise('rental',async page => {
    await page.locator('[name=name]').fill('프로젝터');
    await page.getByRole('button',{name:'장비 저장'}).click();
    await page.locator('[name=customer]').fill('행사 A');
    await page.locator('[name=start]').fill('2027-01-01T10:00');
    await page.locator('[name=end]').fill('2027-01-01T12:00');
    await page.getByRole('button',{name:'예약 확정'}).click();
    await page.getByText('행사 A · 프로젝터 1개').waitFor();
    await page.locator('[name=customer]').fill('행사 B');
    await page.locator('[name=start]').fill('2027-01-01T11:00');
    await page.locator('[name=end]').fill('2027-01-01T13:00');
    await page.getByRole('button',{name:'예약 확정'}).click();
    await page.getByText('예약 가능한 수량은 0개입니다.').waitFor();
  });
  await exercise('proof',async page => {
    await page.getByRole('button',{name:'샘플 프로젝트 만들기'}).click();
    await page.getByRole('button',{name:'검토 링크 만들기'}).click();
    const link = await page.getByLabel('24시간 유효 검토 링크').inputValue();
    await page.goto(link);
    await page.locator('#review-image img').waitFor();
    await page.locator('#review-image .canvas').focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#review-image .chosen').count(),1);
    await page.locator('#review-image .canvas').click({position:{x:120,y:90}});
    await page.locator('[name=message]').fill('제목을 수정해 주세요.');
    await page.getByRole('button',{name:'의견 남기기'}).click();
    await page.getByText('1. 제목을 수정해 주세요.').waitFor();
    await page.getByRole('button',{name:'최종 승인'}).click();
    await page.getByText(/승인 완료/).waitFor();
    assert.equal(await page.getByRole('button',{name:'최종 승인'}).isDisabled(),true);
  });
} finally { await browser.close(); }
