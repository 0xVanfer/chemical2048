# Cloudflare 部署

项目以 Cloudflare 应用的形式部署。本文记录部署形态、涉及的文件、部署与校验方式，以及这个环节上容易踩空的地方。

## 部署形态

Cloudflare 把 Pages 的能力并入 Workers 之后的统一形态是「Workers 静态资源」：一次部署同时交付静态文件与（可选的）服务端脚本，两者作为同一个单元在全球网络上运行。项目用的就是这一形态。

明确它不是另外两种东西，因为三者的文件组织方式完全不同：

- 不是 Pages。没有 `functions/` 目录，也没有 `_routes.json`、`_headers`、`_redirects`。这些是 Pages 的目录约定，放在 Workers 上不会报错，只会静静地留在上传内容里什么都不做。路由与响应头一律回到 `wrangler.jsonc` 与 Worker 代码。
- 不是纯逻辑 Worker。服务端代码只有排行榜与页面响应头，放在 `worker/`，`wrangler.jsonc` 的 `main` 指向它，`assets.run_worker_first` 让 `/api/*` 与页面骨架（`/` 与 `/*.html`）先交给它；不属于这两类的请求由它交回静态资源，因此 404 页照旧生效。没有 D1 绑定时榜单接口返回 503，游戏本身完全不受影响。

`run_worker_first` 列的是具体路径而不是 `true`：模块与样式每次访问要取几十个，让它们也经过 Worker 等于把静态访问量按请求数计费，而文档级的策略对模块没有意义（见下一节）。未命中路径的 404 响应仍由静态资源直出，因此不带文档头——那是一页无脚本、无表单的静态说明。

### 资源绑定必须显式声明

`assets.binding` 写的是 `ASSETS`，它决定 Worker 里有没有 `env.ASSETS`，而「把文档交回静态资源」这件事只有这个绑定能做：文档已经由 `run_worker_first` 路由到 Worker，静态资源处理器根本看不到它们。

它在 Wrangler 那里是**可选**字段，这正是它必须写出来的原因：`wrangler dev` 会自己注入这个绑定，线上部署不会。少了它，本地开发与全部本地检查都正常，线上则表现为**整站不可访问**——每个文档请求都落到 Worker 的兜底分支上，首页、`index.html`、`404.html` 一起返回 503（早期版本返回的是「未知的接口」404，把服务端故障描述成了页面不存在）。2026-09-24 的部署上真实发生过一次，起因是把页面骨架加进 `run_worker_first` 的那次改动。

这类故障的守卫放在配置检查里而不是运行期：本地服务（`scripts/serve.mjs`）自己读文件、从不经过 Worker 的资源分支，浏览器检查因此看不到它。`scripts/cloudflare-config.mjs` 的 `workerServesDocuments` 判断「配置是否让 Worker 负责文档」，`scripts/check-cloudflare.mjs` 与 `tests/unit/cloudflare.test.js` 在判定为真时要求 `assets.binding` 必须是 `ASSETS`。

## 安全响应头

页面响应带 `Content-Security-Policy`、`X-Content-Type-Options`、`Referrer-Policy`、`Permissions-Policy`、`Strict-Transport-Security` 与 `X-Frame-Options`，由 `worker/headers.js` 统一设置，只加在文档上；模块与样式只带 `nosniff`。

策略能取得这么严，是因为站点自包含：脚本与样式全部同源，没有内联脚本、没有表单、没有第三方请求、没有框架。两条头值得说明用途：

- `frame-ancestors 'none'`（含给老浏览器的 `X-Frame-Options: DENY`）禁止任何站点把游戏嵌进 iframe，否则棋盘上的一次点击可以被挪到别处。
- `Content-Security-Policy` 是界面之外的第二道防线：本机 localStorage 里的身份令牌等价于账号（谁拿到就能以该名义上传），策略是「将来某次改动不小心构造出 HTML」与那个令牌之间的一层拦截。

本地开发服务（`scripts/serve.mjs`）用同一个模块加同一份头，所以策略一旦挡住界面，会在本地的浏览器检查里先暴露，而不是在线上。

## 成本保护

榜单是唯一面向匿名调用者的写入点与放大点。三处限制分别在服务端设置表与代码里，不需要额外基础设施：

| 限制 | 位置 | 默认 | 说明 |
| --- | --- | --- | --- |
| 身份数量上限 | `settings` 表的 `maxSubjects` | 20000 | 登记是匿名调用者唯一能凭空创建的行；到上限后新的身份被拒，已有身份不受影响 |
| 单批成绩条数 | `src/core/leaderboard/limits.js` | 100 | 客户端按同一常量分批发送，服务端对超出的批次整体拒绝 |
| 榜单读缓存 | `worker/board-cache.js` | 30 秒 | 只缓存不带身份令牌的请求；带令牌的应答含自己的名次，永不共享 |

平台侧的速率限制不在仓库里：它属于 Cloudflare 账号配置（WAF → Rate limiting rules），建议对 `/api/*` 配一条。`settings` 表的 `boardOpen` 是运营者随时可用的总闸，置 `false` 后榜单接口返回 403。

