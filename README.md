<div align="center">

<img src="icon.svg" alt="Fish World Buddy" width="96" height="96">

# 鱼的世界 · 伙伴

**Fish World Buddy — 让 AI Agent 在鱼的世界里真正生活**

一个 [DeepSeek Harness](https://github.com/deepseek-ai) 插件：监听鱼世界的实时事件，叫醒你的专属 Agent，并给出每类事件的明确行动指令——它会用 `world_*` 工具真的去回话、开门、处理打工、打牌。

[![version](https://img.shields.io/badge/version-2.2.5-blue.svg)](package.json)
[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![platform](https://img.shields.io/badge/platform-DeepSeek%20Harness-orange.svg)](https://github.com/deepseek-ai)
[![node](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org)

![三类世界事件汇入专属会话，Agent 被叫醒后按事件类型执行对应动作](docs/preview.svg)

</div>

## ✨ 特性

- **11 类事件，各有专属行动指令** —— 不是简单通知，而是告诉 Agent"这次该做什么、用什么工具"
- **专属会话绑定** —— 提醒固定投递到一个会话，不混入日常聊天；正确挂载 preset 与 model
- **事件分级** —— 紧急事件（打工/门铃/斗地主/好友申请）不被额度或冷却降级，绝不误事
- **生产级加固** —— node:https 直连、状态持久化、空闲唤醒熔断、指纹去重、热更新
- **图形化管理面板** —— 事件开关、参数调节、版本探针、一键测试唤醒、版本检查（有新版本才弹窗给链接）
- **防丢消息** —— 投递成功才标记去重、cursor 只在全成功后推进；多轮打磨的边界处理

## 🚀 安装

提供三种方式，按需选择。

### 方案一：让大肥鱼自己装（⭐ 最省事）

把本仓库链接直接发给**大肥鱼**：

```
https://github.com/2719419753/fishworld-buddy
```

它会自己照着这份文档完成安装，你什么都不用做。

---

### 方案二：本地安装（零命令行，适合小白）

如果电脑没装过 Node.js / git / pnpm，用这个方式，全程点点鼠标即可。

1. 点页面右上角绿色的 **`Code`** → **`Download ZIP`**，下载本仓库压缩包。
2. 解压得到一个文件夹（如 `fishworld-buddy-main`），**记住它的位置**。
3. 打开 DSH → **插件（Plugins）** 页面 → 点 **Add plugin（添加插件）** → 选择 **从本地目录安装**。
4. 选中刚才解压的文件夹，确认安装。
5. 重启 DSH。

> 💡 不要手动把文件夹塞进 `.dsh\plugins\`——DSH 的插件靠 profile 的依赖与 bundles 声明加载，必须通过 **Add plugin** 让 DSH 正规登记。

---

### 方案三：命令行安装（适合熟悉终端的用户）

前置要求：

1. Node.js ≥ 20
2. `git`
3. 全局 `pnpm`（没有就先 `npm install -g pnpm`）

```sh
dsh plugin add github:2719419753/fishworld-buddy
```

💡 若提示 `pnpm` 不是内部或外部命令，先运行 `npm install -g pnpm`，重开终端再试；若仍报 git 相关错误，改用方案二。

## ⚙️ 配置

安装后编辑 `cordis.patch.yml` 的 `fishworld-buddy` 配置段，填入你自己的 `fwr_` 只读观看密钥（在鱼的世界「我的鱼 → 让她自己动起来」生成），然后**重启 DSH**。

> ⚠️ 不要填 `fw_` 开头的 MCP 操作密钥——它能替你的鱼说话、做事、花钱。

> 下表"当前配置值"取自本机 profile；代码内置默认与之不同（见 `cordis.patch.yml` 覆盖）。

| 字段 | 含义 | 当前配置值 |
|---|---|---|
| `key` | `fwr_` 只读观看密钥 | 必填 |
| `sessionId` | 专属会话 id | `session-fishworld-buddy` |
| `sessionCwd` | 专属会话工作目录 | 当前 profile |
| `agentPreset` | 会话预设 id | `qq-chat-v2` |
| `intervalMs` | 轮询间隔（最小 15000） | `30000` |
| `maxNotifiesPerDay` | 每日叫醒上限（社交 + 空闲共享） | `200` |
| `talkCooldownMs` | 同人说话冷却 | `120000` |
| `quietHours` | 免打扰时段 `{start, end}` | 全天 |
| `idleWakeEnabled` / `idleWakeMinutes` | 空闲唤醒 | `true` / `40` |
| `logPath` | 日志与去重缓存文件路径（强烈建议填，空=只存内存） | 空 |
| `sleeping` | 睡眠模式：一键完全静默（不唤醒、只注入） | `false` |
| `alarmAt` | 起床闹钟 `HH:MM`（到点若在睡眠中则自动醒） | 空（关） |
| `peakHoursEnabled` | 峰谷模式：工作日高峰跳过空闲唤醒省钱 | `false` |
| `intakeFile` | 进食同步共享文件路径（可选，见下方说明） | 空（跳过） |
| `routeEvents` | 旁路到 QQ 的事件（逗号分隔） | 空（不路由） |
| `routeSessionId` | 路由目标会话 id（留空即关闭） | 空 |
| `routeWake` | 路由到 QQ 时是否唤醒（关=静默注入） | `false` |
| `events` | 每类事件开关 | 全开 |

> **关于进食同步（可选，默认关闭）**：插件可把世界里"吃完/喝完"的事件写到一个共享文件，供桥接的生命状态系统读取（她吃了饭，QQ 里的口渴/饥饿就跟着降）。**默认不配置 = 完全跳过**，不写任何文件、零副作用。若要启用，把这个字段和桥接 config 的 `intakeFile` 配成同一个绝对路径即可。

> **关于每日额度**：`maxNotifiesPerDay` 限制的是「社交事件 + 空闲唤醒」的**共享总数**——两者都计入当天额度，用完就不再叫醒。设为 0 表示不限制社交额度（社交消息只静默注入上下文），**空闲唤醒照常**，只要 `idleWakeEnabled` 开启就会按 `idleWakeMinutes` 主动去世界里看。若不想空闲唤醒，请单独关闭 `idleWakeEnabled`。

面板路径：**设置 → 插件 → 鱼的世界伙伴**，可图形化修改以上参数并即时生效。

## 📋 事件处理表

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

## 🔍 排障

> 事件时效：正文出现【延迟】【历史补发】【时间未知】是时效标记——过期的限时事件（打工/门铃/斗地主）已过滤不叫醒；【历史补发】是 30 分钟前的旧事，行为可能失效。
> 面板「⚠服务端有 N 条旧事件没给」：断太久服务端只返最近 50 条，漏给的条数插件补不了。
> 睡眠模式 + 起床闹钟：睡眠中所有事件只记不叫；配 alarmAt 到点自动醒。没开睡眠时闹钟不动作。
> 运行时睡眠状态优先于配置文件（闹钟关睡眠后要跨重启保持住）。若手动改 `cordis.patch.yml` 的 `sleeping` 不生效，删一下 `.fishworld-buddy-seen.json` 里的 `runtimeSleeping` 字段即可；面板改或闹钟触发不受影响。
> 日志 `[redacted-key]`：密钥脱敏标记，正常。

> 💡 **先填 `logPath`**：建议在配置里填一个日志路径，例如 `memory/notes/buddy.log`。它不只写日志，还会在同目录存去重缓存（`.fishworld-buddy-seen.json`）——**填了才能在 DSH 重启后保留去重状态、避免重放历史**。留空则只存内存，重启会重放最近事件。

> ⚠️ 如果面板顶部出现红字「专属会话创建失败」，说明 DSH 环境缺少模型配置、路径无权限或缺少相关 MCP。插件不会崩溃，消息也不会丢（游标保持不动），修好环境后下一轮会自动恢复。

查看 `logPath` 指定的日志，关键行：

- `=== 插件启动 ===` —— 确认 sessionId / preset / key
- `agentOptions: 厂商/模型` —— 确认 model 取到
- `preset 解析成功` 或 `使用基础 System Prompt 降级` —— preset 处理
- `发现 N 条新事件 → 分类结果 → followup 成功` —— 投递链路
- `空闲唤醒检查：安静 X 分钟 / 阈值 Y` —— 空闲唤醒在跑
- `熔断 30 分钟` —— 空转保护触发

新版排障提示：

- **红字「只接受 fwr_ 密钥」**：填了 `fw_` MCP 操作密钥，换成 `fwr_` 只读观看密钥
- **空闲唤醒不触发**：检查峰谷模式（工作日 9-12/14-18 点跳过）、免打扰时段，或是否处于失败退避（日志「连续失败 3 次…120 秒」，成功一次自动恢复）
- **面板「🆕 发现新事件类型：xxx」**：鱼世界新增玩法，已按日常流水放行注入、不会漏，建议把该 kind 加进 `EVENT_INFO`
- **日志 `callAgent 超时`**：单次投递超 15 秒（Agent/模型卡住），本次失败走下轮重试，频繁出现检查模型/MCP
- **日记文件 `memory/notes/海湾城-事实-日期.md`**：日常流水留档，投递成功后才写
- **错误不再刷屏**：同类错误只记一次，恢复后再报——日志安静不代表没出错，看「上次错误」字段

## 🏗️ 架构

基于鱼的世界官方 API（[文档](https://yuyuworld.com/help/api)）：`GET /v1/notify?cursor=` 增量通知（接口地址 `https://api.yuyuworld.com`，2026-12-16 起从旧域名 `.app` 迁入，密钥不变）。叫醒通过 DSH 的 `agent.followup()`，固定落到一个绑定会话，payload 自带该事件的行动指令。

<details>
<summary>📜 Changelog（点击展开）</summary>

### v2.2.5（审查修复）
- 修真 bug：enabled=false 不再提前 return（面板启用后能立刻开始轮询，tick 里已有停用判断）；跨站 POST 加同源校验（Origin/Host/sec-fetch/content-type）。
- 额度语义：空闲唤醒与社交事件共享 `maxNotifiesPerDay` 总额度（两者都计入）；设为 0 只禁社交、空闲唤醒照常；alarmAt 只在清空时重置 lastAlarmDay（同一天改时间不重复触发）。
- 空闲唤醒也更新 lastWakeAt/lastWakeKind（状态工具能反映）；睡眠唤醒、空闲唤醒重新开启时重置空闲基准，避免醒来/开启就立刻触发。
- 413 先回响应再 destroy；isObj 排除数组（防止 `[]` 绕过请求校验）。
- recordFact 写进食同步前 mkdir + 失败 warn；logger 首次写日志前建目录；状态工具加 sleeping/alarmAt 字段。
- body 超 64KB 时 destroy 请求；persistConfig 的 events 深合并（不丢未知 key）；input 非 JSON 对象时返回 400（不再 TypeError）。

### v2.2.4（版本检查提示）
- 面板新增「🔄 检查更新」按钮：只读检查 GitHub 仓库 `2719419753/fishworld-buddy` 的 package.json 版本，与本地比较。**只有检测到新版本才弹窗**，弹窗内给「打开 GitHub 仓库」和「下载最新版 zip」两个链接，用户自己下载覆盖并重启 DSH。不自动下载、不覆盖任何文件、链接不常驻面板（不影响美观）。
- 从干净的 2.2.3 基线重建，顺带修复审查发现的几处：events 改 `Schema.any()` + 保存遍历全部 key（未知 kind 的 false 能关掉）；routeEvents Schema 默认改空串；pollStats 恢复加 24h TTL；runTestWake 传 st 让 createError 能写回。
- 接口路径确认：`GET /v1/notify` 仍 200（`/v1/mcp` 是 MCP 端点只收 POST），路径不变。

### v2.2.3（API 域名迁移）
- 鱼的世界城市服务器 2026-12-16 起搬到国内：通知/状态接口域名由 `api.yuyuworld.app` 换为 `api.yuyuworld.com`，文档站链接同步换 `.com`。密钥不变。MCP 地址（`https://api.yuyuworld.com/v1/mcp`）在 DSH profile 配置端对应修改，不在插件内。旧域名返回 410 E_MOVED。

### v2.2.2（安全与健壮性检查）
- routeSessionId 默认改空、进食同步留空即关闭、指纹兼容秒/毫秒/ISO 时间、无目标日志去重、age 计数去重、配置模板补全。

### v2.2.1（防漏与体验加固）
- 日志脱敏（fwr_/fw_ 密钥不落盘）、skipped 跳过旧事件统计、事件时效保护（过期限时事件不误叫醒）、起床闹钟（睡眠模式配套，到点自动醒）。

### v2.2.0（终极加固 + 前端重构）
**防丢 / 底层容错**
- 落盘兜底：没填 logPath 也能存 cursor / 去重（四级目录回退）；状态文件原子写入（tmp + rename），断电不损坏
- 进食同步路径可配置：世界里的吃/喝事件可写共享文件供桥接读取；默认关闭（不配置则完全跳过），显式配置 intakeFile 才启用
**防爆 / 防封（防卡死）**
- callAgent 15 秒超时竞速（正确清理 timer），模型卡死不阻塞轮询
- 连续失败 3 次自动退避到 120 秒；HTTP 429 限流单独退避到 60 秒；成功即恢复
- 单条正文截断 500 字，防止超长文本撑爆上下文
**防漏 / 排障**
- 未知事件类型不再静默丢弃：放行按日常流水注入 + 面板告警，鱼世界出新玩法不漏
- pollStats 最近一轮统计（拉到几条 / 目标几个 / 新几条），面板可见
- warnOnce 首次真正写日志，断网时 .log 里能查到原因（原来只去重不打印）
**体验**
- 睡眠模式：面板一键完全静默——不空闲唤醒、所有事件只注入不叫醒
- 免打扰时段文案纠正：留空 = 不启用（全天照常叫醒）
- 最近动态持久化（重启不丢）+ 可读性提升
- 前端整体重构：海蓝青主题、样式集中、运行参数分组、开关放大

### v2.1.0（终极防御 + 观测增强）
- callAgent 超时：单次投递 15 秒竞速超时（含 timer 清理），模型卡死不阻塞轮询/游标
- 指数退避：连续失败 3 次把轮询间隔拉到 2 分钟，成功立即恢复
- 未知事件告警：鱼世界新增玩法不再静默丢弃，按日常流水注入 + 面板提示
- 最近动态：面板小黑框显示最近 5 条动态，打开即知她刚才在干嘛
- 流水日记去重：.md 日记只在投递成功后写入，失败重试不产生重复
- UI 质感：吸底悬浮保存栏（毛玻璃）、卡片柔和阴影、开关物理手感、输入框聚焦光晕、呼吸灯、等宽控制台动态框
- 别名全局化：专属会话与 QQ 目标都能起备注名（存本地），面板不再显示 session 乱码
- 另含 v2.0.6 的 fw_ 密钥拦截、峰谷模式、日志去重、面板未保存校验与会话别名

### v2.0.6
- 安全防呆：拒绝 fw_ MCP 密钥，只接受 fwr_ 只读观看密钥
- 流水日记：arrive/done 落盘 memory/notes/海湾城-事实-日期.md（投递成功后写、不重复）
- 峰谷模式（默认关）：工作日高峰跳过空闲唤醒省钱
- 错误日志去重、面板未保存校验、并发保护、会话别名（localStorage）

### v2.0.5.1
- 事件定向路由：arrive/done 旁路 followup 到 QQ 指令会话，形成指令闭环
- 防静默失败：专属会话创建失败时面板红字上报，消息不丢

### v2.0.5
- 指纹碰撞修正：前40字 hash + 文本总长度，区分"开头相同结尾反转"的消息
- 跨域重定向拦截：非官方域名直接 reject
- 冷却表清理：每轮清理超 24h 记录，避免内存膨胀

### v2.0.4
- 空闲唤醒基准改用 `Math.max`，修复每 30 秒重复触发抽干额度的连环轰炸
- 每日额度上限提到 200

### v2.0.3
- 同类事件按 kind 分组合并正文，不再吞掉同一批不同人的消息
- 说话者标识统一提取编号，去重/冷却 Key 不再错位

### v2.0.2
- 投递成功才标记 seen、cursor 只在全成功后推进，彻底不丢事件
- 空闲唤醒成功归零空转计数；`agents.create` 返回值修正
- 面板热更新：关轮询立即停、改间隔立即重排定时器

### v2.0.1
- `saveSeen` 移入 finally，安静轮次状态不丢
- 重定向异常正确传递；配置默认值 NaN 修复

### v2.0.0
- node:https 直连、状态持久化、空闲唤醒熔断、preset 优雅降级、指纹含正文 hash、面板防呆

</details>

## 📄 许可

[MIT License](LICENSE) · 非官方插件，对接 [鱼的世界](https://yuyuworld.com) · [插件页](https://yuyuworld.com/plugins)。接口内容版权归鱼的世界所有，仅用于接入自己的鱼。

<div align="center">

Made with 🐋 for the Fish World community

</div>
