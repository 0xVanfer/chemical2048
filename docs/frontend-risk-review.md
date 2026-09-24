# 前端风险审查

审查对象：`ch2o.vanfer.tech`（Cloudflare Workers 静态资源形态）与仓库 `src/ui`、`worker`。
审查日期：2026-09-24。对应提交：`a0f620f`（工作区干净，与 `origin/main` 一致）。

**本文档是审查当时的记录。审查指出的问题随后已逐项修复，对照见文末「四、修复记录」。**

结论分三段：先说已经确认没有问题的部分（避免重复排查），再说发现的隐患，最后是本次无法实测的项。

## 一、已确认没有问题的部分

| 项目 | 结论 | 依据 |
| --- | --- | --- |
| 线上敏感路径暴露 | 全部 404 | 实测 `/.env`、`/worker/index.js`、`/package.json`、`/AGENTS.md`、`/docs/cloudflare.md`、`/.git/config`、`/wrangler.jsonc` 七条路径均返回 404 页面；`.assetsignore` + `tests/unit/cloudflare.test.js`（仓库根每个顶层条目必须表态）守住 |
| XSS 注入点 | 未发现 | 全项目 `innerHTML` 只有两处：`src/ui/icons.js`（`GLYPHS[name] ?? ''` 常量表）与 `src/ui/dom.js` 的 `html` 选项（两个使用点都传内部常量 `HERO_MOLECULE` / `LOGO_MARK`）；界面文本一律走 `textContent` |
| 玩家可控文本 | 白名单严格 | 昵称 `src/core/leaderboard/token.js`：`/^[\p{Script=Han}A-Za-z0-9 _.-]+$/u`，2–12 字符；路由 `section` 只用于查表，回显走 `textContent` |
| SQL 注入 | 无 | `worker/store/d1.js` 的 `WHERE ${clauses.join(' AND ')}` 与 `IN (${placeholders})` 拼的都是固定模板，值全部 `.bind()` |
| 供应链 | 零依赖 | `package.json` 无 dependencies，源码即产物 |
| CSRF / 跨站读 | 无面 | `/api` 不设 CORS 头；写操作需要 `Authorization: Bearer`，令牌只在本机 localStorage |
| 身份令牌 | 设计合理 | 32 字节随机、服务端只存 SHA-256（`worker/http.js`），不进 URL 与日志 |
| 结果存储 | 约束正确 | 三张表的键都含 `config_id`，改关卡参数不会覆盖旧榜历史 |

## 二、隐患

按建议修复顺序排列。

### P1 · 版本查询串机制无守卫，且已经出现 5 处落后与 2 处重复模块实例

这是本次唯一一处「机制性」问题，其余都是单点。

**重复模块实例。** 浏览器按 URL（路径 + 查询串）区分模块，因此同一个文件被两种写法引用时会加载并执行两次：

| 文件 | URL 一 | URL 二 |
| --- | --- | --- |
| `src/ui/dialog.js` | `./dialog.js?v=20260923-2`（`app.js`、`hints.js`） | `../dialog.js`（`pages/play.js`、`panels/presets.js`） |
| `src/ui/level-catalog.js` | `./level-catalog.js?v=20260924-1`（`clear-report.js`、`round-rules.js`） | `../level-catalog.js`（`pages/home.js`、`pages/levels.js`） |

目前两者都没有模块级可变状态（dialog 的状态挂在 `#dialog-root` 的 DOM 上，level-catalog 全是纯函数），所以**没有可见故障**，代价只是多一次请求、多一份实例。风险在于：谁将来在其中任何一个模块里加模块级缓存、订阅或单例，就会得到两份互不相干的状态——这类 bug 极难定位。

**版本串落后。** 引用处的 `?v=` 早于被引用文件最后一次改动，共 5 处，全部由 `b224374`（09-24 12:44 那次全局审计）改动文件后忘记递增：

```
./dialog.js?v=20260923-2               （app.js 与 hints.js 各一处）→ dialog.js 已于 09-24 改
../board-view.js?v=20260921-1          （pages/play.js）             → board-view.js 已于 09-24 改
../panels/debug-panel.js?v=20260923-2  （pages/sections.js）         → 已于 09-24 改
../panels/substance-editor.js?v=20260921-1（pages/sections.js）      → 已于 09-24 改
```