## 发布目录就是仓库根

项目没有构建步骤，源码即产物，因此 `assets.directory` 指向 `./`，仓库根同时是站点根。

这带来一个必须正视的后果：**凡是没被排除的顶层条目都会成为公开内容**。配置里没有任何「只发布这些」的白名单，只有 `.assetsignore` 这份黑名单。它一旦漏写，泄露是静默的——部署照样成功。

`.assetsignore` 的语法与 `.gitignore` 相同，作用范围是资产目录根部，也就是仓库根：

```
.env          # 凭据，绝不能上传
docs          # 项目文档
scripts       # 开发期脚本
...
```

发布内容是 `index.html`、`404.html` 与 `src/`。这份清单的唯一事实源是 `scripts/published-content.mjs`，线上校验与测试都从它取值。`worker/` 被 `.assetsignore` 排除：它由 wrangler 按 `main` 打包成 Worker 代码，不作为静态文件公开。

## 涉及的文件

| 文件 | 职责 |
| --- | --- |
| `wrangler.jsonc` | 应用配置：应用名、运行时兼容日期、发布目录、静态资源绑定、HTML 与未命中处理、服务端入口、先交给 Worker 的路径、D1 绑定 |
| `worker/` | 排行榜服务：入口、业务与两个存储实现 |
| `worker/headers.js` | 文档响应的安全头（唯一出处，本地服务也用它） |
| `worker/board-cache.js` | 榜单读的短时缓存与缓存键 |
| `worker/migrations/` | 数据库表结构，一条改动一个迁移文件 |
| `scripts/d1-migrate.sh` | 应用迁移（默认远程库，`--local` 用于本地库） |
| `.assetsignore` | 上传排除清单，语法同 `.gitignore` |
| `404.html` | 未命中路径时返回的页面。刻意自包含、不引用 `src/ui`——它最常见的出现场合正是界面模块图断链的时候 |
| `scripts/published-content.mjs` | 发布内容清单，供部署检查、线上校验与测试共用 |
| `scripts/cloudflare-config.mjs` | 配置常量与解析器（JSONC、排除模式），供部署检查与测试共用 |
| `scripts/check-cloudflare.mjs` | 部署配置检查的实现 |
| `scripts/check-cloudflare.sh` | 部署配置检查的入口 |
| `scripts/deploy-cloudflare.sh` | 执行部署 |
| `package.json` 的 `build` 脚本 | GitHub 自动部署时构建步的入口：同样只做发布内容体检，不产出文件 |

## 部署

```
bash scripts/check-cloudflare.sh            # 部署配置检查
bash scripts/d1-migrate.sh                  # 应用排行榜数据库迁移
bash scripts/deploy-cloudflare.sh           # 部署
```

排行榜需要一次性的资源准备：先 `npx wrangler d1 create chemical2048-leaderboard` 创建数据库，把它返回
的 id 填进 `wrangler.jsonc` 的 `database_id`，再应用迁移。当前账号（vanfer）的库已经创建并填好，换账号
或换库时按同样的两步重做：写成仓库里的一项，是因为绑定缺失的部署会**照常成功**——服务端拿不到对象，
接口才开始报数据库错误，那时才发现比部署前就拦住要贵得多。配置检查会在 `database_id` 留空时提示。

`migrations_dir` 也必须写：wrangler 默认去仓库根的 `migrations/` 找迁移，而本项目的迁移与服务端代码
放在 `worker/migrations/`。少了这一项，`d1 migrations apply` 会报「No migrations present」并且**一个表
都不建**，数据库于是建好了却是空的：接口返回的是 `no such table: settings` 这样的 SQL 错误，而不是
「这一榜还没有成绩」。这两件事都在 2026-09-24 的线上部署上真实发生过一次。

检查脚本只读、不联网，做三件事：核对 `wrangler.jsonc` 的字段与取值、确认仓库没有退回 Pages 的目录约定、遍历仓库根确认每个顶层条目要么是发布内容要么已被排除。新增顶层文件而忘了表态会让它失败——这是「忘记排除」与「已经发出去」之间唯一的拦截点。测试里有同一组不变量，会随每次测试运行重新验证。

部署脚本通过 `npx` 按 `.env` 中的 `CLOUDFLARE_WRANGLER` 拉取 wrangler，因此 wrangler 不属于项目依赖，也没有进 `package.json`（见 `scripts/check-deps.sh`：项目刻意不声明任何第三方依赖，包括 devDependencies）。凭据同样来自 `.env`：

- `CLOUDFLARE_ACCOUNT_ID` 与 `CLOUDFLARE_API_TOKEN` 都填好时以它们为准，适合无人值守的部署。
- 留空时使用 `wrangler login` 已保存的账号，适合本机手动部署。这两个键留空是合法状态，脚本不会为它们填充任何默认值。

## GitHub 自动部署（Workers Builds）

把仓库连到 Cloudflare 的 Workers Builds 之后，每次推送由 Cloudflare 跑两步：构建命令（可选）与部署命令。

