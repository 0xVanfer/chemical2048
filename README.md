# CHO-2048 · (CH2O)x 合成游戏

棋盘上只生成 C、H、O 三种单原子，每次滑动把同一行或同一列上的一段相邻方块按原子守恒合成一个新物质：产物是这一整段的原子之和，中途的组成不必成立。

开局停在主页，先给有限玩法、后给无尽玩法。无尽玩法的原子不断出现、阶梯没有深度上限，长期目标是合成 (CH2O)x 家族的分子；有限玩法只发一份固定原料，要求合成出指定的那一级糖，方块过期消失会带走它的原子，所以越省越容易通关。二十个有限关卡在目标深度、原料倍数、无结构物质的倒计时档位与可合成性四项上各不相同，从几步就能收的 C2H4O2 一直排到要把 84 个原子塞进一个方块的 C21H42O21；每一关都是靠脚本玩家在真实引擎上试玩出来并打了难度分的，方法与记录见 `docs/levels.md`。

合成判定、物质、状态与显示方式都由一份可配置、可分享的配置决定，有限关卡也只是带原料与目标的配置。

玩法规则、配置格式与实现结构记录在 `docs/` 下；排行榜的口径、上传与身份（以及服务端证明不了什么）记在 `docs/leaderboard.md`。

## 依赖

除了 Node.js 与浏览器，没有其他依赖。

- Node.js 20 或更高版本，用于内置测试运行器与静态服务。
- 任意现代浏览器，用于游戏界面。
- 浏览器机械测试需要 Chrome for Testing 的独立 headless shell，用 `scripts/install-headless-browser.sh` 安装到 `~/.workbuddy/tools/` 下；不装也能运行游戏与全部 Node 测试，只是跑不了浏览器检查。
- 源码是原生 ES Module，没有构建步骤，也没有第三方包。
- 部署到 Cloudflare 时用 `npx` 按 `.env` 拉取 wrangler，因此 wrangler 同样不是项目依赖，没有进 `package.json`。

## 运行

```
./run.sh
```

`run.sh` 依次执行环境检查、依赖检查、配置检查，然后启动前端服务。可用参数：

- `--with-tests` 启动前先跑完整测试。
- `--ai` 使用 `.env` 中的 AI 专用端口启动。

单独执行某一环节：

```
bash scripts/check-env.sh         # 环境检查
bash scripts/check-deps.sh        # 依赖检查
bash scripts/check-config.sh      # 配置检查
bash scripts/test.sh [unit|flow]  # 单元测试与全流程测试
bash scripts/install-headless-browser.sh # 安装独立无头浏览器（浏览器检查需要，只需一次）
bash scripts/start-frontend.sh    # 开发者端口启动前端
bash scripts/start-frontend-ai.sh # AI 专用端口启动前端
bash scripts/stop-frontend.sh     # 按端口停止前端
bash scripts/d1-migrate.sh        # 应用排行榜数据库迁移（部署到 Cloudflare 后需要）
bash scripts/browser-check.sh     # 无头浏览器机械测试（无窗口）
bash scripts/level-lab.sh screen  # 关卡实验室：筛选候选关卡（只读项目，只写 docs/level-lab/）
bash scripts/check-published.sh <站点根地址>  # 校验已发布站点：文件一致性与模块图
bash scripts/version-assets.sh [--check]      # 重算引用地址的版本串（内容摘要），或只报告
```

端口来自 `.env`，默认开发者端口 37702，AI 专用端口 37712。

前端服务同时在同一个端口上提供排行榜接口：`/api` 交给 `worker/index.js`，存储换成内存实现，因此本地
可以完整试用榜单而不用数据库，重启服务后榜单清空。加 `--no-api` 可以关掉它，用来验证「没有服务端」时
的行为（榜单页仍然打得开，并说明读不到榜单）。

## 部署

项目部署为 Cloudflare 应用（Workers 静态资源形态）：发布目录就是仓库根，不该上传的内容由根目录的 `.assetsignore` 排除。

```
bash scripts/check-cloudflare.sh   # 部署配置检查（只读、不联网）
bash scripts/deploy-cloudflare.sh  # 部署到 Cloudflare
```

wrangler 版本与部署凭据都来自 `.env`；凭据留空时使用 `wrangler login` 已登录的账号。部署形态、配置项与排错入口见 `docs/cloudflare.md`。

## 目录

```
index.html      页面骨架，两个顶层视图的挂载点
404.html        未命中路径时返回的页面（自包含，不依赖界面模块）
wrangler.jsonc  Cloudflare 应用配置：应用名、发布目录、HTML 与未命中处理
.assetsignore   Cloudflare 上传排除清单，语法同 .gitignore
src/core        元素、元素计数式、物质库、直接合成判定、状态策略、配置注册表与哈希编码、排行榜口径
src/game        棋盘、滑动与合成解析、生成池、倒计时与有限玩法的原料记账
src/ui          界面层：主页、关卡页、棋盘渲染、信息区、排行榜页、设置页与各分区面板、通知栈
worker          排行榜服务：只接管 /api，页面、业务与两个存储实现（D1 与内存）
tests/unit      单元测试
tests/flow      全流程机械测试与前端流程测试
scripts         各环节脚本
docs            实现与格式说明
specs           项目规范（由项目维护者管理）
```
