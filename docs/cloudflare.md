# Cloudflare 部署

项目以 Cloudflare 应用的形式部署。本文记录部署形态、涉及的文件、部署与校验方式，以及这个环节上容易踩空的地方。

## 部署形态

Cloudflare 把 Pages 的能力并入 Workers 之后的统一形态是「Workers 静态资源」：一次部署同时交付静态文件与（可选的）服务端脚本，两者作为同一个单元在全球网络上运行。项目用的就是这一形态。

明确它不是另外两种东西，因为三者的文件组织方式完全不同：

- 不是 Pages。没有 `functions/` 目录，也没有 `_routes.json`、`_headers`、`_redirects`。这些是 Pages 的目录约定，放在 Workers 上不会报错，只会静静地留在上传内容里什么都不做。路由与响应头的配置一律回到 `wrangler.jsonc`。
- 不是纯逻辑 Worker。项目没有服务端逻辑，`wrangler.jsonc` 因此不声明 `main`，Wrangler 部署的是一个只有静态资源的 Worker。将来需要服务端代码时，把它放在 `src/` 之外，再给 `main` 指向它即可。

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

发布内容是 `index.html`、`404.html` 与 `src/`。这份清单的唯一事实源是 `scripts/published-content.mjs`，线上校验与测试都从它取值。

## 涉及的文件

| 文件 | 职责 |
| --- | --- |
| `wrangler.jsonc` | 应用配置：应用名、运行时兼容日期、发布目录、HTML 与未命中处理 |
| `.assetsignore` | 上传排除清单，语法同 `.gitignore` |
| `404.html` | 未命中路径时返回的页面。刻意自包含、不引用 `src/ui`——它最常见的出现场合正是界面模块图断链的时候 |
| `scripts/published-content.mjs` | 发布内容清单，供部署检查、线上校验与测试共用 |
| `scripts/cloudflare-config.mjs` | 配置常量与解析器（JSONC、排除模式），供部署检查与测试共用 |
| `scripts/check-cloudflare.mjs` | 部署配置检查的实现 |
| `scripts/check-cloudflare.sh` | 部署配置检查的入口 |
| `scripts/deploy-cloudflare.sh` | 执行部署 |

## 部署

```
bash scripts/check-cloudflare.sh   # 部署配置检查
bash scripts/deploy-cloudflare.sh  # 部署
```

检查脚本只读、不联网，做三件事：核对 `wrangler.jsonc` 的字段与取值、确认仓库没有退回 Pages 的目录约定、遍历仓库根确认每个顶层条目要么是发布内容要么已被排除。新增顶层文件而忘了表态会让它失败——这是「忘记排除」与「已经发出去」之间唯一的拦截点。测试里有同一组不变量，会随每次测试运行重新验证。

部署脚本通过 `npx` 按 `.env` 中的 `CLOUDFLARE_WRANGLER` 拉取 wrangler，因此 wrangler 不属于项目依赖，也没有进 `package.json`（见 `scripts/check-deps.sh`：项目刻意不声明任何第三方依赖，包括 devDependencies）。凭据同样来自 `.env`：

- `CLOUDFLARE_ACCOUNT_ID` 与 `CLOUDFLARE_API_TOKEN` 都填好时以它们为准，适合无人值守的部署。
- 留空时使用 `wrangler login` 已保存的账号，适合本机手动部署。这两个键留空是合法状态，脚本不会为它们填充任何默认值。

## 与 WorkBuddy 发布通道的关系

`docs/publishing.md` 记录的是另一条通道（WorkBuddy 的应用发布）。两条通道互不影响，可以并存。Cloudflare 的部署是原子的：一次 `wrangler deploy` 之后，所有节点提供的是同一份新版本，不存在新旧文件混用的时段，因此入口与样式表上的 `?v=` 版本查询串在 Cloudflare 上并不需要——它保留下来只是因为它在另一条通道上仍然有用。

## 排查入口

- 部署后某个路径返回 404，但它确实在仓库里：先确认它没被 `.assetsignore` 排除。排除清单是黑名单，很容易验证过头。
- 新增了顶层文件后检查失败：这是预期行为，在 `.assetsignore` 里为它表态，或在 `scripts/published-content.mjs` 里把它列为发布内容。
- 部署成功但线上仍是旧内容：确认部署是否真的成功（Wrangler 会打印版本号），并检查浏览器或中间层缓存。Cloudflare 的静态资源默认被缓存，`assets` 的版本切换对缓存键是有效的，一般不需要手动清缓存。
- 静态资源被返回成下载而不是渲染：检查 `wrangler.jsonc` 的 `html_handling` 取值是否被改成了 `none`。
