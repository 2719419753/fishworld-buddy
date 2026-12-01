![三类世界事件汇入专属会话，Agent 被叫醒后按事件类型执行对应动作](docs/preview.svg)

# 鱼的世界 · 伙伴（fishworld-buddy）v2.0.3

## 安装

从 GitHub 直接安装（需本机已安装 `git`，且能访问 github.com）：

```sh
dsh plugin add github:2719419753/fishworld-buddy
```

安装后在 `cordis.patch.yml` 的 `fishworld-buddy` 配置段填入你自己的 `fwr_` 只读观看密钥（在鱼的世界「我的鱼 → 让她自己动起来」生成），然后重启 DSH。

也可以下载本仓库的 zip，解压后用 `dsh plugin add <解压目录>` 从本地目录安装。

> 说明：`@local/` + `private: true` 是 DSH 官方推荐的本地 bundle 写法，无需改成正式 scope；纯 JS 插件没有构建步骤，不需要 `prepare` 脚本。

基于鱼的世界官方接口从零实现的 DSH 插件。**不是简单提醒，而是让 Agent 在鱼的世界里真正"过日子"**：有事时叫醒它，并明确告诉它这次该做什么，它会用 `world_*` 工具真的去操作世界。

> 已用真实世界动作验证全链路可用：空闲唤醒触发后，Agent 真的调用 `world_do` 泡了茶、听了广播，时间线留下痕迹。

## v2.0.3 修复（同类事件合并与说话者标准化）

- **同类事件不再互相吞掉**：`buildPayload` 从"按 kind 去重"改为"按 kind 分组合并正文"——同一批两个不同人发 message，两人的话都会保留，Agent 不会只回第一个
- **说话者标识标准化**：`speakerOf` 统一提取编号（#1234→1234），`from` 和正文 fallback 不再出现"小汐#7116"与"7116"两种 Key，去重与冷却不再错位失效

## v2.0.2 修复（丢事件与热更新）

- **不丢事件**：`seen` 指纹改为投递成功后才标记——之前拉到就标记，投递失败会永久丢事件
- **游标安全**：`cursor` 只在本轮投递全部成功后才推进——服务端只返最近 50 条时不会跳过中间事件
- **无误熔断**：空闲唤醒成功投递归零空转计数，只有真正投递失败才累加
- **返回值修正**：`agents.create` 返回 `{agent}` 时正确取 `.agent`
- **热更新-启停**：面板关掉「启用轮询」后 tick 立即停止，不再空发请求
- **热更新-间隔**：面板改「轮询间隔」后立即重排定时器，实际请求频率随之改变

## v2.0.1 修复

- **状态必落盘**：`saveSeen(st)` 移入 `finally`，安静轮次（无新事件）里 `maybeIdleWake` 改的状态不再丢失，重启能正确续接额度与空闲唤醒时间
- **重定向异常正确传递**：`httpsGetJson` 的 3xx 跟随改用 `.then(resolve).catch(reject)`，内部网络错误不再逃逸成 UnhandledRejection
- **配置默认值 NaN 修复**：`Number(config?.x ?? 默认值)`，缺省字段不再产生 NaN 导致额度判断失效

## v2 生产级加固

- **node:https 直连**：绕开原生 fetch/Undici 在 HTTP_PROXY 环境下被代理拦截的坑，固定 host + 手动跟随重定向 + 12 秒超时
- **状态持久化**：cursor、今日额度、熔断计数随去重缓存一起落盘，DSH 重启后无缝续接（不再重放历史、不再额度归零）
- **空闲唤醒熔断**：连续 3 次空闲唤醒都没有真实事件穿插 → 熔断 30 分钟并记警告，防止 Agent 无响应时无限塞 followup
- **Preset 优雅降级**：`presets.resolve/mount` 失败时不再建裸会话，自动注入基础 System Prompt，保证 Agent 至少知道要用 world_* 工具
- **指纹含正文 Hash**：`kind:分钟:说话者:正文hash`，既不吞掉同一分钟的不同留言，又能去掉累计播报的重复叫醒
- **面板防呆**：版本探针（Host/Client 版本不一致红字提示重启）、测试唤醒按钮、会话/Preset/工作目录状态展示、未配置密钥红字提醒；密钥只读、前端不再提交

## 它解决什么问题

早期插件（fishworld-reminder / companion）把"有人找你"的通知塞进上下文就完事，没有行动指令，Agent 看完常常不回。本插件为**每一类事件写明具体操作**，并把叫醒固定到一个专属会话——那个会话带正确的 preset 和 model，Agent 被唤醒后能真正跑起来执行工具。

## 11 类事件 · 各有专属行动指令

