/**
 * 云同步（可选，失败不影响离线使用）
 *
 * 只做两件事：
 *   1. 把本机学习进度（localStorage 里的 computer-english-learned / -streak）推到后端
 *   2. 启动时从后端拉一次，如果云端进度更多，提示并合并计数
 *
 * 设计原则：
 *   - 不碰原有 app.js 的任何逻辑，只读它写的 localStorage
 *   - 任何网络错误都静默降级，绝不让离线学习被网络拖住
 *   - 设备标识存本地，不采集任何个人信息
 */
(function () {
  'use strict';

  var API = 'https://english-api-gqgv.onrender.com';
  var DEVICE_KEY = 'ce-cloud-device';
  var LAST_PUSH_KEY = 'ce-cloud-last-push';
  var PUSH_INTERVAL_MS = 5 * 60 * 1000; // 最多每 5 分钟推一次，别把免费额度打满

  function deviceId() {
    var id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = 'dev-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  }

  function readLocalProgress() {
    var raw = localStorage.getItem('computer-english-learned');
    var learnedCount = 0;
    try {
      var parsed = JSON.parse(raw || '[]');
      if (Array.isArray(parsed)) learnedCount = parsed.length;
      else if (parsed && typeof parsed === 'object') learnedCount = Object.keys(parsed).length;
    } catch (e) {
      learnedCount = 0;
    }
    var streak = parseInt(localStorage.getItem('computer-english-streak') || '0', 10) || 0;
    return { learned: learnedCount, streak: streak };
  }

  function fallbackTotal() {
    var el = document.getElementById('progress-total');
    var n = el ? parseInt(el.textContent, 10) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 2000;
  }

  async function push(force) {
    var last = parseInt(localStorage.getItem(LAST_PUSH_KEY) || '0', 10);
    if (!force && Date.now() - last < PUSH_INTERVAL_MS) return null;
    var p = readLocalProgress();
    if (p.learned <= 0) return null; // 还没学过东西，不用浪费请求
    try {
      var res = await fetch(API + '/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device_id: deviceId(),
          app: 'computer-english',
          learned: p.learned,
          total: fallbackTotal(),
          streak: p.streak,
        }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      localStorage.setItem(LAST_PUSH_KEY, String(Date.now()));
      setBadge('已同步 ' + p.learned + ' 词');
      return await res.json();
    } catch (e) {
      setBadge('离线中');
      return null;
    }
  }

  async function pull() {
    try {
      var res = await fetch(
        API + '/api/progress?device_id=' + encodeURIComponent(deviceId()) + '&app=computer-english'
      );
      if (res.status === 404) return null;
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var remote = await res.json();
      var local = readLocalProgress();
      if (remote.learned > local.learned) {
        setBadge('云端 ' + remote.learned + ' 词（本机 ' + local.learned + '）');
      } else {
        setBadge('已同步 ' + local.learned + ' 词');
      }
      return remote;
    } catch (e) {
      setBadge('离线中');
      return null;
    }
  }

  function setBadge(text) {
    var box = document.getElementById('cloud-sync-badge');
    if (!box) {
      box = document.createElement('span');
      box.id = 'cloud-sync-badge';
      box.style.cssText =
        'font-size:11px;opacity:.75;margin-left:8px;padding:2px 6px;border-radius:6px;' +
        'background:rgba(127,127,127,.15);white-space:nowrap';
      var header = document.querySelector('header') || document.body;
      header.appendChild(box);
    }
    box.textContent = text;
    box.title = '点击立即同步';
    box.style.cursor = 'pointer';
    box.onclick = function () {
      push(true);
    };
  }

  // 暴露出去，方便别的脚本或控制台调用
  window.CloudSync = { push: push, pull: pull, deviceId: deviceId, api: API };

  document.addEventListener('DOMContentLoaded', function () {
    pull();
    // 学一个词就顺带推一次（有 5 分钟节流，不会打爆额度）
    document.addEventListener('click', function (ev) {
      var t = ev.target;
      if (t && t.closest && t.closest('.rating-btn, #favorite-btn, .flip-btn')) push(false);
    }, true);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') push(false);
    });
  });
})();