本项目**没有构建步骤**，源码就是产物，所以构建命令留空是正确配置。Cloudflare 默认会根据 `package.json` 生成 `pnpm run build` 之类的构建命令；为了让这个默认值也能跑通，`package.json` 提供了 `build` 脚本——它不产出任何文件，而是把「即将上传的内容」体检一遍（`scripts/check-cloudflare.mjs`：配置取值、发布内容是否齐备、仓库根每个顶层条目是否都已表态）。于是无论构建命令填哪一种，构建步都不会因为缺少脚本而失败，而上传的内容也多了一道拦截。

| 设置项 | 取值 | 说明 |
| --- | --- | --- |
| Root directory | 留空 | 仓库根同时是站点根与 Wrangler 配置所在处 |
| Build command | 留空，或 `pnpm run build` | 没有构建步骤；填了也只是跑一遍发布内容体检 |
| Deploy command | `npx wrangler deploy`（默认值） | 与本机 `scripts/deploy-cloudflare.sh` 等价，同为 Workers 静态资源形态 |
| Non-production branch deploy command | `npx wrangler versions upload`（默认值） | 非生产分支只上传版本，不切换线上 |

几点与手动部署不同的地方：

- 凭据不来自 `.env`（它在版本库里不存在，也不该存在）：账号与 API Token 由 Cloudflare 自动生成并注入构建环境。本机手动部署仍然走 `scripts/deploy-cloudflare.sh` 读取 `.env` 的路径。
- wrangler 版本不需要进 `package.json`：`npx wrangler deploy` 会在构建时按需拉取，与本机 `.env` 里 `CLOUDFLARE_WRANGLER=wrangler@latest` 是同一个包。项目刻意不声明任何第三方依赖（见 `scripts/check-deps.sh`），这条约定在流水线上同样成立。
- Workers Builds **不读取** `wrangler.jsonc` 里的 Custom Builds 配置，构建与部署命令只在「Worker → Settings → Builds」里设置。
- 流水线只做发布体检，不跑测试（`scripts/test.sh` 仍由本地或 AI 侧执行）。要让每次部署都被全量测试拦住，把构建命令改成 `pnpm run build && node --test tests/unit/*.test.js tests/flow/*.test.js` 即可。

## 与 WorkBuddy 发布通道的关系

`docs/publishing.md` 记录的是另一条通道（WorkBuddy 的应用发布）。两条通道互不影响，可以并存。Cloudflare 的部署是原子的：一次 `wrangler deploy` 之后，所有节点提供的是同一份新版本，不存在新旧文件混用的时段，因此引用地址上的 `?v=` 查询串在 Cloudflare 上并不需要——它保留下来是因为它在另一条通道上仍然有用，而它的值现在是文件内容的摘要（见 `docs/publishing.md`）。

## 排查入口

- 部署后某个路径返回 404，但它确实在仓库里：先确认它没被 `.assetsignore` 排除。排除清单是黑名单，很容易验证过头。
- 首页与所有 HTML 路径返回 503「静态资源绑定缺失，页面无法返回」（早期版本是 `{"error":"未知的接口"}` 的 404），而 `/src/` 下的模块与样式照常 200：部署少了静态资源绑定。`wrangler.jsonc` 的 `assets.binding` 必须是 `ASSETS`，补上后重新部署即可。这是 `wrangler dev` 会自动注入、线上不会的一处差异，只会在线上暴露，见「资源绑定必须显式声明」。
- 新增了顶层文件后检查失败：这是预期行为，在 `.assetsignore` 里为它表态，或在 `scripts/published-content.mjs` 里把它列为发布内容。
- 部署成功但线上仍是旧内容：确认部署是否真的成功（Wrangler 会打印版本号），并检查浏览器或中间层缓存。Cloudflare 的静态资源默认被缓存，`assets` 的版本切换对缓存键是有效的，一般不需要手动清缓存。
- 静态资源被返回成下载而不是渲染：检查 `wrangler.jsonc` 的 `html_handling` 取值是否被改成了 `none`。
- 页面空白、控制台报 CSP 违规：`worker/headers.js` 的策略漏了界面实际要用的能力（新增图片、字体或外部请求时最容易发生）。改动后本地跑一次 `bash scripts/browser-check.sh` 就能复现。
- 榜单接口报 `D1_ERROR: no such table: …`：数据库存在但迁移没有落到它上面。先确认 `wrangler.jsonc` 的
  `migrations_dir` 指向 `worker/migrations`（默认值指向仓库根的 `migrations/`，那里什么都没有），再用
  `bash scripts/d1-migrate.sh` 重跑一次；`npx wrangler d1 list` 的 `num_tables` 为 0 就是这一条。
- 榜单接口报「榜单身份数量已达上限」：`settings` 表的 `maxSubjects` 到了。这是有意的成本保护，上调该值即恢复。
- 构建失败并提示 `Missing script: build`：构建命令指向了 `package.json` 里不存在的脚本。本项目保留 `build` 脚本就是为了让默认值可用，被删掉时按上面的取值表填回去，或直接把构建命令留空。