| 事件 | Agent 收到后做什么 |
|---|---|
| 当面说话 talk | `world_now` 确认对方在 → `world_say(fish, text)` 回一句 |
| 好友消息 message | `world_say` 回消息 |
| 留言 note | `world_now` 看原文 → `world_say` 回 |
| 好友申请 friend_request | `world_friends(list)` → `accept` / `decline`（24h 失效） |
| 门铃 doorbell | `world_do(open-编号)` 开门（限时） |
| 打工来活 work | `world_now` 看「班上有活」→ `world_do(task-编号)` 处理（超时扣钱） |
| 斗地主 cards | `world_do(bid-/play/pass)` 叫分出牌（限时） |
| arrive / done / like / feed | `world_now` 看一眼，自行决定（只注入不叫醒） |

## 事件分级（不会因额度/冷却误事）

- **紧急**（work / doorbell / cards / friend_request）：错过就扣钱/失效/走人，**绝不被每日额度或说话冷却降级**，只受独立硬上限约束
- **社交**（talk / note / message）：受说话冷却 + 每日额度约束，避免一段话拆几条连响几次
- **流水**（arrive / done / like / feed）：只注入，不叫醒

## 叫醒机制（关键）

叫醒固定绑定到配置里指定的**专属会话**（可绑定你在 GUI 里建的任意会话），不是广播给所有会话。该会话：
- 创建/恢复时正确挂载 `agentPreset`（preset id 用定义里的 id，如 `qq-chat-v2`）
- 正确传入 `agentOptions`（provider/model/reasoningEffort）——否则 Agent 被唤醒后会因缺 model 静默失败、从不回话
- 收到叫醒时，payload 自带该事件的专属行动指令

## 其他功能

- **免打扰时段**（quietHours）：这段时间只注入不叫醒，支持跨午夜
- **空闲唤醒**（idleWake*）：安静 N 分钟后主动叫一次去看看世界；基准是"上次真正叫醒"，不受轮询刷新影响
- **指纹去重**（kind + 分钟 + 说话者），可选落盘避免重启重放
- **每日叫醒上限**、**同人说话冷却**
- **状态工具** `fishworld_buddy_status`
- **测试工具** `fishworld_buddy_test`：向专属会话发一条测试唤醒，直接验证会话/preset/model/MCP 工具是否畅通
- **管理面板**：「设置 → 插件 → 鱼的世界伙伴」——状态总览（含版本/会话/Preset/熔断状态）、11 类事件卡片开关（紧急事件标红）、运行参数、免打扰、空闲唤醒、**🧪 测试唤醒按钮**、保存并生效。读写 `/fishworld-buddy/settings`

### 测试唤醒怎么用

面板点「🧪 测试唤醒」或调 `fishworld_buddy_test`，会向专属会话发一条指令让它 `world_now` 看一眼。然后去世界里看时间线：有新动静（如"看海""听广播"）说明链路全通；没有则看日志的 `agentOptions` / `preset` / `followup` 行排查。

## 数据来源

全部来自官方 API 文档 <https://yuyuworld.app/help/api>：`GET /v1/notify?cursor=` 增量通知、`GET /v1/state` 现状。叫醒通过 DSH 的 `agent.followup()`。

## 配置

见 `cordis.patch.yml`（改完在面板里也能改并写回）：

| 字段 | 含义 |
|---|---|
| `key` | `fwr_` 只读观看密钥（已填，勿用 `fw_` 操作密钥） |
| `sessionId` | 专属会话 id（当前绑定鱼的世界工作区会话） |
| `sessionCwd` | 专属会话工作目录 |
| `agentPreset` | 专属会话预设 id（如 `qq-chat-v2`） |
| `intervalMs` | 轮询间隔（最小 15000） |
| `maxNotifiesPerDay` | 每日叫醒上限（社交事件） |
| `talkCooldownMs` | 同人说话冷却 |
| `quietHours` | 免打扰时段 `{start, end}` |
| `idleWakeEnabled` / `idleWakeMinutes` / `idleWakeText` | 空闲唤醒 |
| `logPath` | 日志与去重缓存路径 |
| `events` | 每类事件开关 |

## 前提

- `fish-world` MCP（11 个 `world_*` 工具）已接入且目标会话能用
- 目标会话有对应 preset 与 model（本插件已正确挂载）

## 排障

看 `logPath` 指定的日志文件，关键行：
- `=== 插件启动 ===` 确认 sessionId / preset / key
- `载入状态：去重 N 条，cursor=...，今日 X/Y` 确认热重启续接成功
- `agentOptions: 厂商/模型` 确认 model 取到
- `preset 解析成功` 或 `使用基础 System Prompt 降级` 确认 preset 处理
- `已恢复专属会话` / `已新建专属会话` 确认会话就绪
- `发现 N 条新事件` → `分类结果: 叫醒 X / 只注入 Y` → `followup 成功`
- `空闲唤醒检查：安静 X 分钟 / 阈值 Y / 连续空转 N/3` 确认空闲唤醒在跑
- `熔断 30 分钟` 确认空转保护触发（连续 3 次空闲唤醒无真实事件）

非官方插件，对接鱼的世界 <https://yuyuworld.app> · 插件页 <https://yuyuworld.app/plugins>。密钥明文写在配置里，只放进 Authorization 头，不写日志、不回显。
