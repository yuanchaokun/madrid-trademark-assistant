// ==================== 在线工具地址 ====================
const ONLINE_TOOL_URL = 'https://madrid-tool.pages.dev/';
document.getElementById('linkOnlineTool').href = ONLINE_TOOL_URL;

// ==================== 核心匹配 ====================
function matchCountry(input) {
  const q = input.trim();
  if (!q) return null;
  let f = COUNTRIES.find(c => c.zh === q);
  if (f) return f;
  const az = ALIASES[q];
  if (az) { f = COUNTRIES.find(c => c.zh === az); if (f) return f; }
  const up = q.toUpperCase();
  f = COUNTRIES.find(c => c.code.toUpperCase() === up);
  if (f) return f;
  const lo = q.toLowerCase();
  f = COUNTRIES.find(c => c.en.toLowerCase() === lo);
  if (f) return f;
  f = COUNTRIES.find(c => c.zh.includes(q) || q.includes(c.zh));
  if (f) return f;
  f = COUNTRIES.find(c => c.en.toLowerCase().includes(lo) || lo.includes(c.en.toLowerCase()));
  if (f) return f;
  return null;
}

function parseInput(text) {
  return text.replace(/[，、；\n\r\t]/g, ',').split(',').map(s => s.trim()).filter(s => s.length > 0);
}

// ==================== 状态 ====================
let madridList = [];

function showStatus(msg, type, autoHide) {
  const el = document.getElementById('status');
  el.className = 'status status-' + type;
  el.innerHTML = msg;
  el.style.display = 'block';
  // 只有复制等简单操作自动消失，勾选结果保留让用户看
  if (autoHide) setTimeout(() => { el.style.display = 'none'; }, 3000);
}

// ==================== 筛选 ====================
document.getElementById('btnFilter').addEventListener('click', () => {
  const input = document.getElementById('input').value;
  if (!input.trim()) return;

  const items = parseInput(input);
  const madrid = [], nonMadrid = [], notFound = [];
  const seen = new Set();

  items.forEach(item => {
    const c = matchCountry(item);
    if (!c) { notFound.push(item); return; }
    if (seen.has(c.code)) return;
    seen.add(c.code);
    if (c.madrid) madrid.push(c); else nonMadrid.push(c);
  });

  madridList = madrid;

  // Summary bar
  const parts = [];
  if (madrid.length) parts.push(`<span class="summary-item"><span class="summary-dot green"></span>${madrid.length} 个马德里</span>`);
  if (nonMadrid.length) parts.push(`<span class="summary-item"><span class="summary-dot red"></span>${nonMadrid.length} 个非马德里</span>`);
  if (notFound.length) parts.push(`<span class="summary-item"><span class="summary-dot yellow"></span>${notFound.length} 个未识别</span>`);
  document.getElementById('summaryBar').innerHTML = parts.join('');

  // Tags
  const mkTag = (c, cls, icon) => `<span class="tag ${cls}">${icon} ${c.zh || c} <span class="code">${c.code || ''}</span>${c.code && NEW_MEMBERS[c.code] ? '<span class="new">新</span>' : ''}</span>`;

  document.getElementById('madridTags').innerHTML = madrid.length
    ? madrid.map(c => mkTag(c, 'tag-green', '✅')).join('')
    : '<span style="color:#94a3b8;font-size:11px;">无马德里成员国</span>';
  document.getElementById('madridCount').textContent = madrid.length;

  document.getElementById('nonMadridTags').innerHTML = nonMadrid.length
    ? nonMadrid.map(c => mkTag(c, 'tag-red', '❌')).join('')
    : '<span style="color:#94a3b8;font-size:11px;">全部都是马德里成员国 🎉</span>';
  document.getElementById('nonMadridCount').textContent = nonMadrid.length;

  if (notFound.length) {
    document.getElementById('notFoundBlock').style.display = 'block';
    document.getElementById('notFoundTags').innerHTML = notFound.map(n => mkTag(n, 'tag-yellow', '⚠️')).join('');
    document.getElementById('notFoundCount').textContent = notFound.length;
  } else {
    document.getElementById('notFoundBlock').style.display = 'none';
  }

  // 新成员和英国/泽西的提醒
  const notes = madrid.filter(c => NEW_MEMBERS[c.code]).map(c => `<b>${c.zh}</b>：${NEW_MEMBERS[c.code]}`);
  const codes = new Set(madrid.map(c => c.code));
  if (codes.has('UK') && !codes.has('JE')) notes.push('<b>英国</b>：从 2026-08-01 起不再包括泽西，客户要泽西需另外加上');
  const notesEl = document.getElementById('notesBlock');
  notesEl.innerHTML = notes.join('<br>');
  notesEl.style.display = notes.length ? 'block' : 'none';

  // Show results
  document.getElementById('results').style.display = 'block';
  document.getElementById('btnCopyEn').disabled = madrid.length === 0;
  document.getElementById('btnCopyCode').disabled = madrid.length === 0;
  document.getElementById('btnApply').disabled = madrid.length === 0;
  if (madrid.length) document.getElementById('wipoCard').style.display = 'block';

  // Save countries for content script
  const data = madrid.map(c => ({
    code: c.code, zh: c.zh, en: c.en,
    wipoName: WIPO_NAMES[c.code] || c.en
  }));
  chrome.storage.local.set({ madridCountries: data });
});

