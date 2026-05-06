// ==================== Content Script ====================
// 注入到 WIPO 页面，接收扩展消息，自动勾选国家
// WIPO 费用计算器页面格式：每个选项是 "XX - Country Name" 的 checkbox

(function () {
  // 关键：防止重复注入导致多个 listener 并行竞争同一个 checkbox。
  // manifest 会自动注入一次，popup.js 的 executeScript 还会注入一次，
  // 重开 popup 再点按钮还会再注入。每次都重新 addListener 会让多个
  // 并行 handler 同时 click() 同一个 checkbox，产生 ON/OFF 来回的竞态。
  if (window.__MADRID_HELPER_INSTALLED__) return;
  window.__MADRID_HELPER_INSTALLED__ = true;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'selectCountries') {
      selectCountriesAsync(message.countries).then(sendResponse);
      return true; // 异步响应
    }
    return false;
  });

  async function selectCountriesAsync(countries) {
    // 页面刚打开就点扩展时，国家 checkbox 可能还没渲染完，先等一下
    await waitForCheckboxes();

    let found = 0;
    const notFound = [];
    const matched = [];
    const checkboxMap = buildCheckboxIndex();

    for (const country of countries) {
      const success = trySelectCountry(country, checkboxMap);
      if (success) {
        found++;
        matched.push(country.zh);
        await sleep(50);
      } else {
        notFound.push(country.zh);
      }
    }

    return { success: true, found, notFound, matched, total: countries.length };
  }

  // WIPO 费用计算器约 130 个国家 checkbox；至少等到 50 个出现再开始勾选
  async function waitForCheckboxes() {
    for (let i = 0; i < 15; i++) {
      const count = document.querySelectorAll('input[type="checkbox"]').length;
      if (count >= 50) return;
      await sleep(200);
    }
    // 超时也继续 — 让用户看到"未找到 N 个"，而不是死等
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // ====== 建立 checkbox 索引：code → checkbox 元素 ======
  function buildCheckboxIndex() {
    const map = new Map();
    const allCheckboxes = document.querySelectorAll('input[type="checkbox"]');

    for (const cb of allCheckboxes) {
      const label =
        cb.closest('label') ||
        (cb.id && document.querySelector(`label[for="${cb.id}"]`));
      const parent = cb.closest('li, div, span, td');
      const text = (label?.textContent || parent?.textContent || '').trim();

      // 标准格式 "XX - Country Name"
      const codeMatch = text.match(/^([A-Z]{2})\s*[-–—]\s*(.+)$/i);
      if (codeMatch) {
        const code = codeMatch[1].toUpperCase();
        map.set(code, { cb, label: text, code, name: codeMatch[2].trim() });
        continue;
      }

      // OAPI 用两位代码 OA
      const oaMatch = text.match(/^(OA)\s*[-–—]\s*(.+)$/i);
      if (oaMatch) {
        map.set('OA', { cb, label: text, code: 'OA', name: oaMatch[2].trim() });
        map.set('OAPI', { cb, label: text, code: 'OA', name: oaMatch[2].trim() });
        continue;
      }

      // 兜底：从 checkbox 自身属性取代码
      const attrCode = (
        cb.value ||
        cb.name ||
        cb.getAttribute('data-code') ||
        ''
      ).toUpperCase();
      if (attrCode && attrCode.length === 2) {
        map.set(attrCode, { cb, label: text, code: attrCode, name: text });
      }
    }

    return map;
  }

  // 在 PrimeFaces 等 UI 框架里，真正的 click 监听器在 label/wrapper 元素上，
  // 而 input 本身常被隐藏。直接 cb.click() 只会改 input.checked，框架的视觉
  // 和内部状态不同步，导致 "勾了但不算数" 或 "看上去没勾上"。
  // 优先点 label 触发原生的关联点击，再兜底到 PrimeFaces wrapper，最后才点 input。
  function clickToCheck(cb) {
    if (cb.checked) return true;

    const label =
      cb.closest('label') ||
      (cb.id && document.querySelector(`label[for="${cb.id}"]`));
    if (label) {
      label.click();
      if (cb.checked) return true;
    }

    const pfContainer = cb.closest('.ui-chkbox');
    if (pfContainer) {
      const pfBox = pfContainer.querySelector('.ui-chkbox-box');
      if (pfBox) {
        pfBox.click();
        if (cb.checked) return true;
      }
    }

    cb.click();
    return cb.checked;
  }

  function trySelectCountry(country, checkboxMap) {
    const code = country.code.toUpperCase();
    const codeVariants = [code];

    // WIPO 上的特殊代码映射
    if (code === 'UK') codeVariants.push('GB'); // 英国
    if (code === 'BX') codeVariants.push('BX'); // 比荷卢
    if (code === 'OAPI') codeVariants.push('OA');
    if (code === 'EM') codeVariants.push('EM'); // 欧盟

    // 策略1（最优）：直接用国家代码查索引
    for (const c of codeVariants) {
      const entry = checkboxMap.get(c);
      if (entry) {
        if (entry.cb.checked) return true; // 已经勾上
        return clickToCheck(entry.cb);
      }
    }

    // 策略2：遍历所有 checkbox，用代码前缀匹配标签文本
    const allCheckboxes = document.querySelectorAll('input[type="checkbox"]');
    for (const cb of allCheckboxes) {
      const label =
        cb.closest('label') ||
        (cb.id && document.querySelector(`label[for="${cb.id}"]`));
      const parent = cb.closest('li, div, span, td');
      const text = (label?.textContent || parent?.textContent || '').trim();

      for (const c of codeVariants) {
        if (text.match(new RegExp(`^${c}\\s*[-–—]`, 'i'))) {
          if (cb.checked) return true;
          return clickToCheck(cb);
        }
      }
    }

    return false;
  }
})();
