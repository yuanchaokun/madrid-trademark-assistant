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

function showStatus(msg, type) {
  const el = document.getElementById('status');
  el.className = 'status status-' + type;
  el.innerHTML = msg;
  el.style.display = 'block';
  if (type === 'success') setTimeout(() => { el.style.display = 'none'; }, 3000);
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
  const mkTag = (c, cls, icon) => `<span class="tag ${cls}">${icon} ${c.zh || c} <span class="code">${c.code || ''}</span></span>`;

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

  showStatus('⏳ 正在自动勾选 ' + data.length + ' 个国家...', 'info');

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    chrome.tabs.sendMessage(tab.id, { action: 'selectCountries', countries: data }, (resp) => {
      if (chrome.runtime.lastError) {
        showStatus('❌ 通信失败，请刷新 WIPO 页面后重试', 'error');
        return;
      }
      if (resp && resp.success) {
        const msg = `✅ 成功勾选 <strong>${resp.found}</strong> 个国家！` +
          (resp.notFound.length ? `<br>⚠️ 页面未找到：${resp.notFound.join('、')}` : '');
        showStatus(msg, resp.notFound.length ? 'warning' : 'success');
      } else {
        showStatus('❌ ' + (resp?.error || '勾选失败'), 'error');
      }
    });
  } catch (err) {
    showStatus('❌ ' + err.message, 'error');
  }
});

// ==================== 复制 ====================
document.getElementById('btnCopyEn').addEventListener('click', () => {
  const text = madridList.map(c => WIPO_NAMES[c.code] || c.en).join('\n');
  navigator.clipboard.writeText(text).then(() => showStatus('✅ 已复制 ' + madridList.length + ' 个英文名', 'success'));
});

document.getElementById('btnCopyCode').addEventListener('click', () => {
  const text = madridList.map(c => c.code).join(', ');
  navigator.clipboard.writeText(text).then(() => showStatus('✅ 已复制代码：' + text, 'success'));
});

// ==================== 导出 WIPO 页面结果 ====================
document.getElementById('btnExport').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) { showStatus('❌ 无法获取当前标签页', 'error'); return; }
  if (!tab.url || !tab.url.includes('wipo.int')) {
    showStatus('⚠️ 请先打开 WIPO 网站再导出', 'warning');
    return;
  }

  showStatus('⏳ 正在读取页面数据...', 'info');

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    chrome.tabs.sendMessage(tab.id, { action: 'exportPageData' }, (resp) => {
      if (chrome.runtime.lastError) {
        showStatus('❌ 通信失败，请刷新 WIPO 页面后重试', 'error');
        return;
      }
      if (resp && resp.success) {
        downloadResult(resp.data);
        showStatus('✅ 已导出文件', 'success');
      } else {
        showStatus('❌ ' + (resp?.error || '导出失败'), 'error');
      }
    });
  } catch (err) {
    showStatus('❌ ' + err.message, 'error');
  }
});

function downloadResult(data) {
  const now = new Date();
  const ts = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}_${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}`;

  // 构建文本内容
  let content = `马德里商标费用计算结果\n`;
  content += `导出时间：${now.toLocaleString('zh-CN')}\n`;
  content += `${'='.repeat(50)}\n\n`;

  if (data.transactionType) content += `申请类型：${data.transactionType}\n`;
  if (data.originCountry) content += `申请来源：${data.originCountry}\n`;
  if (data.classes) content += `商品类别数：${data.classes}\n`;
  content += `\n`;

  if (data.selectedCountries && data.selectedCountries.length) {
    content += `指定缔约方（${data.selectedCountries.length} 个）：\n`;
    data.selectedCountries.forEach((c, i) => {
      content += `  ${i+1}. ${c}\n`;
    });
    content += `\n`;
  }

  if (data.fees && data.fees.length) {
    content += `费用明细：\n`;
    content += `${'─'.repeat(40)}\n`;
    data.fees.forEach(f => {
      content += `  ${f.label}：${f.amount}\n`;
    });
    content += `${'─'.repeat(40)}\n`;
  }

  if (data.totalFee) content += `\n总费用：${data.totalFee}\n`;

  if (data.rawText) {
    content += `\n${'='.repeat(50)}\n`;
    content += `页面原始内容：\n${data.rawText}\n`;
  }

  // 同时生成中文名对照
  if (madridList.length) {
    content += `\n${'='.repeat(50)}\n`;
    content += `中英文国家对照（本次筛选）：\n`;
    madridList.forEach(c => {
      content += `  ${c.zh} → ${WIPO_NAMES[c.code] || c.en} (${c.code})\n`;
    });
  }

  // 下载
  const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `马德里费用计算_${ts}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

// ==================== 示例 & 清空 ====================
document.getElementById('btnExample').addEventListener('click', () => {
  document.getElementById('input').value = '日本、韩国、美国、泰国、越南、巴西、南非、印度、德国、法国、英国、澳洲、阿根廷、印尼';
  showStatus('📋 已加载示例，点「筛选成员国」查看结果', 'info');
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
