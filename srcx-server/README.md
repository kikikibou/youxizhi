# 「双人成行」房间服务器

Cloudflare Worker + Durable Object，一个房间一个 Durable Object。跑的是和单机模式同一份规则引擎（`src/srcx/engine/`），规则只在引擎里。规格见 `docs/shuangrenchengxing-spec.md`，方案见 `docs/shuangrenchengxing-plan.md`。

## 结构

| 文件 | 作用 |
|---|---|
| `src/index.ts` | 入口：`POST /api/rooms` 建房（按 `ROOM_LOCATION` 指定房间建在哪个地区），`/api/rooms/{id}/ws` 转给房间，`/api/health` |
| `src/room.ts` | 房间：口令、座位绑定、操作权；跑引擎、落盘、写日志（SQLite）、按 `nextDeadline` 设闹钟、按角色推送 |
| `../src/srcx/shared/protocol.ts` | 各端和服务器之间的消息格式 |
| `../src/srcx/transport/remote.ts` | 浏览器这一端：自动重连、心跳、时钟校准；主控台的 `RemoteHost`、大屏的 `subscribeRemote` |
| `scripts/deploy.mjs` | 打包测试版页面 + 部署 |
| `test/flow.mjs` | 端到端测试：真的建房、连 WebSocket，走一遍主要流程（30 项） |

## 本机开发

```bash
# 起本机服务器（也可以用 .claude/launch.json 里的 srcx-server）
node --dns-result-order=ipv4first game/server/node_modules/wrangler/bin/wrangler.js dev -c srcx-server/wrangler.jsonc --ip 127.0.0.1 --port 18790
# 另开一个终端跑端到端测试
node srcx-server/test/flow.mjs http://127.0.0.1:18790
```

本机开发时，页面（`npm run dev` 起的 Vite）会自动连 `127.0.0.1:18790`（见 `remote.ts` 的 `apiBase`；端口放在 15000 以上，是因为这台电脑的系统临时端口范围是 1024–15000，代理软件随时可能占掉 8790 这类端口）。网址后面加 `?api=https://srcx.yxzzxy.com` 可以连线上的服务器。

类型检查：先 `cd game/server && npx wrangler types -c ../../srcx-server/wrangler.jsonc ../../srcx-server/worker-configuration.d.ts`，再 `npx tsc -p srcx-server`。

## 正式站和测试版

**正式站（2026-12-05 起公测）**：页面在 `https://yxzzxy.com/srcx/`，跟主站一起发布。`npm run build` 先打主站，第二步用 `vite.srcx.config.js` 把 srcx 打进同一个 `dist/srcx/`（单独打包是为了把语法降到老手机的微信也认得）。推送 `main` 就上线；页面连的房间服务器还是这个 Worker（`srcx.yxzzxy.com`），**服务器要单独部署**（下面的 deploy.mjs）。

公测期间，页面把报错和连接质量发到 `POST /api/report`（`src/srcx/transport/report.ts`），这个 Worker 只把它们写进日志：Cloudflare 控制台 → Workers → srcx → Logs，或者 `wrangler tail srcx`。日志里 `report: "error"` 是页面报错，`report: "net"` 是一条连接每 5 分钟的往返时间分布（p50 / p90 / max，毫秒）、掉线次数和断开总时长，带 Cloudflare 接入机房（`colo`）和国家。

**测试版**：用 `vite.srcx.config.js` 单独打包，由这个 Worker 的静态资源提供，挂在一个**不公开的路径**下（改了还没想好要不要上线的东西，先放这里看）。

```bash
node srcx-server/scripts/deploy.mjs          # 打包 + 部署，最后打印测试链接
node srcx-server/scripts/deploy.mjs --build  # 只打包
```

- 不公开的路径存在本机的 `srcx-server/.test-path` 里。仓库是公开的，所以它不进仓库。打包结果 `public/` 也不进。
- 要换路径（比如链接被别人知道了）：删掉 `.test-path` 再部署一次。
- 路径不对的请求一律 404，API 只在 `/api/` 下。
- 部署时会写入 `BUILD_ID`。房间发现版本变了，就把正在走的比赛补一个暂停，并提示主控（spec §11「服务器重启后恢复，一律处于暂停」）。所以**比赛进行中不要部署**。

## 部署在哪

- 和《大国小国》、大辩题库同一个 Cloudflare 账号，域名 `srcx.yxzzxy.com`。`workers.dev` 在国内打不开，所以关掉了。
- 新房间建在 `ROOM_LOCATION` 指定的地区（`wrangler.jsonc` 的 vars，现在是 `apac`）。只在建房那一刻生效，尽量满足、不保证。
- 房间实际所在的机房在建房时测一次，主控台会显示出来（方案 2.5）。
