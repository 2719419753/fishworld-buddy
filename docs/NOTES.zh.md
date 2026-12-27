# 安装与运行注意事项（v2.3.1）

## 1. 兼容性

- 支持 **DSH 0.3.0-rc.3**（已在 0.3.0-rc.3 实测）。
- v2.3.0 的两个状态工具 `fishworld_buddy_status` / `fishworld_buddy_test` 的 `output.render` 返回字符串，在 0.3.0-rc.3 下会报 `content.some is not a function`（新版要求返回内容块数组）。**v2.3.1 已修复**。
- 如果没装 `git`，不要用 `dsh plugin add github:...`（pnpm 的 `git ls-remote` 会失败）。改用 README 的 **方案二：下载 ZIP → 插件 → Add plugin → 从本地目录安装**。

## 2. 密钥

- `key` 只接受 **`fwr_` 开头的只读观看密钥**（鱼的世界 → 我的鱼 → 让她自己动起来）。
- **不要填 `fw_` 开头的 MCP 操作密钥**——那把能替你的鱼说话、做事、花钱，插件会拒绝。
- v2.3.1 起 `key` 默认留空。旧版 patch 里的中文占位符 `'在此填写你的 fwr_ 观看密钥'` 会被当成已配置并塞进 HTTP `authorization` 头，触发 `Invalid character in header content ["authorization"]`。
- 密钥只保存在本机 profile 配置中，面板、日志、状态工具均不回传明文。建议同时配置 `logPath`，让去重缓存跨重启保留。

## 3. 专属会话（sessionId）

- **配置留空是推荐写法**：`sessionId: ''`。v2.3.1 在留空时使用固定稳定 ID `session-fishworld-buddy-home`，首次自动创建，之后重启/重组一律恢复同一个会话，不会每次生成随机新 ID。
- 自动创建会话的顺序（v2.3.1）：
  1. 带上真实 `cwd` 创建会话（不再落 `_no-cwd`，避免脱离工作区）
  2. 先 `followup` 一条报到消息，让 Agent **真的回一句**说明这个会话的用途，并用 `whenIdle()` 等这一轮结束
  3. `sessions.flush()` 落盘后再公开会话 ID，避免界面在 JSONL 生成前打开历史报 `session/not-found`
  4. 由调用方触发后续世界事件动作（先说明、再动作）
- 状态中 `sessionId` 显示配置值（空=`(空)`），`activeSessionId` 显示实际运行的会话。
- 若要指定自己的会话，把 `sessionId` 填成已有会话 ID 即可；此时跳过自动创建与报到流程。

## 4. QQ 桥接白名单

如果把专属会话挂在 `qq-chat-v2` 等带 `qq-tool-restrict` 安全守卫的 preset 上，守卫的执行期白名单会拒绝插件工具：

```
Error: 工具 "fishworld_buddy_status" 不在 QQ 桥接白名单内，已拒绝
```

需要在 `qq-tool-restrict.mjs` 中放行：

- `SAFE_EXACT` 增加 `'fishworld_buddy_status'`（只读状态，无副作用）
- `SAFE_PREFIXES` 增加 `'mcp__fish-world__'`（如果挂了鱼的世界 MCP）

`fishworld_buddy_test` 默认**不放行**，避免在 QQ 群里被滥用刷唤醒；需要时自行添加。

⚠️ 该守卫属于非托管插件，修改后需要**重启 DSH** 才会生效（`application: restart-required`）。

## 5. 世界里「不动手」的排查

Agent 能收到消息但无法回话/开门/处理打工，通常是因为专属会话没有挂载鱼的世界 MCP 工具（`world_now` / `world_say` / `world_do` 等）。`agentPreset` 只决定会话的 persona/规则，**不会自动挂载 MCP server**。请确认对应 MCP 已在该会话可用，再点面板「🧪 测试唤醒」验证时间线是否出现新动作。

## 6. 配置覆盖优先级

设置面板会把完整配置写回 profile 的 `cordis.patch.yml`，**覆盖插件自带 patch**。因此手工编辑插件目录里的 `cordis.patch.yml` 若不生效，请检查 profile 那一份里是否已有 `- id: fishworld-buddy` 行，并以那边为准。
