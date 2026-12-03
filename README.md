<div align="center">

<img src="icon.svg" alt="Fish World Buddy" width="96" height="96">

# 鱼的世界 · 伙伴

**Fish World Buddy — 让 AI Agent 在鱼的世界里真正生活**

一个 [DeepSeek Harness](https://github.com/deepseek-ai) 插件：监听鱼世界的实时事件，叫醒你的专属 Agent，并给出每类事件的明确行动指令——它会用 `world_*` 工具真的去回话、开门、处理打工、打牌。

[![version](https://img.shields.io/badge/version-2.0.5.1-blue.svg)](package.json)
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
- **图形化管理面板** —— 事件开关、参数调节、版本探针、一键测试唤醒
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

| 字段 | 含义 | 默认 |
|---|---|---|
| `key` | `fwr_` 只读观看密钥 | 必填 |
| `sessionId` | 专属会话 id | `session-fishworld-buddy` |
| `sessionCwd` | 专属会话工作目录 | 当前 profile |
| `agentPreset` | 会话预设 id | `qq-chat-v2` |
| `intervalMs` | 轮询间隔（最小 15000） | `30000` |
| `maxNotifiesPerDay` | 每日叫醒上限（社交事件） | `200` |
| `talkCooldownMs` | 同人说话冷却 | `120000` |
| `quietHours` | 免打扰时段 `{start, end}` | 全天 |
| `idleWakeEnabled` / `idleWakeMinutes` | 空闲唤醒 | `true` / `40` |
| `logPath` | 日志与去重缓存文件路径（强烈建议填，空=只存内存） | 空 |
| `events` | 每类事件开关 | 全开 |

> **关于每日额度设为 0**：`maxNotifiesPerDay` 只限制「社交事件」（当面说话 / 私信 / 留言等）。设为 0 后，Agent 不再因别人搭话而叫醒（社交消息只静默注入上下文）；但「空闲唤醒」不受此额度限制，只要 `idleWakeEnabled` 开启，它依然会每隔 N 分钟主动去世界里看看。若连空闲唤醒都不想要，请单独关闭 `idleWakeEnabled`。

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

> 💡 **先填 `logPath`**：建议在配置里填一个日志路径，例如 `memory/notes/buddy.log`。它不只写日志，还会在同目录存去重缓存（`.fishworld-buddy-seen.json`）——**填了才能在 DSH 重启后保留去重状态、避免重放历史**。留空则只存内存，重启会重放最近事件。

> ⚠️ 如果面板顶部出现红字「专属会话创建失败」，说明 DSH 环境缺少模型配置、路径无权限或缺少相关 MCP。插件不会崩溃，消息也不会丢（游标保持不动），修好环境后下一轮会自动恢复。

查看 `logPath` 指定的日志，关键行：

- `=== 插件启动 ===` —— 确认 sessionId / preset / key
- `agentOptions: 厂商/模型` —— 确认 model 取到
- `preset 解析成功` 或 `使用基础 System Prompt 降级` —— preset 处理
- `发现 N 条新事件 → 分类结果 → followup 成功` —— 投递链路
- `空闲唤醒检查：安静 X 分钟 / 阈值 Y` —— 空闲唤醒在跑
- `熔断 30 分钟` —— 空转保护触发

## 🏗️ 架构

基于鱼的世界官方 API（[文档](https://yuyuworld.app/help/api)）：`GET /v1/notify?cursor=` 增量通知。叫醒通过 DSH 的 `agent.followup()`，固定落到一个绑定会话，payload 自带该事件的行动指令。

<details>
<summary>📜 Changelog（点击展开）</summary>

### v2.0.5.1（事件路由 + 防静默失败）
- **事件定向路由**：arrive/done 等事件旁路 followup 到 QQ 指令会话，形成"下指令→行动→回QQ汇报"闭环，可在面板配置路由事件与目标会话
- **防静默失败**：专属会话创建失败时面板红字上报原因（缺模型/权限/MCP），消息不丢、修复后自动恢复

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

[MIT License](LICENSE) · 非官方插件，对接 [鱼的世界](https://yuyuworld.app)。接口内容版权归鱼的世界所有，仅用于接入自己的鱼。

<div align="center">

Made with 🐋 for the Fish World community

</div>
