import { chromium } from '/opt/node-tools/node_modules/playwright/index.mjs';
import { mkdirSync } from 'fs';
const b = await chromium.launch();
const p = await b.newPage({ viewport:{width:1100,height:1500} });
await p.goto('file://' + process.cwd() + '/posts2.html'); await p.waitForLoadState('networkidle');
await p.evaluate(() => document.fonts.ready);
const names = {p4:'4-juegos-vacaciones', p5:'5-adulto-vital', p6:'6-ingles-adultos'};
for (const id of await p.$$eval('section', s => s.map(x => x.id))) {
  const [post, n] = id.split('-'); const dir = `../posts/${names[post]}`; mkdirSync(dir, {recursive:true});
  await p.locator('#'+id).screenshot({ path: `${dir}/${n}.png` });
}
await b.close();
