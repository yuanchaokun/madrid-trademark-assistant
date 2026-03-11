// ==================== Content Script ====================
// 注入到 WIPO 页面，接收扩展消息，自动勾选国家

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'selectCountries') {
    const result = selectCountries(message.countries);
    sendResponse(result);
  } else if (message.action === 'exportPageData') {
    const result = exportPageData();
    sendResponse(result);
  }
  return true; // 保持消息通道打开
});

// ==================== 导出页面数据 ====================
function exportPageData() {
  try {
    const data = {};

    // 1. 申请类型（下拉菜单）
    const typeSelect = document.querySelector('select[id*="transaction"], select[id*="type"], .ui-selectonemenu-label');
    if (typeSelect) {
      data.transactionType = typeSelect.textContent?.trim() || typeSelect.value || '';
    }

    // 2. 已选国家（勾选的checkbox）
    const selectedCountries = [];
    const checkboxes = document.querySelectorAll('input[type="checkbox"]:checked');
    checkboxes.forEach(cb => {
      const label = cb.closest('label') || (cb.id && document.querySelector(`label[for="${cb.id}"]`));
      const parent = cb.closest('li, div, td, span');
      const name = label?.textContent?.trim() || parent?.textContent?.trim() || cb.value || '';
      if (name && name.length < 100) selectedCountries.push(name);
    });
    data.selectedCountries = selectedCountries;

    // 3. 也尝试从 .cp-container 和 .designationCell 获取选中的国家
    if (selectedCountries.length === 0) {
      document.querySelectorAll('.designationCell input:checked, .cp-group input:checked').forEach(cb => {
        const container = cb.closest('.designationCell, .cp-group, td, li');
        if (container) {
          const name = container.textContent.trim();
          if (name && name.length < 100) selectedCountries.push(name);
        }
      });
      data.selectedCountries = selectedCountries;
    }

    // 4. 费用表格
    const fees = [];
    document.querySelectorAll('.b-table-fees tr, table[class*="fee"] tr, table tr').forEach(tr => {
      const cells = tr.querySelectorAll('td, th');
      if (cells.length >= 2) {
        const label = cells[0].textContent.trim();
        const amount = cells[cells.length - 1].textContent.trim();
        // 只保留包含数字（费用）的行
        if (amount && /[\d,.]/.test(amount) && label) {
          fees.push({ label, amount });
        }
      }
    });
    data.fees = fees;

    // 5. 总费用
    const totalEl = document.querySelector(
      '[class*="total"], [class*="Total"], strong:last-of-type, .b-table-fees tr:last-child td:last-child'
    );
    if (totalEl) {
      const totalText = totalEl.textContent.trim();
      if (/[\d,.]/.test(totalText)) data.totalFee = totalText;
    }

    // 6. 类别数
    const classInput = document.querySelector(
      'input[type="number"], input[id*="class"], .ui-spinner-input'
    );
    if (classInput) data.classes = classInput.value;

    // 7. 来源国
    const originEl = document.querySelector(
      'select[id*="origin"], [id*="office"] .ui-selectonemenu-label'
    );
    if (originEl) data.originCountry = originEl.textContent?.trim() || originEl.value || '';

    // 8. 原始页面文本（主要内容区域）
    const mainContent = document.querySelector('main, [role="main"], .content, #content, form');
    if (mainContent) {
      // 取关键文本，限制长度
      data.rawText = mainContent.innerText.substring(0, 3000);
    }

    return { success: true, data };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function selectCountries(countries) {
  let found = 0;
  const notFound = [];

  for (const country of countries) {
    const success = trySelectCountry(country);
    if (success) {
      found++;
    } else {
      notFound.push(country.zh);
    }
  }

  return { success: true, found, notFound, total: countries.length };
}

function trySelectCountry(country) {
  // 准备所有可能的匹配文本（英文名、WIPO名、国家代码）
  const searchTexts = [
    country.wipoName,
    country.en,
    country.code,
    // 一些常见变体
    country.wipoName?.replace(/\(.*\)/, '').trim(),
    country.en?.replace(/\(.*\)/, '').trim(),
  ].filter(Boolean);

  // ============ 策略1：查找 checkbox 元素 ============
  const checkboxes = document.querySelectorAll('input[type="checkbox"]');
  for (const cb of checkboxes) {
    // 检查 checkbox 自身属性
    const attrs = [cb.value, cb.name, cb.id, cb.getAttribute('data-code'),
                   cb.getAttribute('data-country'), cb.getAttribute('data-value')].filter(Boolean);

    for (const attr of attrs) {
      if (attr.toUpperCase() === country.code.toUpperCase()) {
        if (!cb.checked) cb.click();
        return true;
      }
    }

    // 检查 checkbox 关联的 label 文字
    const label = cb.closest('label') ||
                  (cb.id && document.querySelector(`label[for="${cb.id}"]`));
    if (label) {
      const labelText = label.textContent.trim().toLowerCase();
      for (const text of searchTexts) {
        if (labelText.includes(text.toLowerCase()) || text.toLowerCase().includes(labelText)) {
          if (!cb.checked) cb.click();
          return true;
        }
      }
    }

    // 检查 checkbox 父容器中的文字
    const parent = cb.closest('li, div, span, tr');
    if (parent) {
      const parentText = parent.textContent.trim().toLowerCase();
      for (const text of searchTexts) {
        if (parentText.includes(text.toLowerCase())) {
          if (!cb.checked) cb.click();
          return true;
        }
      }
    }
  }

  // ============ 策略2：查找可点击的列表项/按钮 ============
  const clickables = document.querySelectorAll(
    'li[class*="country"], li[class*="item"], li[class*="option"], ' +
    'div[class*="country"], div[class*="item"], div[class*="option"], ' +
    'span[class*="country"], span[class*="chip"], ' +
    'button[class*="country"], a[class*="country"], ' +
    '[role="option"], [role="checkbox"], [role="listitem"], ' +
    '.mat-option, .ant-select-item, .v-list-item, ' +
    'mat-option, mat-list-item, mat-checkbox, ' +
    '.b-input__checkbox-item, [class*="checkbox-item"]'
  );

  for (const el of clickables) {
    const elText = el.textContent.trim().toLowerCase();
    const elAttrs = [el.getAttribute('data-value'), el.getAttribute('data-code'),
                     el.getAttribute('value'), el.id].filter(Boolean);

    // 检查属性匹配
    for (const attr of elAttrs) {
      if (attr.toUpperCase() === country.code.toUpperCase()) {
        el.click();
        return true;
      }
    }

    // 检查文字匹配
    for (const text of searchTexts) {
      if (elText.includes(text.toLowerCase())) {
        // 确保不是已选中状态
        const isSelected = el.classList.contains('selected') ||
                          el.classList.contains('active') ||
                          el.classList.contains('checked') ||
                          el.getAttribute('aria-selected') === 'true' ||
                          el.getAttribute('aria-checked') === 'true';
        if (!isSelected) el.click();
        return true;
      }
    }
  }

  // ============ 策略3：全页面文字搜索 ============
  const allElements = document.querySelectorAll('label, span, div, li, a, td, p, button');
  for (const el of allElements) {
    // 只看直接文本，避免匹配到嵌套内容
    const directText = getDirectText(el).trim().toLowerCase();
    if (!directText) continue;

    for (const text of searchTexts) {
      const searchLower = text.toLowerCase();
      // 要求比较精确的匹配，避免误点
      if (directText === searchLower ||
          directText.startsWith(searchLower + ' ') ||
          directText.endsWith(' ' + searchLower) ||
          directText.includes('(' + country.code.toLowerCase() + ')') ||
          directText.includes(country.code.toLowerCase() + ' -')) {

        // 寻找可点击元素
        const clickTarget = el.querySelector('input[type="checkbox"]') ||
                           el.closest('[role="checkbox"]') ||
                           el.closest('[role="option"]') ||
                           el;
        clickTarget.click();
        return true;
      }
    }
  }

  // ============ 策略4：通过搜索框输入 ============
  const searchInput = document.querySelector(
    'input[type="search"], ' +
    'input[placeholder*="search" i], input[placeholder*="filter" i], ' +
    'input[placeholder*="Search" i], input[placeholder*="Find" i], ' +
    'input[placeholder*="Type" i], input[aria-label*="search" i], ' +
    'input[aria-label*="filter" i], input[class*="search"], ' +
    '.search-input input, [class*="search-box"] input'
  );

  if (searchInput) {
    // 在搜索框中输入国家名，触发搜索
    const searchText = country.wipoName || country.en;
    searchInput.value = searchText;
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    searchInput.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));

    // 等一下搜索结果出来再点击
    return new Promise(resolve => {
      setTimeout(() => {
        // 重新查找匹配的可点击元素
        const resultItems = document.querySelectorAll(
          '[class*="result"] li, [class*="dropdown"] li, [class*="option"], ' +
          '[class*="suggestion"], [role="option"], .mat-option'
        );
        for (const item of resultItems) {
          if (item.textContent.toLowerCase().includes(searchText.toLowerCase())) {
            item.click();
            resolve(true);
            return;
          }
        }
        resolve(false);
      }, 500);
    });
  }

  return false;
}

// 获取元素的直接文本（不包含子元素文本）
function getDirectText(el) {
  let text = '';
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent;
    }
  }
  return text || el.textContent;
}
