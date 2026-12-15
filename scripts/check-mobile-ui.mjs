// Run after npm run build. Requires Playwright + Chromium in the QA environment,
// not in the Android application. The optional argument is a built asset directory.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = resolve(process.argv[2] || 'dist');
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.OPENORIGIN_PLAYWRIGHT || 'playwright');
const index = await readFile(resolve(root, 'index.html'), 'utf8');
const bundle = index.match(/assets\/index-[\w-]+\.js/)?.[0];
assert(bundle, 'Run npm run build first');
const digest = createHash('sha256').update(await readFile(resolve(root, bundle))).digest('hex');
const origin = 'https://openorigin.link', prefix = '/__openorigin_android__/';
const pageHTML = (content, page = 'home') => `<!doctype html><html><head>
  <meta name="csrf-token" content="offline-view-test"></head><body data-page="${page}">
  <header><details class="o-account"><summary><span class="o-account-name">测试成员</span></summary>
  <a href="/user?identity=demo">测试成员</a></details></header><main>${content}</main></body></html>`;
const home = pageHTML(['设计交流', '开源作品', '开发工具'].map((title, i) =>
  `<a class="o-board-card" href="/?view=list&amp;section=${i+1}"><span class="o-board-name">${title}</span></a>`).join(''));
const title = '带有长标题的测试帖子 · ' + 'abcdef'.repeat(12);
const feed = pageHTML(`<div class="o-topic-panel"><article class="o-topic-row" data-topic-id="42">
  <h2><a href="/msg?id=42" data-topic-link>${title}</a></h2></article></div>`);
const controls = Object.entries({ action: 'reply', id: '42', operation_id: '1'.repeat(32),
  parent_id: '0', quote_type: '', quote_id: '0', expected_visibility_version: '7', image_draft: '2'.repeat(32) })
  .map(([k, v]) => `<input type="hidden" name="${k}" value="${v}">`).join('');
const post = pageHTML(`<article class="o-op-card"><header class="o-post-header"><h1>${title}</h1></header>
  <div class="o-op-body"><div class="o-content"><p>用于验证离线页面上的交互，不会提交任何内容。</p></div></div></article>
  <section class="panel o-discussion" id="post-comments"><div class="panel-body">
  <form data-v2-form data-reply-compose action="/actions/community" method="post">${controls}
  <textarea name="reply" maxlength="8000"></textarea>
  <input type="file" data-reply-image-input accept="image/png,image/jpeg" multiple>
  <button type="submit">发表留言</button></form></div></section>`, 'msg');

const browser = await chromium.launch({ executablePath: process.env.OPENORIGIN_CHROMIUM || undefined,
  headless: true, args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'] });
async function run(width, height, theme) {
  const ctx = await browser.newContext({ viewport: { width, height: 735 }, isMobile: true,
    hasTouch: true, colorScheme: theme, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [];
  try {
    await ctx.addInitScript(t => localStorage.setItem('oo_android_theme', t), theme);
    await ctx.routeWebSocket('**/*', socket => { errors.push('socket'); socket.close(); });
    await ctx.route('**/*', route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      if (url.origin === origin && req.method() === 'GET') {
        const file = path.slice(prefix.length);
        if (path.startsWith(prefix) && /^(index\.html|assets\/[\w-]+\.(js|css))$/.test(file))
          return route.fulfill({ path: resolve(root, file) });
        const body = path === '/' ? (url.searchParams.has('view') ? feed : home)
          : path === '/msg' && url.searchParams.get('id') === '42' ? post : null;
        if (body) return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
      }
      errors.push(req.method() + ' ' + path);
      return route.abort();
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(4500);
    p.on('pageerror', e => errors.push(e.message));
    const el = s => p.locator(s).first();
    const visible = s => el(s).waitFor({ state: 'visible' });
    const back = () => p.evaluate(() => window.dispatchEvent(new Event('openorigin:back', { cancelable: true })));
    const check = async s => {
      await visible(s);
      // Do not use tap() for this check: it would scroll an obscured control into view.
      const result = await el(s).evaluate(node => {
        const b = node.getBoundingClientRect();
        return b.width > 0 && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight + 1 &&
          b.left >= -1 && b.right <= innerWidth + 1 && node.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      });
      assert(result, width + 'px: hidden or covered ' + s);
    };
    await p.goto(origin + prefix + 'index.html');
    await visible('.oo-feed .oo-cool-post-content');
    await check('.oo-filter-trigger');
    await el('.oo-filter-trigger').tap();
    await p.setViewportSize({ width, height });
    await check('.oo-filter-screen input');
    await check('.oo-filter-apply');
    await el('.oo-filter-screen form').evaluate(n => { n.scrollTop = n.scrollHeight; });
    await check('.oo-filter-screen .oo-choice-group:last-of-type label:last-child');
    await back();
    await el('.oo-filter-screen').waitFor({ state: 'hidden' });
    await p.setViewportSize({ width, height: 735 });
    await el('[data-destination=categories]').tap();
    await el('.oo-board-heading button').tap();
    await el('.oo-board-heading input').fill('开源');
    assert.equal(await p.locator('.oo-category-card').count(), 1);
    await back();
    await el('.oo-board-heading input').waitFor({ state: 'hidden' });
    assert.equal(await p.locator('.oo-category-card').count(), 3);
    await el('[data-destination=profile]').tap();
    const settings = '.oo-cool-profile-toolbar button';
    await check(settings);
    await el(settings).tap();
    const privacy = p.locator('.oo-app-setting-card button').filter({ hasText: '数据与隐私' });
    await privacy.tap();
    await check('.oo-privacy header button');
    await visible('.oo-read-count');
    const disclosures = p.locator('.oo-privacy-details details');
    assert.equal(await disclosures.count(), 3);
    for (const section of await disclosures.all()) {
      await section.locator('summary').tap();
      assert(await section.evaluate(d => d.open && d.innerText.length > 15));
    }
    await back();
    await el('.oo-privacy').waitFor({ state: 'hidden' });
    await privacy.waitFor({ state: 'visible' });
    assert(await privacy.evaluate(n => document.activeElement === n));
    await back();
    await el('.oo-app-panel').waitFor({ state: 'hidden' });
    await check(settings);
    await el('[data-destination=home]').tap();
    await el('.oo-feed .oo-cool-post-content').tap();
    await el('.oo-reader-reply-entry').tap();
    const field = el('.oo-reader-action-panel textarea');
    await field.fill('没有提交的内容');
    await p.setViewportSize({ width, height });
    await check('.oo-reader-compose-actions button[type=submit]');
    await check('[aria-label=收起编辑区]');
    assert.equal(await el('.oo-reader-bottom').isVisible(), false);
    await el('[aria-label=收起编辑区]').tap();
    await check('.oo-reader-reply-entry');
    await el('.oo-reader-reply-entry').tap();
    assert.equal(await field.inputValue(), '没有提交的内容');
    assert.deepEqual(errors, []);
    return { width, height, theme, passed: true };
  } finally { await ctx.close(); }
}
try {
  const cases = [];
  for (const size of [[320,350], [390,425]]) {
    for (const theme of ['light', 'dark']) cases.push(await run(...size, theme));
  }
  console.log(JSON.stringify({ digest, cases }));
} finally { await browser.close(); }
