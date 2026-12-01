import { chromium } from '@playwright/test';
import fs from 'node:fs';
const [,, file, out, w = '420'] = process.argv;
const b = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: Number(w), height: 800 }, deviceScaleFactor: 2 });
await p.setContent(fs.readFileSync(file, 'utf8'));
await p.screenshot({ path: out, fullPage: true });
await b.close();
