// Download the public files using the portal's normal download buttons.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const ids = ['15067209', '3055405', '3072017', '3039595', '15061012'];
await mkdir('.local', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  page.on('dialog', d => d.accept());
  for (const id of ids) {
    await page.goto(`https://www.data.go.kr/data/${id}/fileData.do`, { waitUntil: 'domcontentloaded' });
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.getByRole('button', { name: '다운로드', exact: true }).first().click()
    ]);
    await download.saveAs(`.local/public-${id}.csv`);
    console.log(`${id} 내려받기 완료`);
  }
} finally { await browser.close(); }
