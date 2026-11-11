'use strict';

/**
 * SHIM de clipboard injetado em cada página servida às categorias HTML.
 * Vive no main porque o HTML vem agora do protocolo mist-app:// e não de
 * um `srcdoc` montado no renderer.
 */

function clipboardShim() {
  function legacy(t) {
    var a = document.createElement('textarea');
    a.value = t;
    a.setAttribute('readonly', '');
    a.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.appendChild(a);
    a.focus();
    a.select();
    try { a.setSelectionRange(0, t.length); } catch (e) {}
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    a.remove();
    return ok;
  }
  var nc = navigator.clipboard;
  var orig = nc && nc.writeText ? nc.writeText.bind(nc) : null;
  var rd = nc && nc.readText ? nc.readText.bind(nc) : function () { return Promise.reject(new Error('no read')); };
  function wt(t) {
    t = String(t);
    return new Promise(function (res, rej) {
      if (legacy(t)) return res();
      if (orig) return orig(t).then(res, rej);
      rej(new Error('copy failed'));
    });
  }
  try {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: wt, readText: rd }, configurable: true });
  } catch (e) {}
}

const SHIM = '<scr' + 'ipt>(' + clipboardShim.toString() + ')();</scr' + 'ipt>';

function withShim(html) {
  const source = String(html || '');
  if (/<head[^>]*>/i.test(source)) return source.replace(/<head[^>]*>/i, (match) => match + SHIM);
  if (/<html[^>]*>/i.test(source)) return source.replace(/<html[^>]*>/i, (match) => match + SHIM);
  return SHIM + source;
}

module.exports = { SHIM, withShim };