线上实测：这两个旧串 URL 返回的**是当前内容**（`board-view.js?v=20260921-1` 里已无 `flashUntil`，`dialog.js?v=20260923-2` 里已有 `onKeydown`），说明当前没有新旧混用——Cloudflare 静态资源会 revalidate，旧副本不会被返回。

所以这是**隐患而不是现症**：一旦通道改成强缓存（或改用 WorkBuddy 应用发布那条按路径缓存的通道），这 5 条 URL 会立刻提供旧副本，而 `404.html` 的注释描述的正是「新旧文件混用导致入口脚本拒绝加载、页面空白」这个场景。

**守卫缺失。** 全项目只有 `tests/unit/index-html.test.js` 提到 `?v=`，它只校验 `index.html` 内部入口脚本与样式表两处一致。`tests/unit/module-link.test.js` 在校验导出前会 `split('?')[0]` 剥掉查询串，因此对重复 URL 完全无感。

**建议（三选一，按推荐度）：**

1. 把版本串换成内容摘要：写一个小脚本在提交前按文件内容重写这 11 处引用，机制上不可能落后。
2. 保留手工串，但补两条机械守卫：① 同一目标文件的所有引用必须使用完全相同的 specifier；② 引用处的 `?v=` 不得早于目标文件最后一次改动的提交（本次的 git 比对脚本就是现成实现）。
3. 若短期内不打算维护，直接删掉串：在本部署形态下它们几乎不起作用，留着只有维护成本与人为不一致。

### P2 · 榜单请求没有超时

`src/ui/leaderboard-client.js` 的 `request()` 直接 `fetch`，没有 `AbortController` 也没有超时。服务端连上却不返回时，榜单页会永远停在「正在读取榜单……」（`state.loading` 不再落地），「刷新」只是再发一次；离开对局时的上传（`app.js` 的 `void uploadResults()`）同样可能永久挂起（不阻塞界面，但 `pending` 标记会一直留着）。

建议：`AbortSignal.timeout(8000)`，超时文案并入现有的「连不上榜单服务」。

### P2 · 服务端内部错误原文回给前端

`worker/index.js` 的 500 分支返回 `榜单服务内部错误：${error.message}`，而榜单页把 `state.error` 直接渲染进错误块。D1 报错会带着表名与 SQL 片段出现在公开页面上（例如 `D1_ERROR: no such table: …`）。注释说明这是刻意为之（单人运营、便于排错），但公开站点上这属于信息泄漏，也把运维细节推给了玩家。

建议：对外统一文案，原文只进 `console.error`。

### P2 · 没有任何安全响应头

全项目搜不到 CSP、`X-Content-Type-Options`、`Referrer-Policy`、`X-Frame-Options`、`Permissions-Policy`、HSTS 的任何设置代码。Worker 只接管 `/api`，其余请求由 `ASSETS` 直出，静态资源路径上没有加头的位置。

影响：页面可被任意站点 iframe 嵌套（点击劫持）；缺 CSP 这道纵深防线。要强调的是**当前没有注入点**，所以这是「缺一道后手」而非可利用漏洞——但 localStorage 里的身份令牌等价于账号凭据（谁拿到就能以该名义上传成绩），这层后手值得有。

建议：把 `assets.run_worker_first` 改成 `true`（全部先过 Worker）后在 Worker 里给静态响应补头；或直接在 Cloudflare 控制台用 Response Header Transform 规则，不动代码。

### P2 · `/api` 没有速率限制，写入无门槛

- `POST /api/identity`：只要带一个格式合法的 64 位十六进制 token 就会创建一行 `subjects`（`worker/service/identity.js`），没有频率或总量限制。
- `GET /api/leaderboard`：`maxRows` 上限 10 万（`worker/service/settings.js`），单次 GET 可触发大查询。
- `settings` 表只有 `boardOpen` / `pageSize` / `maxRows`，没有限流项；`boardOpen=false` 是唯一的总闸。

影响：匿名可以批量制造 subject 行、放大 D1 读；最坏情况下被平台限流，正常玩家一起受影响。

建议：Cloudflare Rate Limiting 或 WAF 规则；榜单读加短 TTL 缓存（目前接口是 `no-store`，每次翻页都打数据库）。

### P3 · 配置 ID 解析没有输入长度上限

`src/core/config/codec.js` 的 `parseConfigId` / `hexToDigits` / `unpackDigits` 会对任意长度的十六进制串做 `BigInt('0x…')` 构造与逐位除法，`decodeConfig`（`src/core/config/hash.js:85`）是唯一入口且没有长度检查。粘贴一个超长 ID（所谓「试试我的配置」）会让主线程长时间阻塞、页面假死。

