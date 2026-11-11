'use strict';

/**
 * Smoke test (não faz parte do build):
 *   xvfb-run -a npx electron test/smoke.js
 *
 * Arranca o renderer num userData temporário, verifica a sidebar, cria uma
 * categoria HTML colada, confirma o ficheiro em html/ e elimina-a.
 */

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow } = require('electron');

const store = require('../src/main/categories-store');
const { registerIpcHandlers } = require('../src/main/ipc-handlers');
const { buildMenu } = require('../src/main/menu');
const { attachShortcuts } = require('../src/main/shortcuts');

app.commandLine.appendSwitch('no-sandbox');
const tmpUserData = path.join(os.tmpdir(), 'mist-smoke-' + Date.now());
app.setPath('userData', tmpUserData);

const log = (...args) => console.log('•', ...args);
let failures = 0;
function check(label, condition, extra) {
  if (condition) {
    log('PASS —', label);
  } else {
    failures += 1;
    console.log('✖ FAIL —', label, extra === undefined ? '' : JSON.stringify(extra));
  }
}

app.whenReady().then(async () => {
  await store.init();

  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  });

  win.webContents.on('console-message', (_event, _level, message) => {
    console.log('[renderer]', message);
  });

  registerIpcHandlers(() => win);
  buildMenu(() => win);
  attachShortcuts(win);

  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const boot = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.listCategories();
    return {
      api: Object.keys(window.mist),
      ok: res.ok,
      count: res.data.categories.length,
      titles: res.data.categories.map(c => c.title),
      slots: document.querySelectorAll('.slot').length,
      views: document.querySelectorAll('.view').length,
      iframes: document.querySelectorAll('.view iframe').length,
      active: (document.querySelector('.item.on') || {}).textContent,
      foot: document.getElementById('foot').textContent,
      framesRendered: [...document.querySelectorAll('.view iframe')].length
    };
  })()`);

  check('preload expõe a API', Array.isArray(boot.api) && boot.api.includes('saveCategory'), boot.api);
  check('5 categorias semeadas', boot.count === 5, boot.count);
  check('5 slots na sidebar', boot.slots === 5, boot.slots);
  check('vista ativa com iframe', boot.iframes === 1, boot.iframes);
  check('rodapé Alt+5', boot.foot.includes('ALT+5'), boot.foot);

  // criar categoria HTML colada (fluxo completo IPC → disco)
  const created = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.saveCategory({
      title: 'Smoke Tool',
      subtitle: 'teste automático',
      type: 'html',
      html: '<!DOCTYPE html><html><head></head><body><h1 id="x">ok</h1></body></html>'
    });
    return { ok: res.ok, error: res.error || null, count: res.ok ? res.data.categories.length : 0, id: res.ok ? res.data.category.id : null, value: res.ok ? res.data.category.value : null };
  })()`);

  check('categoria HTML criada via IPC', created.ok && created.count === 6, created);
  if (created.ok) {
    const file = path.join(tmpUserData, created.value.replace(/^html\//, 'html/'));
    check('ficheiro .html escrito em userData/html', fs.existsSync(file), file);
    const html = await win.webContents.executeJavaScript(`window.mist.readHtml(${JSON.stringify(created.id)})`);
    check('fs:read-html devolve o conteúdo', html.ok && html.data.html.includes('<h1 id="x">'), html.ok);

    const reordered = await win.webContents.executeJavaScript(`(async () => {
      const res = await window.mist.listCategories();
      const ids = res.data.categories.map(c => c.id);
      ids.unshift(ids.pop());
      const out = await window.mist.reorderCategories(ids);
      return { ok: out.ok, first: out.ok ? out.data.categories[0].id : null, expected: ids[0] };
    })()`);
    check('reorder persiste a nova ordem', reordered.ok && reordered.first === reordered.expected, reordered);

    const removed = await win.webContents.executeJavaScript(`(async () => {
      const res = await window.mist.deleteCategory(${JSON.stringify(created.id)});
      return { ok: res.ok, count: res.ok ? res.data.categories.length : -1 };
    })()`);
    check('categoria eliminada', removed.ok && removed.count === 5, removed);
    check('ficheiro associado removido', !fs.existsSync(file), file);

    const link = await win.webContents.executeJavaScript(`(async () => {
      const bad = await window.mist.saveCategory({ title: 'Link', type: 'link', value: 'javascript:alert(1)' });
      const good = await window.mist.saveCategory({ title: 'Link', type: 'link', value: 'https://example.com' });
      let cleaned = { ok: false };
      if (good.ok) cleaned = await window.mist.deleteCategory(good.data.category.id);
      return { badOk: bad.ok, badError: bad.error || null, goodOk: good.ok, cleaned: cleaned.ok };
    })()`);
    check('URL não-http rejeitada', link.badOk === false && !!link.badError, link);
    check('URL https aceite e limpa', link.goodOk === true && link.cleaned === true, link);
  }

  /* ── UI: conteúdo do iframe, atalhos, menu nativo, fluxo de formulário ── */

  const inner = await win.webContents.executeJavaScript(`(() => {
    const f = document.querySelector('.view.on iframe');
    const doc = f && f.contentDocument;
    return {
      loaded: !!doc,
      title: doc ? doc.title : null,
      dropZone: !!(doc && doc.getElementById('dropZone')),
      hasClipboardShim: !!(doc && doc.querySelector('script'))
    };
  })()`);
  check('iframe do File Scanner carregou', inner.loaded && inner.dropZone, inner);
  check('título interno correto', inner.title === 'MIST — File Scanner', inner.title);

  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: '2', modifiers: ['alt'] });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: '2', modifiers: ['alt'] });
  await new Promise((r) => setTimeout(r, 700));
  const altKey = await win.webContents.executeJavaScript(`(() => {
    const active = document.querySelector('.item.on');
    const frame = document.querySelector('.view.on iframe');
    return { active: active ? active.textContent : null, title: frame && frame.contentDocument ? frame.contentDocument.title : null };
  })()`);
  check('Alt+2 muda de categoria', /List Converter/.test(altKey.active || '') && /converter/i.test(altKey.title || ''), altKey);

  win.webContents.send('menu:category', 'new');
  await new Promise((r) => setTimeout(r, 400));
  const menuModal = await win.webContents.executeJavaScript(`({
    open: !document.getElementById('overlay').hidden,
    title: document.getElementById('modalTitle').textContent
  })`);
  check('menu nativo abre o mesmo formulário', menuModal.open && menuModal.title === 'Nova categoria', menuModal);

  const linkForm = await win.webContents.executeJavaScript(`(async () => {
    document.getElementById('fTitle').value = 'Exemplo Web';
    document.getElementById('fSub').value = 'link de teste';
    document.querySelector('#typeSeg .seg-b[data-type="link"]').click();
    document.querySelector('#typeSeg .seg-b[data-type="link"]').click();
    document.getElementById('fUrl').value = 'https://example.com';
    document.getElementById('modalSave').click();
    return true;
  })()`);
  await new Promise((r) => setTimeout(r, 4000));

  const linkView = await win.webContents.executeJavaScript(`(() => {
    const wv = document.querySelector('.view.on webview');
    const view = document.querySelector('.view.on');
    const slots = [...document.querySelectorAll('.item')].map(i => i.textContent);
    const viewH = Math.round(view.getBoundingClientRect().height);
    let guestH = null;
    try {
      const inner = wv && wv.shadowRoot && wv.shadowRoot.querySelector('iframe');
      guestH = inner ? Math.round(inner.getBoundingClientRect().height) : null;
    } catch (e) { guestH = 'err:' + e.message; }
    return {
      slots: slots.length,
      hasWebview: !!wv,
      url: wv ? wv.getURL() : null,
      visible: wv ? getComputedStyle(wv).display : null,
      hostH: wv ? Math.round(wv.getBoundingClientRect().height) : null,
      viewH: viewH,
      guestH: guestH,
      activeLabel: (document.querySelector('.item.on') || {}).textContent || null
    };
  })()`);
  check('formulário criou categoria Link', linkView.slots === 6 && linkView.hasWebview, linkView);
  check('webview abriu dentro da app', /example\.com/.test(linkView.url || ''), linkView.url);
  check('webview visível na vista ativa', linkView.visible === 'flex', linkView.visible);
  check('host do webview ocupa a janela', linkView.hostH === linkView.viewH, [linkView.hostH, linkView.viewH]);
  check('guest do webview ocupa a altura toda (>90%)',
    typeof linkView.guestH === 'number' && linkView.guestH / linkView.viewH > 0.9,
    [linkView.guestH, linkView.viewH]);

  const cleaned = await win.webContents.executeJavaScript(`(async () => {
    const res = await window.mist.listCategories();
    const cat = res.data.categories.find(c => c.title === 'Exemplo Web');
    if (!cat) return { ok: false };
    const del = await window.mist.deleteCategory(cat.id);
    return { ok: del.ok };
  })()`);
  check('categoria Link de teste removida', cleaned.ok === true, cleaned);

  const storeJson = JSON.parse(fs.readFileSync(path.join(tmpUserData, 'categories.json'), 'utf8'));
  check('categories.json legível', Array.isArray(storeJson.categories) && storeJson.categories.length === 5, storeJson.categories?.length);

  console.log('\n' + (failures === 0 ? '✔ SMOKE TEST OK' : `✖ ${failures} falha(s)`));
  app.exit(failures === 0 ? 0 : 1);
}).catch((err) => {
  console.error('Smoke test rebentou:', err);
  app.exit(1);
});