// ==================== WIPO 自动勾选 ====================
document.getElementById('btnApply').addEventListener('click', async () => {
  if (madridList.length === 0) return;

  const data = madridList.map(c => ({
    code: c.code, zh: c.zh, en: c.en,
    wipoName: WIPO_NAMES[c.code] || c.en
  }));

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) { showStatus('❌ 无法获取当前标签页', 'error'); return; }

  if (!tab.url || !tab.url.includes('wipo.int')) {
    showStatus('⚠️ 请先打开 WIPO 网站再点此按钮', 'warning');
    return;
  }

  // 禁用按钮，显示等待
  const btn = document.getElementById('btnApply');
  btn.disabled = true;
  btn.textContent = '⏳ 正在勾选...请等待';
  showStatus('⏳ 正在自动勾选 ' + data.length + ' 个国家，请勿关闭此弹窗...', 'info');

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    chrome.tabs.sendMessage(tab.id, { action: 'selectCountries', countries: data }, (resp) => {
      // 恢复按钮
      btn.disabled = false;
      btn.textContent = '🚀 在当前页面自动勾选';

      if (chrome.runtime.lastError) {
        showStatus('❌ 通信失败，请刷新 WIPO 页面后重试', 'error');
        return;
      }
      if (resp && resp.success) {
        let msg = `✅ 已勾选 <strong>${resp.found}</strong> / ${resp.total} 个国家`;
        if (resp.notFound.length) {
          msg += `<br>⚠️ 未找到：${resp.notFound.join('、')}`;
        }
        msg += `<br><br>📋 <strong>请切到 WIPO 页面核对勾选结果</strong>`;
        msg += `<br><span style="font-size:10px;color:#64748b;">底部会显示 "Selected Contracting Parties"，数量对得上就行</span>`;
        showStatus(msg, resp.notFound.length ? 'warning' : 'success');
        // 成功提示不自动消失，让用户看到
      } else {
        showStatus('❌ ' + (resp?.error || '勾选失败'), 'error');
      }
    });
  } catch (err) {
    btn.disabled = false;
    btn.textContent = '🚀 在当前页面自动勾选';
    showStatus('❌ ' + err.message, 'error');
  }
});

// ==================== 复制 ====================
document.getElementById('btnCopyEn').addEventListener('click', () => {
  const text = madridList.map(c => WIPO_NAMES[c.code] || c.en).join('\n');
  navigator.clipboard.writeText(text).then(() => showStatus('✅ 已复制 ' + madridList.length + ' 个英文名', 'success', true));
});

document.getElementById('btnCopyCode').addEventListener('click', () => {
  const text = madridList.map(c => c.code).join(', ');
  navigator.clipboard.writeText(text).then(() => showStatus('✅ 已复制代码：' + text, 'success', true));
});

// ==================== 示例 & 清空 ====================
document.getElementById('btnExample').addEventListener('click', () => {
  document.getElementById('input').value = '日本、韩国、美国、泰国、越南、巴西、南非、印度、德国、法国、英国、澳洲、阿根廷、印尼';
  showStatus('📋 已加载示例，点「筛选成员国」查看结果', 'info', true);
});

document.getElementById('btnClear').addEventListener('click', () => {
  document.getElementById('input').value = '';
  document.getElementById('results').style.display = 'none';
  document.getElementById('status').style.display = 'none';
  document.getElementById('wipoCard').style.display = 'none';
  madridList = [];
  chrome.storage.local.remove('lastInput');
});

// ==================== 自动保存/恢复 ====================
chrome.storage.local.get(['lastInput'], (data) => {
  if (data.lastInput) document.getElementById('input').value = data.lastInput;
});
document.getElementById('input').addEventListener('input', (e) => {
  chrome.storage.local.set({ lastInput: e.target.value });
});