建议：在 `decodeConfig` 入口加长度上限（hex 段给到数千字符已是数量级冗余）并给出明确错误。

### P3 · 上传批次的隐性上限

`worker/service/progress.js` 的 `MAX_ITEMS_PER_UPLOAD = 100` 是整批 400 拒绝，而客户端每次都全量重传（`buildUploadPayload`）。当前最多 20 关 + 8 无尽 = 28 条，余量够；预设数量增到 100 以上时上传会永久失败，而页面上只会显示一行服务端错误。

建议：客户端分批发送，或在阈值附近提前暴露这个问题。

### P3 · 无障碍与细节

- `src/ui/dialog.js` 的对话框没有 `role="dialog"` / `aria-modal`，也没有焦点约束（Escape 已支持，关闭按钮有 `aria-label`）→ 键盘用户 Tab 会跑到背景内容里。
- `src/ui/app.js` 的全局 `error` / `unhandledrejection` 监听把 `event.error` 直接交给 toast，非 Error 的原因会显示成 `[object Object]`。
- `src/ui/dom.js` 的 `document.execCommand('copy')` 已废弃（仅作 Clipboard API 的兜底，可接受）。
- 没有 favicon，每次访问多一个 404 请求。

## 三、本次没能验证的项

- **线上响应头**：沙盒没有外网直连（`curl` 直连与走代理都超时），CSP、缓存策略、HSTS 这几项无法实测，上文相关判断均由代码推断得出。首页与若干源码文件是通过平台侧通道抓取确认可访问的。
- **无头浏览器视角的用户流程测试**：本次只做静态审查与线上抓取，没有跑 `scripts/browser-check.sh`。以上结论不替代浏览器检查。

## 四、修复记录（2026-09-24）

| 问题 | 处理方式 | 落点 |
| --- | --- | --- |
| P1 版本串机制无守卫、5 处落后、2 处重复实例 | 引用地址一律改为 `?v=<被引用文件内容的摘要>`；新增脚本重写与测试守卫（摘要一致、同一文件只用一个 URL、引用图无环）；`index.html` 的旧断言改为「必须带版本串」 | `scripts/asset-versions.mjs`、`scripts/version-assets.mjs`/`.sh`、`tests/unit/asset-version.test.js`、`index.html`、`docs/publishing.md` |
| P2 榜单请求没有超时 | 每个请求带 8 秒期限（可注入，便于测试），超时文案与「连不上」分开 | `src/ui/leaderboard-client.js` |
| P2 服务端内部错误原文回给前端 | 对外统一「榜单服务内部错误」，原文只进 `console.error` | `worker/index.js` |
| P2 没有任何安全响应头 | 新增 `worker/headers.js`；`run_worker_first` 扩到页面骨架（`/` 与 `/*.html`，刻意不用 `true`，否则每次模块访问都算一次 Worker 调用）；本地服务加同一份头，因此策略挡界面会在本地检查里先暴露 | `worker/headers.js`、`worker/index.js`、`wrangler.jsonc`、`scripts/serve.mjs` |
| P2 `/api` 无限速、写入无门槛 | `settings.maxSubjects`（默认 20000）在登记处执行；榜单读加 30 秒缓存且只缓存不带令牌的请求；平台侧限速的配置位置写进文档 | `worker/service/identity.js`、`worker/service/settings.js`、`worker/board-cache.js`、`docs/cloudflare.md` |
| P3 配置 ID 无长度上限 | 解码前先查长度，超长输入在任何运算之前被拒绝 | `src/core/config/codec.js`、`docs/config-format.md` |
| P3 上传批次隐性上限 | 上限提成两端共用的常量，客户端分批发送并合并每批结论 | `src/core/leaderboard/limits.js`、`src/ui/leaderboard-client.js`、`worker/service/progress.js` |
| P3 无障碍与细节 | 对话框补 `role`/`aria-modal`/`aria-labelledby`、焦点进入与归还、Tab 限在框内；任意抛出值折成可读文案；内联 data URI 图标消除 favicon 的 404 请求 | `src/ui/dialog.js`、`src/ui/notifications.js`、`index.html` |

审查中已确认没有问题的部分（线上暴露面、XSS 注入点、SQL、依赖、CSRF）没有改动，仍由原有测试守住。
