# 马德里商标助手 - Bug 记录 & 教训

## Bug #1：WIPO 页面自动勾选匹配错误（严重）

**发现时间：** 2026-03-11
**严重程度：** 🔴 严重 - 直接导致勾选错误国家
**状态：** 已修复

### 问题描述
用户输入 14 个国家，筛选出 12 个马德里成员国，但实际只正确勾选了部分，且有些勾错了国家。

### 根本原因
content.js 的匹配逻辑使用了**模糊文本匹配**（`includes`），在 WIPO 页面上产生了误匹配：

| 目标国家 | 目标代码 | 错误匹配到 | 原因 |
|---------|---------|-----------|------|
| 韩国 | KR - Republic of Korea | KP - Democratic People's Republic of Korea | "Korea" 先匹配到了 KP（字母排序靠前） |
| 澳大利亚 | AU - Australia | AT - Austria | "Austri" 部分匹配 |
| 其他 | — | 随机勾选 | 模糊匹配 `includes()` 导致误触 |

### 修复方案
重写 content.js，核心改动：

1. **先建索引再匹配**：扫描页面所有 checkbox，从标签文本 `XX - Country Name` 提取两字母代码，建立 `code → checkbox` 的 Map
2. **用国家代码精确匹配**：`KR` 就直接查 Map 找 `KR`，不再模糊搜索 "Korea"
3. **处理特殊代码映射**：英国在 WIPO 上是 `GB`（不是 `UK`），OAPI 是 `OA`
4. **去掉危险的模糊策略**：删除了 `includes()` 全文搜索，改为只在代码匹配失败时用 `startsWith("XX - ")` 做二次确认

### 教训
> **永远不要用模糊匹配操作用户的页面。** 在自动化操作中，宁可漏选也不能错选。应该先理解目标页面的数据格式（这里是 `XX - Name`），然后用最精确的方式匹配。
>
> 最初没有看到 WIPO 页面的真实结构就写了通用匹配逻辑，这是错误的。**应该先确认页面结构，再写匹配代码。**

---

## Bug #2：勾选过程无等待提示

**发现时间：** 2026-03-11
**严重程度：** 🟡 体验问题
**状态：** 已修复

### 问题描述
点击"自动勾选"按钮后，没有明显的加载/等待状态，用户不知道是否在工作。勾选完成后也没有提醒用户去检查结果。

### 修复方案
1. 点击后按钮变为 `⏳ 正在勾选...请等待` 并禁用
2. 显示状态提示 "正在自动勾选 X 个国家，请勿关闭此弹窗..."
3. 完成后显示结果 + **"请切到 WIPO 页面核对勾选结果"**
4. 勾选结果提示不自动消失，确保用户看到
5. 每次勾选间隔 50ms，给页面响应时间

### 教训
> **自动化操作必须有明确的状态反馈和完成后的核对提醒。** 尤其是操作别人网站的场景，用户无法直接看到操作过程，必须告诉他们"做完了，去检查一下"。

---

## Bug #3：WIPO 链接地址错误

**发现时间：** 2026-03-11
**严重程度：** 🟡 功能问题
**状态：** 已修复

### 问题描述
扩展中的 WIPO 链接指向旧地址，正确地址是 `https://madrid.wipo.int/feecalcapp/`

### 教训
> 链接地址要跟用户确认，不要自己猜。

---

## Bug #4：自动勾选有时要点好几次才成功（严重）

**发现时间：** 2026-05-06
**严重程度：** 🔴 严重 - 客户反馈，影响日常使用
**状态：** 已修复（v1.2.1）

### 问题描述
客户反馈点"自动勾选"按钮有时一次成功，有时只勾上一部分，需要再点几次才能全部勾上。越用越不稳定。

### 根本原因
`content.js` 被注入了多次，导致同一个 `chrome.runtime.onMessage` 监听器被注册了多份，多个 handler 并行处理同一条 sendMessage：

1. `manifest.json` 的 `content_scripts` 在 WIPO 页面加载时自动注入一次 → 注册 listener #1
2. `popup.js` 每次点按钮都调 `chrome.scripting.executeScript({files: ['content.js']})`，在同一个 isolated world 里再跑一遍 content.js → 注册 listener #2、#3、#4...

每次发 `sendMessage` 时所有 listener 都触发，多个 `selectCountriesAsync` 并行运行，争抢同一批 checkbox：

- handler A 读到 `cb.checked == false` → `cb.click()` → checkbox 被勾上
- handler B 同时读到 `cb.checked == false`（A 还没提交）→ `cb.click()` → checkbox 又被取消勾选

最终 checkbox 状态不可预测，但 handler 都返回 "success: true"。重开 popup 或多次点按钮只会让 listener 数量越攒越多，问题越严重。

### 附带问题
- WIPO 用 PrimeFaces 框架，原生 input checkbox 常被隐藏，真正的 click 监听器挂在 label 或 `.ui-chkbox-box` 上。直接 `cb.click()` 在隐藏 input 上会让框架视觉/内部状态不同步。
- 用户在页面刚打开就点扩展时，国家 checkbox 还没全部渲染出来。

### 修复方案（v1.2.1）
1. **幂等守卫**：content.js 用 IIFE + `window.__MADRID_HELPER_INSTALLED__` 标志位包裹，重复注入直接 return，listener 只注册一次
2. **`waitForCheckboxes()`**：开始勾选前先轮询，等到至少 50 个 checkbox 渲染好（最多等 3 秒）
3. **`clickToCheck()`**：优先点 label，再退化到 PrimeFaces `.ui-chkbox-box`，最后才点 input。每步都用 `cb.checked` 验证是否真的勾上了

### 教训
> **Chrome 扩展的 content_scripts manifest 自动注入 + 动态 executeScript 同时存在时，必须做幂等保护。** 否则每开一次 popup 就多一个监听器，并发问题会随使用次数线性恶化。
>
> **操作第三方页面时，优先点 label 而非 input。** 原生 label-input 关联会触发框架的所有 click 监听器，比直接戳隐藏的 input 健壮得多。

---

## 开发原则备忘

1. **精确优先**：自动化操作（点击、勾选、填写）必须用精确匹配，绝不用模糊匹配
2. **先看结构**：操作第三方页面前，必须先确认页面 DOM 结构和数据格式
3. **状态反馈**：任何耗时操作都要有加载状态 + 完成提醒 + 错误处理
4. **核对提醒**：自动操作完成后，必须提醒用户检查结果
5. **交付前测试**：改动后要用真实数据在真实页面上测试，不能只看代码逻辑
6. **宁缺毋滥**：宁可报告"未找到某国家"，也不能勾错国家
