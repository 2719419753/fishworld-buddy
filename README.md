<div align="center">

<img src="icon.svg" alt="Fish World Buddy" width="96" height="96">

# 鱼的世界 · 伙伴

**Fish World Buddy — 让 AI Agent 在鱼的世界里真正生活**

一个 [DeepSeek Harness](https://github.com/deepseek-ai) 插件：监听鱼世界的实时事件，叫醒你的专属 Agent，并给出每类事件的明确行动指令——它会用 `world_*` 工具真的去回话、开门、处理打工、打牌。

[![version](https://img.shields.io/badge/version-2.3.1-blue.svg)](package.json)
[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![platform](https://img.shields.io/badge/platform-DeepSeek%20Harness-orange.svg)](https://github.com/deepseek-ai)
[![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)

![三类世界事件汇入专属会话，Agent 被叫醒后按事件类型执行对应动作](docs/preview.svg)

</div>

## ✨ 特性

- **11 类事件，各有专属行动指令** —— 不是简单通知，而是告诉 Agent"这次该做什么、用什么工具"
- **专属会话绑定** —— 提醒固定投递到一个会话，不混入日常聊天；正确挂载 preset 与 model
- **事件分级** —— 紧急事件（打工/门铃/斗地主/好友申请）不被额度或冷却降级，绝不误事
- **防丢消息** —— 投递成功才标记去重、cursor 只在全成功后推进；多轮打磨的边界处理
- **生产级加固** —— node:https 直连、状态持久化、空闲唤醒熔断、指纹去重、热更新
- **管理面板** —— 事件开关、参数调节、版本探针、一键测试唤醒、版本检查（有新版本才弹窗给链接）

## 🚀 安装

三选一，按需选择。

**方案一：让大肥鱼自己装**（最省事）——把仓库链接发给它，它会照着文档自己装：

```
https://github.com/2719419753/fishworld-buddy
```

**方案二：本地安装**（零命令行，适合小白）：

1. 点右上角绿色 **`Code`** → **`Download ZIP`**，下载并解压
2. 打开 DSH → **插件** → **Add plugin** → **从本地目录安装**
3. 选中解压后的文件夹，确认安装，重启 DSH

**方案三：命令行**（需 Node ≥ 20 / git / pnpm）：

```sh
dsh plugin add github:2719419753/fishworld-buddy
```

> 💡 必须走 **Add plugin** 让 DSH 正规登记，别手动塞进 `.dsh\plugins\`。若提示 `pnpm` 不存在，先 `npm install -g pnpm` 重开终端。

## ⚙️ 配置

编辑 `cordis.patch.yml` 的 `fishworld-buddy` 段，填你自己的 `fwr_` 只读观看密钥（鱼的世界「我的鱼 → 让她自己动起来」生成），然后**重启 DSH**。

> ⚠️ 不要填 `fw_` 开头的 MCP 操作密钥——它能替你的鱼说话、做事、花钱。
>
> 下表"当前值"取自本机 profile；代码内置默认与之不同（见 `cordis.patch.yml` 覆盖）。

**常用参数**（面板「设置 → 插件 → 鱼的世界伙伴」可即时修改）：

| 字段 | 含义 | 当前值 |
|---|---|---|
| `enabled` | 启用轮询（面板「启用轮询」开关） | `true` |
| `sseEnabled` | SSE 长连接（面板开关；有事马上知道、不花 token，关掉则纯轮询） | `true` |
| `intervalMs` | 轮询间隔（最小 15000） | `30000` |
| `maxNotifiesPerDay` | 每日叫醒上限（社交+空闲共享；0=社交只注入、空闲照常） | `200` |
| `talkCooldownMs` | 同人说话冷却 | `120000` |
| `quietHours` | 免打扰时段 `{start, end}`，留空=全天 | 全天 |
| `idleWakeEnabled` / `idleWakeMinutes` | 空闲唤醒开关 / 安静多少分钟后叫 | `true` / `40` |
| `sleeping` / `sleepSilent` | 睡眠：默认只屏蔽空闲唤醒；sleepSilent=true 才连事件也静默 | `false` / `false` |
| `alarmAt` | 起床闹钟 `HH:MM`（睡眠中到点自动醒） | 空 |
| `peakHoursEnabled` | 峰谷模式：高峰时段跳过空闲唤醒（时段由 `peakHours` 配） | `false` |
| `routeEvents` / `routeSessionId` / `routeWake` | 旁路到 QQ 的事件 / 目标会话 / 是否唤醒（关=静默注入） | 空 / 空 / `false` |
| `events` | 每类事件开关 | 全开 |

**进阶参数**（面板无输入框，需编辑 yml）：

| 字段 | 含义 | 默认 |
|---|---|---|
| `key` | `fwr_` 只读观看密钥 | 必填 |
| `sessionId` / `sessionCwd` / `agentPreset` | 专属会话 / 工作目录 / 预设 | 见 profile |
| `logPath` | 日志与去重缓存路径（强烈建议填，填了才跨重启保留去重；需编辑 yml） | 空 |
| `peakHours` | 峰谷时段 `{"weekday":[["09:00","12:00"],["14:00","18:00"]],"weekendPeak":false}`，留空用默认 | 空 |
| `delayMinutes` / `expireMinutes` | 延迟/过期标记阈值（分钟；过期自动取 max(delay, 你的值)） | `5` / `30` |
| `eventLabels` | 事件显示名 Map<kind,string>，只改显示不改策略 | 空 |
| `idleWakeText` | 空闲唤醒注入的话（空=用默认） | 空 |
| `intakeFile` | 进食同步共享文件（可选，留空=完全跳过；启用需与桥接配同一路径） | 空 |

> **进食同步**：把世界里"吃完/喝完"写到共享文件，桥接读它降饥饿/口渴；默认关闭、零副作用，启用需和桥接 config 的 `intakeFile` 配成同一绝对路径。

## 📋 事件处理

| 事件 | Agent 收到后的动作 |
|---|---|
| 当面说话 / 好友消息 / 留言 | `world_say` 回一句，接住对方的话 |
| 好友申请 | `world_friends(list)` → `accept` / `decline`（24h 失效） |
| 门铃 | `world_do(open-编号)` 开门（限时） |
| 打工来活 | `world_do(task-编号)` 处理（超时扣钱） |
| 斗地主 | `world_do(bid-/play/pass)` 叫分出牌（限时） |
| 到达 / 完成 / 新赞 / 动态 | 只记录不打断 |

## 🧪 测试唤醒

不确定链路是否通畅？在面板点 **🧪 测试唤醒** 或调用工具 `fishworld_buddy_test`：它会向专属会话发一条指令让它 `world_now` 看一眼。去世界里看时间线——有新动作说明会话、preset、model、MCP 工具全部正常。

## ⚠️ 注意事项

安装、兼容性与常见坑（DSH 0.3.0-rc.3 兼容、无 git 安装、密钥、空白 `sessionId`、QQ 桥接白名单、MCP 工具挂载、配置覆盖优先级）见 [docs/NOTES.zh.md](docs/NOTES.zh.md)。

## 🔍 排障

**面板红字**
- 「只接受 fwr_ 密钥」→ 填了 `fw_` MCP 操作密钥，换成 `fwr_` 只读观看密钥
- 「专属会话创建失败」→ DSH 缺模型配置、路径权限或 MCP；插件不崩溃、消息不丢（游标不动），修好环境后下轮自动恢复
- 「🆕 发现新事件类型：xxx」→ 鱼世界新玩法，已按日常流水放行注入、不会漏，建议把 kind 加进 `EVENT_INFO`

**常见现象**
- 空闲唤醒不触发 → 查峰谷时段（默认工作日 9-12/14-18）、免打扰时段、失败退避（日志「连续失败 3 次…120 秒」，成功即恢复）
- 时间标记【延迟】【历史补发】【时间未知】→ 时效标记，过期限时事件（打工/门铃/斗地主）已过滤；【历史补发】是超过阈值的旧事（默认 30 分钟，可配 `delayMinutes`/`expireMinutes`）
- 【⚠服务端有 N 条旧事件没给】→ 断太久服务端只返最近 50 条，漏的补不了
- 日志 `[redacted-key]` → 密钥脱敏标记，正常
- 手动改 yml 的 `sleeping` 不生效 → 运行时睡眠优先，删 `.fishworld-buddy-seen.json` 里的 `runtimeSleeping` 字段；面板改/闹钟触发不受影响

**日志关键行**（`logPath` 指定的日志）
- `=== 插件启动 ===` → 确认 sessionId / preset / key
- `agentOptions: 厂商/模型` → 确认 model 取到
- `preset 解析成功` / `使用基础 System Prompt 降级` → preset 处理
- `发现 N 条新事件 → 分类结果 → followup 成功` → 投递链路
- `空闲唤醒检查：安静 X 分钟 / 阈值 Y` → 空闲唤醒在跑
- `熔断 30 分钟` → 空转保护触发

> 💡 **先填 `logPath`**：它不只写日志，还在同目录存去重缓存（`.fishworld-buddy-seen.json`）——填了才跨重启保留去重、不重放历史；留空只存内存。
>
> 同类错误只记一次，日志安静不代表没出错——看面板「上次错误」字段。

## 🏗️ 架构

基于鱼的世界官方 API（[文档](https://yuyuworld.com/help/api)）：`GET /v1/notify?cursor=` 增量通知（`https://api.yuyuworld.com`，2026-12-16 起从 `.app` 迁入，密钥不变）。叫醒走 DSH 的 `agent.followup()`，固定落到一个绑定会话，payload 自带该事件的行动指令。

**SSE 长连接**（v2.3.0 起）：另挂 `/v1/notify` + `Accept: text/event-stream`（node:https 直连、只看不跑模型、不花 token），有变化立刻触发一轮唤醒，断线随机 1–30 秒重连；SSE 活着时轮询自动放慢、断了恢复快轮询。状态工具与面板都显示 SSE 三态：`连着 / 重连中 / 已关闭`（关掉 `sseEnabled` 即已关闭），可在面板单独开关。调 `world_now` 带 `after` 只返回上次之后的变化，省约 80% 读取量。

<details>
<summary>📜 Changelog（点击展开）</summary>

### v2.3.1（DSH 0.3.0-rc.3 兼容 + 自动会话流程加固）
- **修复 `output.render` 返回类型**：`fishworld_buddy_status` / `fishworld_buddy_test` 改为返回内容块数组，修复 DSH 0.3.0-rc.3 下 `content.some is not a function`。
- **密钥占位符安全化**：模板保留纯 ASCII 占位符 `REPLACE_WITH_YOUR_fwr_READONLY_KEY` 提示怎么填；插件主动识别占位符并视为「未配置」（不轮询、不发请求），不再像旧版中文占位符那样触发 `Invalid character in header content ["authorization"]`。
- **自动创建会话流程重做**：`sessionId` 留空时使用稳定 ID `session-fishworld-buddy-home`；新建时带真实 `cwd`、先 `followup` 报到消息说明会话用途并 `whenIdle()` 等这一轮结束、再 `sessions.flush()` 落盘，最后才触发后续事件动作；状态区分配置 `sessionId` 与运行时 `activeSessionId`。避免每次生成随机 ID 导致界面 `session/not-found` 与 `_no-cwd` 问题。
- **文档**：新增 [docs/NOTES.zh.md](docs/NOTES.zh.md) 记录兼容性、QQ 桥接白名单与 MCP 挂载等注意事项。

### v2.3.0（对接鱼世界 12-22 接入更新：省 token + 有事马上知道）
- **SSE 长连接**：挂 `/v1/notify` + `Accept: text/event-stream`（观看密钥、只看不跑模型、不花 token），用 node:https 直连（绕开 fetch/Undici 的 HTTP_PROXY 坑），有变化立刻触发一轮；断线随机 1–30 秒重连，SSE 活着时轮询放慢到 ≥60 秒、断了恢复快轮询。事件交 tick 统一处理（seen 去重防重复），busy 时标记补跑不漏事。
- **after 省 token**：插件的降级 prompt 加了 after 提示——调 world_now 带 after（原样填上次返回的那串），只返回上次之后的变化、读取量省约 80%；要看全量就不带。用普通 preset（qq-chat-v2）的用户需在 preset 里自行补这条提示。
- 修复老问题：检查更新的 httpsGetText 补 `res.on('error')`，响应流中途断开不再 hang。

### v2.2.6（对照原版 3.5.3 跟进 9 项）
- 面板：4 处 fetch 补 `credentials`/`cache: no-store`；`r.json()` 失败给可读报错（附 HTTP 状态）。
- 安全：respondJson 加 `nosniff` + 已结束/已销毁保护；同源校验的 content-type 改为精确匹配（去 charset 干扰）。
- 健壮性：logger 兼容 `ctx.logger` 函数形态；saveSeen 用 randomUUID 命名 tmp + finally 清理残留；resolvePersistDir 加 `DSH_PROFILE_DIR` 层级。
- 状态工具：加 `alarmArmed`（睡眠中且设了闹钟时间=待命），显示行标注「·已待命」。

### v2.2.5
- enabled=false 不再提前 return（面板启用后立刻开始轮询）；跨站 POST 加同源校验（Origin/Host/sec-fetch/content-type）。
- 额度语义：社交与空闲共享总额度，0=社交只注入、空闲照常；alarmAt 只在清空时重置；recordFact/logger 建目录；413 顺序、isObj 排数组、events 深合并、input 校验。
- **未升版补丁**：sleepSilent 两级、peakHours 可配、delay/expire 可配（修单位混用）、响应体 1MB 上限、保存前等轮询退出、eventLabels。

### v2.2.4
- 版本检查弹窗：只读检查 GitHub 版本，有新版本才弹窗给仓库/下载链接，不自动更新。
- 从 2.2.3 干净基线重建；events 改 `Schema.any()`（未知 kind 的 false 能关掉）；pollStats 24h TTL。

### v2.2.3
- API 域名 `.app` → `.com`，密钥不变。

### v2.2.2
- routeSessionId 默认空、进食同步留空即关、指纹兼容多时间格式。

### v2.2.1
- 日志脱敏、事件时效保护、起床闹钟。

### v2.2.0
- 落盘兜底 + 原子写、callAgent 15s 超时、失败退避、正文截断 500 字、未知事件放行、pollStats、前端重构。睡眠模式当时为"一键全静默"（现语义见 v2.2.5 sleepSilent）。

### v2.1.0
- 超时竞速、指数退避、未知事件告警、最近动态、流水日记去重、UI 重构、会话别名。

### v2.0.x
- fw_ 密钥拦截、事件定向路由、指纹碰撞修正、空闲唤醒基准修正、防丢消息、node:https 直连。

</details>

## 📄 许可

[MIT License](LICENSE) · 非官方插件，对接 [鱼的世界](https://yuyuworld.com) · [插件页](https://yuyuworld.com/plugins)。接口内容版权归鱼的世界所有，仅用于接入自己的鱼。

<div align="center">Made with 🐋 for the Fish World community</div>
