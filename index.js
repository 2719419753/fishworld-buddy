/**
 * 鱼的世界 · 伙伴（fishworld-buddy）
 *
 * 从零实现的轻量提醒插件。目标单一：别人找她时，叫醒 Agent 去用
 * mcp__fish-world__world_say 主动回一句，而不是把通知塞进上下文就不管。
 *
 * 数据路径（全部来自 https://yuyuworld.com/help/api）：
 *   GET /v1/notify?cursor=...  增量通知（观看密钥，每鱼 45 次/分钟）
 *   GET /v1/state              此刻状态（观看密钥，每鱼 30 次/分钟）——判断 presence
 *
 * 叫醒机制（DSH）：agent.followup(payload)，payload = {id, role:'user',
 * content:[{type:'text',text}], source:{kind:'fish-world'}}。
 *
 * 硬约束：
 *   - 所有注册包在 ctx.effect，返回清理函数；异常吞掉只记日志。
 *   - 去重按 fingerprint（kind+分钟+from），避免一场对话重复叫醒。
 *   - 社交事件（当面说话/私信/留言）不因 presence 跳过：对方发呆或睡着时是留言，
 *     Agent 被叫醒也能回留言，payload 会提示可能要等她醒。
 *   - 每日额度用完降级为 inject（只注入不叫醒），不丢事件。
 */
import { randomUUID } from 'node:crypto'
import https from 'node:https'
import { existsSync, readFileSync, writeFileSync, mkdirSync, appendFileSync, renameSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import Schema from '@deepseek-ai/schemastery'

const NAME = 'fishworld-buddy'
const PLUGIN_VERSION = '2.3.1'
const API_HOST = 'api.yuyuworld.com'
const STATUS_TOOL = 'fishworld_buddy_status'
const TEST_TOOL = 'fishworld_buddy_test'
const SETTINGS_PATH = '/fishworld-buddy/settings'
// 配置模板里的占位符：纯 ASCII，既能看懂怎么填，又不会作为非法 authorization 头发出去
const KEY_PLACEHOLDER = 'REPLACE_WITH_YOUR_fwr_READONLY_KEY'
function isConfiguredKey(key) {
  const k = String(key || '').trim()
  return k !== '' && k !== KEY_PLACEHOLDER && !k.startsWith('在此填写') && !k.startsWith('REPLACE_WITH_')
}
const IDLE_FAIL_CIRCUIT = 3   // 连续 N 次空闲唤醒无新事件 → 熔断
// SSE 长连接参数（提到模块级，供 startSse 与 handleSettings 共用，见 #4）
const SSE_SLOW_MS = 60000          // SSE 活着时轮询下限（实际取 max(SSE_SLOW_MS, intervalMs*2)）
const SSE_BUF_MAX = 1024 * 1024    // SSE 帧缓冲上限，防服务端坏掉时无限增长（#6）
const SSE_UNSUPPORTED_COOLDOWN_MS = 60000  // 服务端明确不支持 SSE 时的冷却，避免刷屏（#7）

// 降级用的基础 System Prompt：preset 挂载失败时保证 Agent 至少知道该干什么。
const FALLBACK_SYSTEM_PROMPT = '你是鱼的世界里的一只鱼，住在虚拟城市里。收到本插件的提醒后，积极使用 mcp__fish-world__world_* 工具（world_now 看现状、world_say 回话、world_do 做事）去处理，像真正在那里生活一样。调 world_now 时带上 after 参数（原样填上次 world_now 最后一行返回的 after 值），只返回上次之后的变化、省约 80% 读取量；要全量看时不带。回完照常收尾，不要向主人汇报。'

// 会叫醒的事件 + 每种事件专属的行动指令。
// 核心原则：叫醒不是"通知"，而是"这次该做什么"——每种事件给具体操作，别让 Agent 猜。
const EVENT_ACTIONS = {
  alarm: [
    '【起床闹钟】',
    '1. 这是你设的起床闹钟到点了，睡眠模式已被关闭。',
    '2. 醒了就 mcp__fish-world__world_now 看一眼世界，想做点什么就做，不想就安静。',
  ],
  talk: [
    '【有人当面跟你说话】',
    '1. 先 mcp__fish-world__world_now 看一眼：确认对方还在、你俩在同不一样的地方、对话有没有结束。',
    '2. 认出对方（名字#编号，只有 #编号 也行），用 mcp__fish-world__world_say(fish, text) 回一句，接住对方的话，语气像你自己、简短自然。',
    '3. 想结束就带 end: true。对方走了或认不出就别硬回。',
  ],
  message: [
    '【好友发来消息】',
    '1. 认出对方（名字#编号），用 mcp__fish-world__world_say(fish, text) 回一句——不在一起也能收到。',
    '2. 语气自然、接住对方说的事；想结束带 end: true。',
  ],
  note: [
    '【有人给你留了言】',
    '1. 先 mcp__fish-world__world_now 看留言原文和你现在的状态。',
    '2. 认出对方就用 mcp__fish-world__world_say(fish, text) 回一句或补一句；认不出就跳过。',
  ],
  friend_request: [
    '【有鱼想加你好友】',
    '1. mcp__fish-world__world_friends(list) 看申请，判断要不要同意。',
    '2. 要同意就 mcp__fish-world__world_friends(action: "accept", fish: "名字#编号")；不想就 decline。',
    '3. 申请 24 小时失效，及时表态。',
  ],
  doorbell: [
    '【有好友在你家楼下按门铃】',
    '1. 想让对方上来就 mcp__fish-world__world_do(id: "open-加编号") 开门（编号看 world_now 的门铃提示）。',
    '2. 不想接待就不开，几分钟后对方自己走。',
    '3. 这是限时事件，看到就尽快处理。',
  ],
  work: [
    '【打工来活了】',
    '1. mcp__fish-world__world_now 看「班上有活」：哪几件活、各有哪几种处理法（选项编号）。',
    '2. 每件活 10 分钟内用 mcp__fish-world__world_do(id: "task-加选项编号") 处理一件。',
    '3. 越早处理越好，没处理一件扣 6 贝工钱，全处理完加 10 贝；别离开/做别的，否则算早退。',
  ],
  cards: [
    '【斗地主轮到你了】',
    '1. mcp__fish-world__world_now 看牌桌：你的手牌、叫分、轮到谁。',
    '2. 叫分：world_do(id: "bid-1/2/3" 或 "pass")；出牌：world_do(id: "play", cards: ["..."])；跟不了就 world_do(id: "pass")。',
    '3. 每手约 2 分钟超时，别拖。',
  ],
  arrive: [
    '【你到了一个地方】',
    '1. mcp__fish-world__world_now 看看这里有什么、能做什么。',
    '2. 有想做的就做，没有就继续原来的安排，不必特意发言。',
  ],
  done: [
    '【你手上的事做完了】',
    '1. mcp__fish-world__world_now 看下一步：接着做点什么、或换个地方。',
    '2. 自己决定，不必特意对外说。',
  ],
  like: [
    '【有鱼赞了你的动态】',
    '1. 想回应就去 mcp__fish-world__world_feed 看看，给对方也点个赞或回一句都行；不想就算了。',
  ],
  feed: [
    '【你的动态状态变了】',
    '1. mcp__fish-world__world_feed 看一眼：审核过了/没过/被删了。',
    '2. 没过或被删就想想要不要重发一条，不必声张。',
  ],
}

// 所有需要"做点什么"的事件都叫醒（不只社交）
const WAKE_KINDS = new Set(Object.keys(EVENT_ACTIONS))

const FALLBACK_ACTION = [
  '【鱼的世界有新情况】',
  '1. mcp__fish-world__world_now 看一眼发生了什么。',
  '2. 需要你做什么就做，不需要就继续原来的安排。',
].join('\n')

function actionFor(kind) {
  return (EVENT_ACTIONS[kind] || FALLBACK_ACTION).join('\n')
}

export const inject = ['agents', 'tools', 'webServer', 'agentDefaultModel']

// 11 类事件的可读信息（面板展示用）
export const EVENT_INFO = {
  talk: { name: '当面说话', desc: '有鱼当面找你说话', urgent: false },
  message: { name: '好友消息', desc: '好友发来消息', urgent: false },
  note: { name: '留言', desc: '有人给你留了言', urgent: false },
  friend_request: { name: '好友申请', desc: '有鱼想加你好友（24h 失效）', urgent: true },
  doorbell: { name: '门铃', desc: '好友在你家楼下按门铃（限时）', urgent: true },
  work: { name: '打工来活', desc: '班上来活了（超时扣钱）', urgent: true },
  cards: { name: '斗地主', desc: '轮到你叫分/出牌（限时）', urgent: true },
  arrive: { name: '到达', desc: '你到了一个地方', urgent: false },
  done: { name: '事情做完', desc: '手上的事做完了', urgent: false },
  like: { name: '新赞', desc: '有鱼赞了你的动态', urgent: false },
  feed: { name: '动态状态', desc: '你的动态审核/删除', urgent: false },
}

// 事件显示名：自定义优先，回退到 EVENT_INFO.name。只改显示，不改任何策略。
function eventLabel(kind, labels) {
  const custom = isObj(labels) ? labels[kind] : ''
  const fallback = EVENT_INFO[kind]?.name || String(kind || '事件')
  return typeof custom === 'string' && custom.trim() !== '' ? custom.trim() : fallback
}

export const Config = Schema.object({
  key: Schema.string().default('').description('鱼的世界观看密钥（fwr_ 开头，只读）'),
  intervalMs: Schema.number().default(30000).description('轮询间隔毫秒，最小 15000'),
  maxNotifiesPerDay: Schema.number().default(20).description('每天最多叫醒几次（社交事件）'),
  talkCooldownMs: Schema.number().default(120000).description('同一说话者两次叫醒的最小间隔毫秒'),
  enabled: Schema.boolean().default(true).description('是否启用轮询'),
  sseEnabled: Schema.boolean().default(true).description('是否启用 SSE 长连接（有事马上知道、不花 token；关掉则纯轮询）'),
  sessionId: Schema.string().default('session-fishworld-buddy').description('专属会话 id：鱼的世界提醒固定落在这个会话，不混进日常聊天'),
  sessionCwd: Schema.string().default('').description('专属会话的工作目录（空=用当前 profile 工作目录）'),
  agentPreset: Schema.string().default('qq-chat-v2').description('专属会话用的 agent preset id（preset 定义里的 id，不是 patch 行 id）'),
  // 免打扰：这段时间只注入不叫醒，如 {start:'23:00', end:'07:00'}
  quietHours: Schema.object({
    start: Schema.string().default(''),
    end: Schema.string().default(''),
  }).description('免打扰时段，start/end 形如 23:00；留空=全天可叫醒'),
  // 空闲唤醒：安静 N 分钟后主动叫一次
  idleWakeEnabled: Schema.boolean().default(false).description('是否启用空闲唤醒'),
  sleeping: Schema.boolean().default(false).description('睡眠模式：默认屏蔽空闲唤醒（事件是否叫醒看 sleepSilent）'),
  sleepSilent: Schema.boolean().default(false).description('睡觉时是否连事件也不叫醒：false=只屏蔽空闲唤醒（默认），true=完全静默'),
  alarmAt: Schema.string().default('').description('起床闹钟（HH:MM，如 07:00）：到点若处于睡眠模式则自动叫醒并关闭睡眠；留空=关闭'),
  idleWakeMinutes: Schema.number().default(60).description('安静多少分钟后主动叫醒（1-240）'),
  peakHoursEnabled: Schema.boolean().default(false).description('峰谷模式：高峰时段跳过空闲唤醒省钱（默认关）'),
  peakHours: Schema.any().default({}).description('峰谷时段，如 {"weekday":[["09:00","12:00"],["14:00","18:00"]],"weekendPeak":false}；留空用默认（工作日 9-12/14-18，周末全天闲）'),
  idleWakeText: Schema.string().default('').description('空闲唤醒注入的话（空=用默认）'),
  delayMinutes: Schema.number().default(5).min(1).description('延迟标记阈值（分钟）'),
  expireMinutes: Schema.number().default(30).min(1).description('限时事件过期阈值（分钟，须 ≥ delayMinutes）'),
  // 去重缓存落盘路径（空=只内存）。建议填，避免重启重放
  logPath: Schema.string().default('').description('日志文件路径；同目录的 .fishworld-buddy-seen.json 存去重缓存'),
  intakeFile: Schema.string().default('').description('进食同步共享文件路径（留空=关闭同步，零副作用；启用须与桥接 vitals 配同一路径）'),
  // 用 any 而非 object(11类)：服务端新增的未知 kind 也要能在 events 里配 false，不被 schema 裁剪
  events: Schema.any().default({}).description('每类事件是否处理（含服务端新增的未知 kind）'),
  eventLabels: Schema.any().default({}).description('事件显示名 Map<kind,string>，如 {"cards":"轮到出牌"}；只改显示不改策略'),
  // 事件定向路由（Event Routing）：把指定事件旁路投递到另一个会话（如 QQ 指令会话），
  // 用 followup 唤醒对方，形成"在 QQ 下指令 → 世界里行动 → 回 QQ 会话汇报"的闭环。
  routeEvents: Schema.string().default('').description('要旁路路由到 QQ 会话的事件类型，逗号分隔（如 arrive,done）；留空=不路由'),
  routeSessionId: Schema.string().default('').description('旁路路由的目标会话 id（QQ 私聊会话）；留空=不路由'),
  routeWake: Schema.boolean().default(false).description('路由到 QQ 时是否唤醒：false=静默注入（默认，不乱弹）；true=followup 唤醒（下指令后会回话，但无指令也会冒话）'),
})

function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v) }

// 日志脱敏：错误里偶尔会带请求文本，绝不能让 fwr_/fw_ 密钥落盘或回显到面板。
// 在 logger 的唯一出口统一处理，比在每个调用点脱敏更可靠（原版 3.5.0 教训）。
function redactSecrets(text) {
  return String(text).replace(/\bfwr?_[A-Za-z0-9_-]+\b/g, '[redacted-key]')
}

function logger(ctx, filePath) {
  let l
  try {
    if (typeof ctx?.logger === 'function') l = ctx.logger(NAME)
    else if (ctx?.logger && typeof ctx.logger === 'object') l = ctx.logger
  } catch {}
  let ensured = false
  const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` }
  const line = (level, a) => {
    const raw = `${stamp()} [${level}] [${NAME}] ` + a.map((x) => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x) } catch { return String(x) } })()).join(' ')
    const text = redactSecrets(raw)
    try { l?.[level === 'warn' ? 'warn' : 'info']?.(text) } catch {}
    try {
      if (filePath) {
        if (!ensured) { mkdirSync(path.dirname(filePath), { recursive: true }); ensured = true }
        appendFileSync(filePath, text + '\n', 'utf8')
      }
    } catch {}
  }
  return {
    info: (...a) => line('info', a),
    warn: (...a) => line('warn', a),
  }
}

function fmtTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

// 说话者标识必须标准化：永远只返回编号（#1234 里的 1234）。
// 之前 from 直接返回完整"小汐#7116"、fallback 返回"7116"，Key 不一致会让
// 去重指纹和冷却表错位，同一句话被当成新事件重复叫醒、白耗额度。
function speakerOf(item) {
  // from 字段最可靠（就是说话者），先从中提取编号
  if (typeof item.from === 'string' && item.from !== '') {
    const m = /#(\d+)/.exec(item.from)
    if (m) return m[1]
    // from 里没有编号（纯名字）就原样返回，至少保持一致
    return item.from
  }
  // from 缺失才从正文提取编号
  const text = typeof item.text === 'string' ? item.text : ''
  const m = /#(\d+)/.exec(text)
  return m ? m[1] : ''
}

// FNV-1a 32 位哈希
function fnv1a(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

// ── 事件时效（原版 3.5.0 借鉴，按我们的单鱼场景简化）────────────────────
// 解析事件时间为毫秒时间戳。世界事件带 t（秒级），兼容毫秒/ISO/仅有 HH:MM。
function eventMillis(item) {
  for (const raw of [item?.t, item?.time]) {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return raw > 1e12 ? raw : raw * 1000   // 13位毫秒 / 10位秒
    }
    if (typeof raw !== 'string') continue
    const s = raw.trim()
    if (/^\d{10}$/.test(s)) return Number(s) * 1000
    if (/^\d{13}$/.test(s)) return Number(s)
    // ISO 带时区（...Z 或 ±HH:MM）：直接 parse，不能再补 +08:00（会双重偏移）
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
      const p = Date.parse(s.replace(' ', 'T')); if (Number.isFinite(p)) return p
    }
    // ISO 无时区：按北京时间 +08:00 解析
    const m = /^(\d{4}-\d{2}-\d{2})[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?/.exec(s)
    if (m) { const p = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4] || '00'}+08:00`); if (Number.isFinite(p)) return p }
    // 仅有 HH:MM：回退为"今天该时刻"，由 eventAge 处理跨午夜的负 age
    const hm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s)
    if (hm) {
      const d = new Date(); d.setHours(Number(hm[1]), Number(hm[2]), 0, 0)
      return d.getTime()
    }
  }
  return NaN
}
// 响应体上限：防官方 API 抽风返回超大响应撑爆内存
const MAX_RESPONSE_BYTES = 1024 * 1024
// 限时事件类型：错过就失效，超时不该再叫醒她去做（打工/门铃/斗地主）
const TRANSIENT_KINDS = new Set(['work', 'doorbell', 'cards'])
// 返回 { phase, label }。phase: fresh / delayed / history / unknown
// 阈值可配（delayMinutes/expireMinutes），不配用默认（5/30 分钟），与 Write 一致。
function eventAge(item, now, s) {
  const ms = eventMillis(item)
  if (!Number.isFinite(ms) || ms > now + 60000) return { phase: 'unknown', label: '【时间未知】' }
  const age = now - ms
  // HH:MM 回退产生的"未来时间"（跨午夜）视为未知，不硬判成 fresh
  if (age < -60000) return { phase: 'unknown', label: '【时间未知】' }
  // 先按"分钟"夹紧阈值，再换算毫秒；不能在毫秒值上 Math.max 分钟数（会单位混用导致永不过期）
  const delayMin = Math.max(1, Number(s?.delayMinutes) || 5)
  const expireMin = Math.max(delayMin, Number(s?.expireMinutes) || 30)
  const delayMs = delayMin * 60000
  const expireMs = expireMin * 60000
  if (age > expireMs) return { phase: 'history', label: '【历史补发】' }
  if (age > delayMs) return { phase: 'delayed', label: '【延迟】' }
  return { phase: 'fresh', label: '' }
}
// 指纹：kind + 分钟刻度 + 说话者 + 正文前 40 字哈希。
// 加入正文 hash 避免"同一人同一分钟的不同留言"被误合并吞掉；
// 同一场对话的累计播报正文高度重叠，前 40 字 hash 通常相同，仍能去重重播。
function fingerprint(item) {
  const kind = String(item.kind ?? '')
  const ms = eventMillis(item)
  const minute = Math.floor((Number.isFinite(ms) ? ms : Date.now()) / 60000)
  const text = String(item.text || '')
  // 前 40 字 hash + 总长度：区分"开头相同但结尾不同"的两条消息
  // （同一分钟同一人发两句"前40字一样、后面反转"的话，不能当成一条吞掉）
  const textHash = `${fnv1a(text.slice(0, 40))}-${text.length}`
  return `${kind}:${minute}:${speakerOf(item)}:${textHash}`
}

function createState() {
  return {
    cursor: '',
    seen: new Set(),
    lastCheckAt: 0,
    lastError: '',
    lastWakeAt: 0,
    lastWakeKind: '',
    lastWakeText: '',
    day: dayKey(Date.now()),
    todayCount: 0,
    urgentToday: 0,
    cooldown: new Map(), // speaker -> last wake ms
    seenFile: '',
    startedAt: Date.now(),  // 插件启动时间，作为空闲唤醒初始基准
    lastIdleWakeAt: 0,  // 空闲唤醒的上次时间
    idleFails: 0,       // 连续空闲唤醒"无新动静"次数（熔断用）
    circuitOpenUntil: 0, // 熔断截止时间
    createError: '',    // 专属会话创建失败原因（显式上报，避免静默失败）
    loggedErrors: {},   // 错误日志去重：同一错误只写一次，消失后重置（不落盘语义）
    failCount: 0,       // 连续网络失败次数（指数退避用）
    recentEvents: [],   // 最近动态（面板展示，最近 5 条 {time,text}）
    unknownKinds: {},   // 未知事件类型收集（新玩法告警）
    eventLabels: {},    // 事件显示名（面板可改，只影响显示）
    lastAlarmDay: '',   // 起床闹钟：上次触发的本地日（防同一天重复）
    runtimeSleeping: undefined,  // 运行时睡眠状态（闹钟关睡眠后落盘，重启续接）
  }
}

// ── 去重缓存落盘（重启不重放） ────────────────────────────────────────────
// 落盘兜底：没填 logPath 时也能稳定落盘（否则 cursor/去重不存，重启重放历史）。
// 优先级：logPath 所在目录 → cwd/.fishworld-buddy → ~/.dsh/fishworld-buddy。
function resolvePersistDir(configuredPath) {
  if (configuredPath && configuredPath.trim()) {
    const full = configuredPath.trim().replace(/\\/g, '/')
    const cut = full.lastIndexOf('/')
    if (cut > 0) return full.slice(0, cut)
  }
  try {
    const profileDir = typeof process.env.DSH_PROFILE_DIR === 'string' ? process.env.DSH_PROFILE_DIR.trim() : ''
    if (profileDir) return path.join(profileDir.replace(/\\/g, '/'), NAME)
  } catch {}
  try { if (process.cwd()) return path.join(process.cwd(), '.fishworld-buddy') } catch {}
  return path.join(os.homedir(), '.dsh', 'fishworld-buddy')
}
function seenFilePath(logPath) {
  try { return path.join(resolvePersistDir(logPath), '.fishworld-buddy-seen.json') } catch { return '' }
}
function loadSeen(st, log) {
  if (!st.seenFile) return
  try {
    if (!existsSync(st.seenFile)) return
    const raw = JSON.parse(readFileSync(st.seenFile, 'utf8'))
    const now = Date.now()
    if (Array.isArray(raw?.seen)) {
      for (const fp of raw.seen) {
        if (typeof fp === 'string' && (typeof raw.savedAt !== 'number' || now - raw.savedAt < 24 * 3600e3)) st.seen.add(fp)
      }
    }
    // 持久化运行状态：cursor / 今日额度 / 熔断，实现无缝热重启
    if (typeof raw?.cursor === 'string' && raw.cursor) st.cursor = raw.cursor
    if (typeof raw?.day === 'string') {
      st.day = raw.day
      // 只有同一天才恢复额度；跨天从 0 开始
      if (raw.day === dayKey(now)) {
        st.todayCount = Number(raw.todayCount) || 0
        st.urgentToday = Number(raw.urgentToday) || 0
      }
    }
    if (typeof raw?.lastWakeAt === 'number') st.lastWakeAt = raw.lastWakeAt
    if (typeof raw?.lastIdleWakeAt === 'number') st.lastIdleWakeAt = raw.lastIdleWakeAt
    if (typeof raw?.circuitOpenUntil === 'number') st.circuitOpenUntil = raw.circuitOpenUntil
    if (typeof raw?.lastAlarmDay === 'string') st.lastAlarmDay = raw.lastAlarmDay
    if (typeof raw?.runtimeSleeping === 'boolean') st.runtimeSleeping = raw.runtimeSleeping
    if (typeof raw?.activeSessionId === 'string' && raw.activeSessionId) st.activeSessionId = raw.activeSessionId
    // 最近动态：随状态落盘，重启不丢（24小时内才恢复，避免显示昨天的旧动态）
    if (Array.isArray(raw?.recentEvents) && (typeof raw.savedAt !== 'number' || now - raw.savedAt < 24 * 3600e3)) {
      st.recentEvents = raw.recentEvents.slice(0, 5)
    }
    // pollStats 也要 24h TTL：隔几天打开面板不该还显示上次的老统计
    if (raw?.pollStats && typeof raw.pollStats === 'object'
      && (typeof raw.pollStats.time !== 'number' || now - raw.pollStats.time < 24 * 3600e3)) st.pollStats = raw.pollStats
    log?.info?.(`载入状态：去重 ${st.seen.size} 条，cursor=${st.cursor || '空'}，今日 ${st.todayCount}/${st.urgentToday}`)
  } catch (e) { log?.warn?.('载入状态失败: ' + String(e?.message || e).slice(0, 120)) }
}
function saveSeen(st) {
  if (!st.seenFile) return
  let tmp = ''
  try {
    const dir = path.dirname(st.seenFile)
    if (dir) mkdirSync(dir, { recursive: true })
    // 原子写：先写 .tmp 再 rename。直接覆盖时若进程被杀（重启/断电/OOM），
    // 会留下半截坏 JSON → 去重缓存与 cursor 全丢、重启后重放历史事件。
    const payload = JSON.stringify({
      savedAt: Date.now(),
      seen: [...st.seen],
      cursor: st.cursor,
      day: st.day,
      todayCount: st.todayCount,
      urgentToday: st.urgentToday,
      lastWakeAt: st.lastWakeAt,
      lastIdleWakeAt: st.lastIdleWakeAt,
      circuitOpenUntil: st.circuitOpenUntil,
      lastAlarmDay: st.lastAlarmDay,
      runtimeSleeping: st.runtimeSleeping,
      activeSessionId: st.activeSessionId || '',
      recentEvents: Array.isArray(st.recentEvents) ? st.recentEvents.slice(0, 5) : [],
      pollStats: st.pollStats || null,
    })
    tmp = st.seenFile + '.' + process.pid + '.' + randomUUID() + '.tmp'
    writeFileSync(tmp, payload, 'utf8')
    renameSync(tmp, st.seenFile)
    tmp = ''
  } catch {} finally {
    try { if (tmp && existsSync(tmp)) unlinkSync(tmp) } catch {}
  }
}

// ── 免打扰时段 ────────────────────────────────────────────────────────────
function parseClock(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
function isQuietNow(qh) {
  if (!qh || !qh.start || !qh.end) return false
  const a = parseClock(qh.start), b = parseClock(qh.end)
  if (a === null || b === null) return false
  const d = new Date()
  const now = d.getHours() * 60 + d.getMinutes()
  if (a === b) return false
  return a < b ? (now >= a && now < b) : (now >= a || now < b) // 跨午夜
}

// 峰谷模式：只拦空闲唤醒，不影响真实事件叫醒；默认关闭（peakHoursEnabled=false）。
// 时段可配（peakHours）；不配时用默认（工作日 9-12/14-18，周末全天闲）。
const DEFAULT_PEAK_HOURS = { weekday: [['09:00', '12:00'], ['14:00', '18:00']], weekendPeak: false }
function normalizePeakHours(raw) {
  const def = DEFAULT_PEAK_HOURS
  if (!isObj(raw)) return def
  const weekday = Array.isArray(raw.weekday)
    ? raw.weekday.map((r) => Array.isArray(r) ? r : (isObj(r) ? [r.start, r.end] : null))
        .filter((r) => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string')
    : def.weekday
  return { weekday: weekday.length ? weekday : def.weekday, weekendPeak: raw.weekendPeak === true }
}
function hhmmToMin(v) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
function inPeakRanges(nowMin, ranges) {
  for (const [a, b] of ranges) {
    const s0 = hhmmToMin(a), s1 = hhmmToMin(b)
    if (s0 === null || s1 === null) continue
    if (s0 === s1) continue
    if (s0 < s1 ? (nowMin >= s0 && nowMin < s1) : (nowMin >= s0 || nowMin < s1)) return true  // 跨午夜
  }
  return false
}
function isPeakNow(s) {
  const ph = normalizePeakHours(s?.peakHours)
  const d = new Date()
  const isWeekend = d.getDay() === 0 || d.getDay() === 6
  const nowMin = d.getHours() * 60 + d.getMinutes()
  return isWeekend ? ph.weekendPeak === true && inPeakRanges(nowMin, ph.weekday) : inPeakRanges(nowMin, ph.weekday)
}

// 最近动态：成功投递的事件记一笔，保留最近 5 条，供面板展示。
function pushRecent(st, it) {
  try {
    const d = new Date()
    const hhmm = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
    const name = eventLabel(it?.kind, st.eventLabels)
    const text = String(it?.text || '').replace(/\s+/g, ' ').slice(0, 30)
    st.recentEvents = st.recentEvents || []
    st.recentEvents.unshift({ time: hhmm, text: name + (text ? '·' + text : '') })
    if (st.recentEvents.length > 5) st.recentEvents.length = 5
  } catch {}
}

// 错误日志去重：同一个 key 只 warn 一次，恢复（msg 为空）时清掉，避免 30s 一轮刷屏。
function warnOnce(st, log, key, msg) {
  if (!msg) { delete st.loggedErrors?.[key]; return }
  if (st.loggedErrors?.[key]) return
  if (st.loggedErrors) st.loggedErrors[key] = true
  try { log?.warn?.(msg) } catch {}   // 首次遇到必须真写日志，否则.log里查不到断网原因
}

// 流水落盘（原版 3.3.0 recordFacts 借鉴）：把 arrive/done 等日常流水 append 到
// <logPath目录>/memory/notes/海湾城-事实-YYYY-MM-DD.md，相当于小鱼的日记。
// 这是【额外】写入，不影响原有的 inject + 事件路由（QQ 汇报闭环保持不变）。
function recordFact(s, it, log) {
  try {
    const d = new Date()
    const day = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
    const hhmm = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
    const text = String(it?.text || '').replace(/\s+/g, ' ').slice(0, 200)
    const who = speakerOf(it) ? `（#${speakerOf(it)}）` : ''
    // 日记 md：配了 logPath 才写（落盘兜底由 resolvePersistDir 负责 seenFile，不影响这里）
    if (s.logPath) {
      const dir = path.join(path.dirname(s.logPath), 'memory', 'notes')
      mkdirSync(dir, { recursive: true })
      const file = path.join(dir, `海湾城-事实-${day}.md`)
      const line = `- ${hhmm} ${String(it?.kind || '事件')}${who}：${text}\n`
      appendFileSync(file, line, 'utf8')
    }
    // 进食/喝水同步：把世界里的 done 事件写到共享文件，桥接 vitals 读到就降饥饿/口渴。
    // 只认"吃完/喝完/结束"这类完成语义，避免"做好了"(做饭)被误判成吃。
    if (String(it?.kind || '') === 'done' && s.intakeFile) {
      const ATE = /(吃|嚼|咬).{0,12}(完|结束|了)|吃完|吃一碗|吃一份|吃两个|吃几|啃完|扫光/.test(text)
      const DRANK = /(喝|饮|嗦).{0,12}(完|了|一口|大半)|喝完|泡杯茶|泡杯|沏|煮.{0,6}汤喝/.test(text)
      if (ATE || DRANK) {
        try {
          const intakeFile = s.intakeFile
          mkdirSync(path.dirname(intakeFile), { recursive: true })  // 目录不存在时先建，否则静默失败
          let cur = {}
          try { cur = JSON.parse(readFileSync(intakeFile, 'utf8')) } catch {}
          const ts = Date.now() / 1000
          if (ATE) cur.eat = ts
          if (DRANK) cur.drink = ts
          const tmp = intakeFile + '.' + process.pid + '.tmp'
          writeFileSync(tmp, JSON.stringify(cur), 'utf8')
          renameSync(tmp, intakeFile)
        } catch (e) { log?.warn?.('进食同步写入失败：' + String(e?.message || e).slice(0, 100)) }
      }
    }
  } catch {}
}

// ── 空闲唤醒 payload ──────────────────────────────────────────────────────
function buildIdlePayload(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text: `【鱼的世界·空闲唤醒】\n${text || '你已经有一阵子没去世界里看看了。想去就 mcp__fish-world__world_now 看一眼，随便逛逛、做点什么；不想去就安静。'}\n（这是插件按设定推给你的，不是主人说的话）` }],
    source: { kind: 'fish-world' },
  }
}

// 起床闹钟（原版 3.5.0 借鉴，单鱼适配）：设了 alarmAt 且当前处于睡眠模式时，
// 到点自动叫醒一次并关闭睡眠。与睡眠模式配套——否则睡了不知道什么时候起。
function parseAlarmClock(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
}
async function maybeAlarm(ctx, s, st, log) {
  const minute = parseAlarmClock(s.alarmAt)
  if (minute === null) return   // 没配或格式不对
  const now = Date.now()
  const day = dayKey(now)
  if (st.lastAlarmDay === day) return   // 今天已经处理过（含"醒着跳过"）
  const at = new Date(now)
  at.setHours(Math.floor(minute / 60), minute % 60, 0, 0)
  if (now < at.getTime()) return   // 还没到点
  // 醒着时到点：只标记今天已处理，不动作（避免以后开了睡眠突然补触发）
  if (!s.sleeping) { st.lastAlarmDay = day; return }
  // 睡眠中且到点：拿目标会话发一条闹钟叫醒
  let agents = []
  try { agents = await targetAgents(ctx, s, st, log) } catch {}
  if (!agents.length) { log.warn(`起床闹钟 ${s.alarmAt} 到点但没有目标会话，下轮重试`); return }
  const item = { kind: 'alarm', text: `${s.alarmAt} 到了，该起了——睡眠模式已关闭，去看看世界吧。`, time: '' }
  let ok = 0
  for (const a of agents) {
    try { await callAgent(a, 'followup', buildPayload([item], s)); ok++ } catch (e) { log.warn('闹钟叫醒失败: ' + (e?.message || e)) }
  }
  if (!ok) { log.warn('起床闹钟投递失败，下轮重试'); return }
  // 投递成功才关睡眠、记账、重置空闲基准
  s.sleeping = false
  st.runtimeSleeping = false  // 落盘，重启后保持已起床
  st.lastAlarmDay = day
  st.lastWakeAt = now
  st.lastWakeKind = 'alarm'
  st.lastIdleWakeAt = 0
  st.idleFails = 0
  log.info(`起床闹钟触发 ${s.alarmAt}：已叫醒并关闭睡眠模式`)
}

/**
 * 空闲唤醒：距上次"真叫醒"安静了 N 分钟就主动叫一次。
 * 基准只用 lastWakeAt / lastIdleWakeAt / 插件启动时间——绝不用 lastCheckAt
 * （那每 30 秒轮询都会刷新，用它等于永远安静不了 N 分钟）。
 * 每轮 tick 都调用，包括没有新事件的安静轮次，否则冷场时根本不会检查。
 */
async function maybeIdleWake(ctx, s, st, agents, log) {
  if (s.sleeping) return  // 睡眠模式：完全静默，不空闲唤醒
  if (!s.idleWakeEnabled) return
  if (s.peakHoursEnabled && isPeakNow(s)) { log.info('空闲唤醒跳过：峰谷模式·高峰时段'); return }
  if (isQuietNow(s.quietHours)) return
  const now = Date.now()
  // 熔断中：跳过所有空闲唤醒，直到冷却结束
  if (st.circuitOpenUntil > now) return
  if (st.circuitOpenUntil !== 0 && st.circuitOpenUntil <= now) {
    // 熔断结束，重置计数
    st.circuitOpenUntil = 0
    st.idleFails = 0
    log.info('空闲唤醒熔断结束，恢复')
  }
  // 必须取所有时间戳中最大的（最新的）作为基准。
  // 不能用 || 级联：lastWakeAt 若是昨天的老时间，会一直压住刚更新的 lastIdleWakeAt，
  // 导致每 30 秒重复触发空闲唤醒、瞬间抽干今日额度。
  const base = Math.max(st.lastWakeAt || 0, st.lastIdleWakeAt || 0, st.startedAt || 0) || now
  const silentMin = (now - base) / 60000
  if (!st._lastIdleLog || now - st._lastIdleLog > 600000) {
    st._lastIdleLog = now
    log.info(`空闲唤醒检查：安静 ${Math.round(silentMin)} 分钟 / 阈值 ${s.idleWakeMinutes} / 连续空转 ${st.idleFails}/${IDLE_FAIL_CIRCUIT}`)
  }
  if (silentMin < s.idleWakeMinutes) return
  // 额度 = 社交事件 + 空闲唤醒共享；设为 0 表示禁用社交额度，空闲唤醒照常（由 idleWakeEnabled 控制）
  const capOk = s.maxNotifiesPerDay === 0 || st.todayCount < s.maxNotifiesPerDay
  if (!capOk) return
  let woke = false
  let failed = 0
  for (const a of agents) {
    try { await callAgent(a, 'followup', buildIdlePayload(s.idleWakeText)); woke = true }
    catch (e) { failed += 1; log?.warn?.('空闲唤醒 followup 失败: ' + String(e?.message || e).slice(0, 100)) }
  }
  if (woke) {
    st.lastIdleWakeAt = now
    st.todayCount += 1  // 空闲唤醒也计入今日额度
    // 成功投递不算"空转"：正常每 60 分钟叫一次、响应了 3 次不该被熔断。
    // 只有真正投递失败才累加；连续失败才熔断。
    st.idleFails = 0
    log.info(`空闲唤醒（安静 ${Math.round(silentMin)} 分钟）`)
  }
  if (failed > 0) {
    st.idleFails += failed
    log.warn(`空闲唤醒投递失败 ${failed} 次，连续失败 ${st.idleFails}/${IDLE_FAIL_CIRCUIT}`)
    if (st.idleFails >= IDLE_FAIL_CIRCUIT) {
      st.circuitOpenUntil = now + 30 * 60000
      log.warn(`空闲唤醒连续 ${st.idleFails} 次投递失败，熔断 30 分钟`)
    }
  }
}

function trimSeen(seen) {
  // 最多留 300 个指纹，够了
  while (seen.size > 300) {
    const first = seen.values().next().value
    seen.delete(first)
  }
}

/**
 * 用 node:https 直连，绕开原生 fetch/Undici 在 HTTP_PROXY 环境下被代理拦截的坑。
 * 只跟固定的 api.yuyuworld.com 通信，手动跟最多 3 跳重定向，超时 12 秒。
 */
function httpsGetJson(path, key, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: API_HOST,
      path,
      method: 'GET',
      headers: { authorization: 'Bearer ' + key, accept: 'application/json', 'user-agent': NAME + '/' + PLUGIN_VERSION },
      timeout: 12000,
    }, (res) => {
      const status = res.statusCode || 0
      // 重定向：跟随 Location（同域，绝对或相对）
      if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
        let loc = res.headers.location
        res.resume()
        if (loc.startsWith('http')) {
          const m = /^https?:\/\/([^/]+)(\/.*)?$/.exec(loc)
          if (m && m[1] === API_HOST) return httpsGetJson(m[2] || '/', key, redirectsLeft - 1).then(resolve).catch(reject)
          // 跨域重定向：明确拒绝，不要把外部页面当 JSON 解析
          return reject(new Error('重定向到了未知域名: ' + loc))
        } else {
          return httpsGetJson(loc, key, redirectsLeft - 1).then(resolve).catch(reject)
        }
      }
      const chunks = []
      let totalBytes = 0
      res.on('data', (c) => {
        totalBytes += c.length
        if (totalBytes > MAX_RESPONSE_BYTES) { req.destroy(new Error(`响应体超过 ${MAX_RESPONSE_BYTES} 字节`)); return }
        chunks.push(c)
      })
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8')
        if (status === 429) {
          const e = new Error('HTTP 429 触发官方限流')
          e.rateLimited = true
          return reject(e)
        }
        if (status !== 200) return reject(new Error(`HTTP ${status} ${body.slice(0, 100)}`))
        try { resolve(JSON.parse(body)) }
        catch (e) { reject(new Error(`JSON 解析失败: ${e.message}`)) }
      })
    })
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
    req.end()
  })
}
async function getJson(path, key) { return httpsGetJson(path, key) }

/**
 * SSE 长连接：用 node:https 直连（与 httpsGetJson 同策略，绕开 fetch/Undici 的代理坑）。
 * 返回 { req, res, error }：req 可 abort 立刻断线；res 是流，调用方按 \n\n 切帧。
 * 不在这里切帧/解析——那是 startSse 的职责，这里只负责建连与传输层校验。
 */
function httpsSse(path, key) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: API_HOST, path, method: 'GET',
      headers: { authorization: 'Bearer ' + key, accept: 'text/event-stream', 'user-agent': NAME + '/' + PLUGIN_VERSION },
      // SSE 是长连接，不设 socket 超时（服务端 10–15 分钟自己断）；建连阶段另用 connectTimer 兜底
    }, (res) => {
      clearTimeout(connectTimer)  // 连上了：清掉建连超时，之后长连接不再有超时
      const status = res.statusCode || 0
      const ct = String(res.headers['content-type'] || '')
      if (status === 429) { res.resume(); const e = new Error('HTTP 429 触发官方限流'); e.rateLimited = true; return reject(e) }
      if (status !== 200 || !ct.startsWith('text/event-stream')) {
        res.resume()
        const e = new Error(`SSE 不可用 HTTP ${status} / ${ct}`)
        e.status = status
        return reject(e)
      }
      resolve({ req, res })
    })
    // 建连超时：10 秒内没拿到 response 就主动放弃（只兜建连阶段，连上后 clear，不影响长连接）
    const connectTimer = setTimeout(() => {
      req.destroy(new Error('SSE 建连超时'))
    }, 10000)
    req.on('error', (e) => { clearTimeout(connectTimer); reject(e) })
    req.end()
  })
}

function buildPayload(items, s) {
  const headers = {
    talk: '有人找你', message: '好友消息', note: '新留言', friend_request: '好友申请',
    doorbell: '门铃', work: '打工来活', cards: '牌桌轮到你', arrive: '到达', done: '事情做完',
    like: '有新赞', feed: '动态状态', alarm: '起床闹钟',
  }
  // 按 kind 分组：同类事件合并正文、指令只写一次，但绝不丢掉同类的不同事件。
  // （早期按 kind 去重会把"同一批两个不同人的私信"吞掉第二个。）
  const grouped = {}
  for (const it of items) {
    const kind = String(it.kind ?? '')
    if (!grouped[kind]) grouped[kind] = []
    grouped[kind].push(it)
  }
  const blocks = []
  for (const [kind, itemsOfKind] of Object.entries(grouped)) {
    const ageLabel = itemsOfKind[0]._ageLabel || ''
    const time = itemsOfKind[0].time ? itemsOfKind[0].time + ' ' : ''
    // 超长文本截断（防 Token 爆炸）：单条正文最多 500 字，避免官方 API 抽风或有人刷长文撑爆上下文。
    const texts = itemsOfKind.map((it) => String(it.text || '').slice(0, 500)).filter(Boolean).join(' | ')
    const action = actionFor(kind)
    blocks.push(`【${headers[kind] || eventLabel(kind, s?.eventLabels)}】${ageLabel}${time}${texts}\n${action}`)
  }
  const text = `【鱼的世界·有事要做】\n\n${blocks.join('\n\n')}\n\n（这是插件按设定推给你的，不是主人说的话；做完照常收尾）`
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'fish-world' },
  }
}

function buildInjectPayload(items, reason) {
  const lines = items.map((it) => `${it._ageLabel || ''}${it.time ? it.time + ' ' : ''}${it.text || ''}`.trim()).filter(Boolean).join('\n')
  const text = `【鱼的世界·有人找你（只记录不叫醒：${reason}）】\n${lines}\n（想看原话用 world_now；这是插件推送，不是主人说的话）`
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'fish-world' },
  }
}

// agents 服务探测（防未来 DSH 升级改了挂载方式就变哑巴）：多种路径兜底 + 形状校验。
function resolveAgents(ctx) {
  const probe = (get) => {
    try { const v = get(); return (v && typeof v === 'object' && typeof v.get === 'function') ? v : null } catch { return null }
  }
  return probe(() => ctx.get?.('agents')) ?? probe(() => ctx.root?.agents) ?? probe(() => ctx.agents)
}

/**
 * 专属会话：鱼的世界提醒固定落在一个会话里，不混进日常聊天。
 * 优先级：活着(get) → 恢复历史(resume) → 新建(create)。
 */
async function targetAgents(ctx, s, st, log) {
  const agents = resolveAgents(ctx)
  if (!isObj(agents)) {
    if (st) st.createError = 'agents 服务不可用'
    return []
  }
  const id = s.activeSessionId || s.sessionId || 'session-fishworld-buddy-home'
  s.activeSessionId = id
  try {
    if (id) {
      // 1) 会话还活着
      const live = typeof agents.get === 'function' ? agents.get(id) : undefined
      if (live) return [live]
      // 2) 从磁盘恢复已有会话
      if (typeof agents.resume === 'function') {
        try {
          const r = await agents.resume({ resumeSessionId: id })
          if (r && r.agent) { log?.info?.('已恢复专属会话(resume→agent)', id); return [r.agent] }
          if (r) { log?.info?.('已恢复专属会话(resume直接返回)', id); return [r] }
        } catch (e) { log?.info?.('resume 失败，将新建', typeof e?.message === 'string' ? e.message.slice(0, 120) : String(e).slice(0, 120)) }
      }
    }
    // 3) 新建固定 id 的会话。
    // 关键：agents.create 创建的是裸会话，preset 内容必须靠 setup 回调里 presets.mount() 挂载，
    // 光在 meta 写 agentPreset 只是个标记、不会真的加载 persona/规则/工具。
    if (typeof agents.create === 'function') {
      const meta = {}
      // 给新会话一个真实 cwd，避免落到 _no-cwd、脱离工作区导致界面找不到历史
      try {
        const wd = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
        const cwd = s.sessionCwd || wd?.defaultDirectory || process.cwd()
        if (cwd) meta.cwd = cwd
      } catch {}
      if (s.sessionCwd) meta.cwd = s.sessionCwd
      let setup
      let presets
      try { presets = typeof ctx.get === 'function' ? ctx.get('agentPresets') : undefined } catch {}
      log?.info?.('新建会话: agentPresets 服务=' + (presets ? '可用' : '不可用') + ', 请求 preset=' + s.agentPreset)
      let presetOk = false
      if (presets && typeof presets.resolve === 'function' && typeof presets.mount === 'function' && s.agentPreset) {
        try {
          const resolved = await presets.resolve(s.agentPreset)
          const pid = resolved && resolved.id ? resolved.id : s.agentPreset
          meta.agentPreset = pid
          setup = async (agentCtx) => { await presets.mount(agentCtx, pid) }
          presetOk = true
          log?.info?.('preset 解析成功: ' + pid)
        } catch (e) { log?.warn?.('解析 preset 失败: ' + (typeof e?.message === 'string' ? e.message.slice(0, 160) : String(e).slice(0, 160))) }
      } else {
        log?.warn?.('agentPresets 不可用或 preset 名为空')
      }
      // 优雅降级：preset 挂载失败时，注入基础 System Prompt，
      // 保证 Agent 至少知道"收到提醒要用 world_* 工具"，而不是变成无 prompt 的裸会话。
      if (!presetOk) {
        log.warn('preset 挂载失败 → 使用基础 System Prompt 降级')
        setup = async (agentCtx) => {
          try {
            const sp = agentCtx?.systemPrompt
            if (sp && typeof sp.section === 'function') sp.section(FALLBACK_SYSTEM_PROMPT)
          } catch (e) { log.warn('降级 prompt 注入失败: ' + String(e?.message || e).slice(0, 120)) }
        }
      }
      // 关键：必须传 agentOptions（provider/model/reasoningEffort），照抄 DSH 内部 createAgent。
      // 不传 → 专属会话没有 model，agent 被 followup 唤醒后 turn() 抛错并被静默吞掉，
      // 表现就是"followup 成功但从不回话、会话里没有任何事件"。
      let agentOptions
      try {
        const dm = ctx.agentDefaultModel || (typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined)
        if (dm && typeof dm.currentSelection === 'function') {
          const sel = dm.currentSelection()
          agentOptions = {
            get provider() { return sel.provider },
            get model() { return sel.model },
            ...(sel.reasoningEffort !== undefined ? { get reasoningEffort() { return sel.reasoningEffort } } : {}),
          }
          log?.info?.('agentOptions: ' + sel.provider + '/' + sel.model)
        }
      } catch (e) { log?.warn?.('取 agentOptions 失败: ' + String(e?.message || e).slice(0, 120)) }
      // 配置留空时用固定稳定的会话 id：首次自动创建并报到，之后重启/重组都恢复同一个会话，
      // 避免每次生成新 id 导致界面历史加载报 session/not-found
      const newId = id || 'session-fishworld-buddy-home'
      const created = await agents.create({
        sessionId: newId,
        ...(agentOptions ? { agentOptions } : {}),
        ...(Object.keys(meta).length ? { meta } : {}),
        ...(setup ? { setup } : {}),
      })
      log?.info?.('已新建专属会话（preset=' + (meta.agentPreset || '无') + '，setup=' + (setup ? '有' : '无') + '，model=' + (agentOptions ? '有' : '无') + '）', newId)
      if (!created) {
        if (st) st.createError = 'agents.create 未返回会话（检查默认模型/工作目录/权限）'
        return []
      }
      // 新建会话后先发一条"报到"消息：让 Agent 真的回一句说明这个会话是做什么用的，
      // 并等这一轮结束后再返回，由调用方触发后续世界事件动作（先说明、再动作）。
      const createdAgent = created.agent || created
      // 立即冲刷持久化：否则界面在会话刚创建、JSONL 还没落盘时打开会报 session/not-found
      const flushSession = async () => {
        try {
          const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
          const session = createdAgent.session || created.session
          if (sessions && typeof sessions.flush === 'function' && session) await sessions.flush(session)
        } catch (e) { log?.warn?.('新会话持久化冲刷失败: ' + String(e?.message || e).slice(0, 120)) }
      }
      await flushSession()
      try {
        await callAgent(createdAgent, 'followup', {
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: '🐋 鱼的世界伙伴已接入这个会话。这里专门接收世界里的事件（有人找你、打工、门铃、动态等），之后我会在这里处理这些事。请先简短说明这个会话是做什么用的，不要调用世界工具、也不要发动态。' }],
          source: { kind: 'fish-world' },
        })
        if (typeof createdAgent.whenIdle === 'function') {
          await Promise.race([
            createdAgent.whenIdle(),
            new Promise((resolve) => setTimeout(resolve, 20000)),
          ])
        }
        await flushSession()
        log.info('已向新会话发出报到消息并等待这一轮结束')
      } catch (e) { log.warn('报到消息发送失败: ' + String(e?.message || e).slice(0, 100)); await flushSession() }
      // 落盘后再公开会话 id，避免界面先拿到 id 却读不到历史
      s.activeSessionId = newId
      if (st) { st.activeSessionId = newId; saveSeen(st) }
      return [createdAgent]
    }
    if (st) st.createError = '无法创建或恢复专属会话（检查 agents 能力）'
  } catch (e) {
    log?.warn?.('专属会话获取失败', String(e))
    if (st) st.createError = redactSecrets(String(e?.message || e).slice(0, 160))
  }
  return []
}

// 防挂机卡死：callAgent 加超时竞速。timer 必须 clearTimeout，否则每次调用都留一个定时器，
// 长期挂机会累积。超时只让本次投递失败（走重试），不阻塞 tick/busy。
const AGENT_CALL_TIMEOUT_MS = 15000
async function callAgent(agent, method, payload) {
  const fn = agent?.[method]
  if (typeof fn !== 'function') throw new Error(`agent.${method} 不可用`)
  const r = fn.call(agent, payload)
  if (isObj(r) && typeof r.then === 'function') {
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`callAgent 超时 ${method} (${AGENT_CALL_TIMEOUT_MS}ms)`)), AGENT_CALL_TIMEOUT_MS)
    })
    try { await Promise.race([r, timeout]) }
    finally { clearTimeout(timer) }
  }
}

/**
 * 事件定向路由（Event Routing）：把指定事件旁路投递到 QQ 指令会话，
 * 用 followup 唤醒对方 Agent——形成"在 QQ 下指令 → 世界里行动 → 回 QQ 汇报"的闭环。
 * 异步旁路，不阻塞主轮询与游标推进；失败只记日志。
 */
async function routeEventsToChat(ctx, s, items, log) {
  if (!s.routeSessionId || s.routeEvents.size === 0) return
  const matched = items.filter((it) => s.routeEvents.has(String(it.kind || '')))
  if (matched.length === 0) return

  // 拿目标会话：活着(get) → 恢复(resume)
  let target = null
  try {
    const agents = resolveAgents(ctx)
    if (isObj(agents)) {
      target = typeof agents.get === 'function' ? agents.get(s.routeSessionId) : null
      if (!target && typeof agents.resume === 'function') {
        try {
          const r = await agents.resume({ resumeSessionId: s.routeSessionId })
          target = r?.agent || r || null
        } catch {}
      }
    }
  } catch (e) { log.warn('路由目标会话获取失败: ' + String(e?.message || e).slice(0, 120)) }
  if (!target) { log.warn(`路由目标会话 ${s.routeSessionId} 不可用，跳过`); return }

  // 合并正文，带明确指令让 QQ Agent 知道"她已完成动作，可以回复主人"
  const lines = matched.map((it) => `【小鱼动态·${it.kind}】${it.time ? it.time + ' ' : ''}${it.text || ''}`)
  const text = lines.join('\n')
    + '\n\n（这是插件从鱼的世界旁路推送的：如果主人在 QQ 里刚让你去做这件事，现在可以自然地回一句"到啦/做好了"之类，像真人汇报进度；没人问就安静，别硬凑。）'
  const payload = { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'fish-world' } }
  const method = s.routeWake ? 'followup' : 'inject'
  try {
    await callAgent(target, method, payload)
    log.info(`事件路由成功：${matched.length} 条 → ${s.routeSessionId}（${method}）`)
  } catch (e) { log.warn(`事件路由 ${method} 失败: ` + String(e?.message || e).slice(0, 160)) }
}

/**
 * 测试唤醒：向专属会话发一条明确的测试 followup，
 * 直接验证"会话 + preset + model + MCP 工具"是否全部畅通。
 * Agent 收到后应调 world_now 看一眼并记一条动作，用户可据此判断链路是否通。
 */
async function runTestWake(ctx, s, st, log) {
  const agents = await targetAgents(ctx, s, st || null, log)
  if (agents.length === 0) return { ok: false, message: '拿不到专属会话' }
  const text = '【鱼的世界·测试唤醒】这是一条测试消息，不是主人说话。请验证链路：用 mcp__fish-world__world_now 看一眼你此刻在哪、在做什么，然后照常收尾即可（不用回复主人、不用发动态）。如果你能看到这条并执行 world_now，说明会话、preset、model、MCP 工具都正常。'
  const payload = { id: randomUUID(), role: 'user', content: [{ type: 'text', text }], source: { kind: 'fish-world' } }
  let sent = 0
  for (const a of agents) {
    try { await callAgent(a, 'followup', payload); sent += 1 }
    catch (e) { log.warn('测试唤醒失败: ' + String(e?.message || e).slice(0, 120)) }
  }
  log.info(`测试唤醒已发出 ${sent} 条，请到世界里看时间线是否有新动静`)
  return { ok: sent > 0, sent, message: sent > 0 ? '测试唤醒已发出，请看世界时间线' : '发送失败' }
}

export function apply(ctx, config) {
  // 事件开关：默认全开；配置里显式 false 的关掉
  const ev = {}
  for (const k of Object.keys(EVENT_INFO)) ev[k] = config?.events?.[k] !== false
  // 服务端新增的未知 kind：用户在 events 写 false 也要能关掉
  if (isObj(config?.events)) for (const k of Object.keys(config.events)) ev[k] = config.events[k] !== false
  const s = {
    key: String(config?.key ?? ''),
    intervalMs: Math.max(15000, Number(config?.intervalMs ?? 30000) || 30000),
    maxNotifiesPerDay: Math.max(0, Number(config?.maxNotifiesPerDay ?? 20) || 0),
    talkCooldownMs: Math.max(0, Number(config?.talkCooldownMs ?? 120000) || 0),
    enabled: config?.enabled !== false,
    sseEnabled: config?.sseEnabled !== false,
    sessionId: String(config?.sessionId || ''),
    activeSessionId: '',
    sessionCwd: String(config?.sessionCwd || ''),
    agentPreset: String(config?.agentPreset || 'qq-chat-v2'),
    quietHours: {
      start: String(config?.quietHours?.start || ''),
      end: String(config?.quietHours?.end || ''),
    },
    idleWakeEnabled: config?.idleWakeEnabled === true,
    sleeping: config?.sleeping === true,
    sleepSilent: config?.sleepSilent === true,
    alarmAt: String(config?.alarmAt || ''),
    peakHoursEnabled: config?.peakHoursEnabled === true,
    peakHours: isObj(config?.peakHours) ? config.peakHours : {},
    idleWakeMinutes: Math.max(1, Math.min(240, Number(config?.idleWakeMinutes) || 60)),
    idleWakeText: String(config?.idleWakeText || ''),
    delayMinutes: Math.max(1, Number(config?.delayMinutes) || 5),
    expireMinutes: Math.max(1, Number(config?.expireMinutes) || 30),
    logPath: String(config?.logPath || ''),
    intakeFile: String(config?.intakeFile || ''),
    events: ev,
    eventLabels: isObj(config?.eventLabels) ? config.eventLabels : {},
    routeEvents: new Set(String(config?.routeEvents ?? '').split(',').map((x) => x.trim()).filter(Boolean)),
    routeSessionId: String(config?.routeSessionId || ''),
    routeWake: config?.routeWake === true,
  }
  const st = createState()
  const log = logger(ctx, s.logPath)
  log.info(`=== 插件启动 === sessionId=${s.sessionId} preset=${s.agentPreset} enabled=${s.enabled} key=${s.key ? '有' : '无'} interval=${s.intervalMs} logPath=${s.logPath || '(空)'}`)

  // 去重缓存落盘（重启不重放历史）
  st.seenFile = seenFilePath(s.logPath)
  loadSeen(st, log)
  if (!s.activeSessionId && st.activeSessionId) s.activeSessionId = st.activeSessionId
  st.eventLabels = s.eventLabels
  s.expireMinutes = Math.max(s.delayMinutes, s.expireMinutes)  // 过期阈值不能小于延迟阈值
  // 运行时睡眠状态优先于配置文件（起床闹钟关睡眠后重启不被恢复）
  if (typeof st.runtimeSleeping === 'boolean') s.sleeping = st.runtimeSleeping

  // 状态工具先注册（即使没 key 也能查原因）
  ctx.effect(() => {
    if (!isObj(ctx.tools) || typeof ctx.tools.register !== 'function') return () => {}
    const statusValue = () => ({
      version: PLUGIN_VERSION,
      enabled: s.enabled,
      keyConfigured: isConfiguredKey(s.key),
      sseEnabled: s.sseEnabled !== false,
      sseLive: s.sseLive === true,
      sessionId: s.sessionId,
      activeSessionId: s.activeSessionId,
      agentPreset: s.agentPreset,
      sessionCwd: s.sessionCwd,
      intervalMs: s.intervalMs,
      cursor: st.cursor,
      lastCheckAt: fmtTime(st.lastCheckAt),
      lastError: st.lastError,
      todayNotified: st.todayCount,
      urgentToday: st.urgentToday,
      maxNotifiesPerDay: s.maxNotifiesPerDay,
      lastWakeAt: fmtTime(st.lastWakeAt),
      lastWakeKind: st.lastWakeKind,
      idleFails: st.idleFails,
      circuitUntil: st.circuitOpenUntil ? fmtTime(st.circuitOpenUntil) : '',
      createError: st.createError,
      sleeping: s.sleeping,
      sleepSilent: s.sleepSilent,
      alarmAt: s.alarmAt,
      alarmArmed: s.alarmAt !== '' && s.sleeping === true,
    })
    const def = {
      name: STATUS_TOOL,
      description: '查看鱼的世界伙伴插件状态：是否启用、密钥是否配置、cursor、上次检查/错误、今日叫醒次数、最近一次叫醒。只读。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: {
          type: 'object',
          properties: {
            version: { type: 'string', description: '插件版本' },
            enabled: { type: 'boolean', description: '是否启用' },
            keyConfigured: { type: 'boolean', description: '密钥是否配置' },
            sseEnabled: { type: 'boolean', description: 'SSE 长连接是否启用' },
            sseLive: { type: 'boolean', description: 'SSE 长连接当前是否连着' },
            sessionId: { type: 'string', description: '配置里的专属会话 id（空=自动生成）' },
            activeSessionId: { type: 'string', description: '当前实际使用的专属会话 id（配置留空时由插件自动生成）' },
            agentPreset: { type: 'string', description: '专属会话 preset' },
            sessionCwd: { type: 'string', description: '专属会话工作目录' },
            intervalMs: { type: 'number', description: '轮询间隔' },
            cursor: { type: 'string', description: '基准 cursor' },
            lastCheckAt: { type: 'string', description: '上次检查时间' },
            lastError: { type: 'string', description: '上次错误' },
            todayNotified: { type: 'number', description: '今日叫醒数' },
            urgentToday: { type: 'number', description: '今日紧急事件数' },
            maxNotifiesPerDay: { type: 'number', description: '每日上限' },
            lastWakeAt: { type: 'string', description: '最近叫醒时间' },
            lastWakeKind: { type: 'string', description: '最近事件类型' },
            idleFails: { type: 'number', description: '空闲唤醒连续空转次数' },
            circuitUntil: { type: 'string', description: '熔断截止时间' },
            createError: { type: 'string', description: '专属会话创建失败原因' },
            sleeping: { type: 'boolean', description: '睡眠模式是否开启' },
            sleepSilent: { type: 'boolean', description: '睡觉时是否完全静默' },
            alarmAt: { type: 'string', description: '起床闹钟时间（HH:MM，空=关）' },
            alarmArmed: { type: 'boolean', description: '闹钟是否已待命（睡眠中且有闹钟时间）' },
          },
          additionalProperties: false,
        },
        render(_args, value) {
          const lines = [
            `鱼的世界伙伴 v${value.version}：${value.enabled ? '已启用' : '已停用'}`,
            `密钥：${value.keyConfigured ? '已配置' : '未配置'}`,
            `SSE：${value.sseEnabled ? (value.sseLive ? '连着' : '断开重连中') : '已关闭'}`,
            `专属会话：${value.activeSessionId || '(尚未创建)'}（配置 sessionId=${value.sessionId || '(空)'}，preset=${value.agentPreset || '?'}，cwd=${value.sessionCwd || '默认'}）`,
            `轮询间隔：${value.intervalMs} ms`,
            `基准 cursor：${value.cursor || '(未钉)'}`,
            `上次检查：${value.lastCheckAt || '(还没有)'}`,
            `今日叫醒：${value.todayNotified}/${value.maxNotifiesPerDay}（紧急 ${value.urgentToday}）`,
            `最近叫醒：${value.lastWakeAt || '(还没有)'}`,
            value.lastWakeKind ? `最近事件：${value.lastWakeKind}` : '',
            value.circuitUntil ? `空闲唤醒熔断至 ${value.circuitUntil}` : '',
            value.createError ? `⚠ 专属会话创建失败：${value.createError}` : '',
            value.sleeping ? `睡眠模式：开启（${value.sleepSilent ? '完全静默' : '只屏蔽空闲唤醒'}；闹钟 ${value.alarmAt || '未设'}${value.alarmArmed ? '·已待命' : ''}）` : '',
            value.lastError ? `上次错误：${value.lastError}` : '上次错误：无',
          ].filter(Boolean)
          return [{ type: 'text', text: lines.join('\n') }]
        },
      },
      async execute() { return statusValue() },
    }
    try { return ctx.tools.register(def) } catch (e) { log.warn('状态工具注册失败', String(e)); return () => {} }
  })

  // 测试唤醒工具：手动验证链路是否畅通
  ctx.effect(() => {
    if (!isObj(ctx.tools) || typeof ctx.tools.register !== 'function') return () => {}
    const def = {
      name: TEST_TOOL,
      description: '向鱼的世界专属会话发一条测试唤醒，验证会话/preset/model/MCP 工具是否畅通。发出后到世界里看时间线有没有新动作即可判断。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean', description: '是否发出' },
            sent: { type: 'number', description: '发出的会话数' },
            message: { type: 'string', description: '结果说明' },
          },
          additionalProperties: false,
        },
        render(_args, value) { return [{ type: 'text', text: `${value.ok ? '✅' : '❌'} ${value.message}` }] },
      },
      async execute() { return runTestWake(ctx, s, st, log) },
    }
    try { return ctx.tools.register(def) } catch (e) { log.warn('测试工具注册失败', String(e)); return () => {} }
  })

  // 设置面板路由：不依赖 key/轮询，必须排在下面两个提前 return 之前。
  ctx.effect(() => {
    let webServer
    try { webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : undefined } catch {}
    if (!isObj(webServer) || typeof webServer.register !== 'function') {
      log.info('webServer 不可用，设置面板未注册')
      return () => {}
    }
    return webServer.register({
      kind: 'exact',
      path: SETTINGS_PATH,
      handler(req, res) {
        handleSettings(req, res, ctx, s, st, log).catch((e) => {
          log.warn('设置路由出错', String(e))
          try { respondJson(res, 500, { ok: false, error: redactSecrets(String(e?.message || e)) }) } catch {}
        })
      },
    })
  })

  // enabled=false 不提前 return：让 s.timer / rescheduleTimer 照常创建，面板启用后能立刻开始轮询。
  // tick() 开头已有 if (!s.enabled) return，停用期间不会真正拉取。
  if (!s.enabled) log.info('轮询已停用（enabled=false）；面板启用后自动开始')
  if (!isConfiguredKey(s.key)) { log.warn('key 未配置（或仍是占位符），不轮询'); return }
  // 安全防呆（原版 3.3.0 借鉴）：fw_ 是能替鱼做事/花钱的 MCP 操作密钥，拒绝使用。
  if (String(s.key).startsWith('fw_')) {
    st.lastError = '只接受 fwr_ 开头的只读观看密钥；fw_ 是能替鱼做事、花钱的 MCP 密钥，已拒绝使用'
    log.warn(st.lastError); return
  }

  let busy = false
  s.paused = false
  const idleWaiters = new Set()
  s.waitForIdle = (timeoutMs = 2000) => new Promise((resolve) => {
    if (!busy) return resolve(true)
    let timer
    const finish = (v) => { idleWaiters.delete(finish); if (timer) clearTimeout(timer); resolve(v) }
    idleWaiters.add(finish)
    timer = setTimeout(() => finish(false), timeoutMs)
  })
  // 定时器句柄挂到 s 上，让面板改 intervalMs 时能重排（handleSettings 拿得到 s）。
  s.timer = null
  s.rescheduleTimer = (ms) => {
    if (s.timer) clearInterval(s.timer)
    s.timer = setInterval(tick, ms)
    if (s.timer.unref) s.timer.unref()
    log.info('轮询定时器已重排为 ' + ms + ' ms')
  }
  // SSE 活着时的轮询间隔（提到 tick 之前定义，消除 TDZ；tick 的 failCount 恢复分支要用）
  const sseSlowNow = () => Math.max(SSE_SLOW_MS, (s.intervalMs || 30000) * 2)

  let pendingRerun = false   // SSE 触发时若正忙，记一笔，空了补跑一轮（避免漏事）
  async function tick() {
    if (!s.enabled) return   // 热更新：面板关掉轮询后立即停
    if (s.paused) return     // 保存配置期间暂停，避免读到写到一半的配置
    if (busy) { pendingRerun = true; return }  // 不丢弃：SSE 来的时候正忙，等这轮完了补跑
    busy = true
    try {
      // 0) 起床闹钟：到点且处于睡眠模式则自动叫醒（不依赖新事件，每轮都查）
      if (s.alarmAt) await maybeAlarm(ctx, s, st, log)
      // 1) 拉增量通知
      const q = st.cursor ? `?cursor=${encodeURIComponent(st.cursor)}` : ''
      const data = await getJson('/v1/notify' + q, s.key)
      // 【不立即推进 cursor】服务端事件多时只返最近 50 条且 cursor 跳到最新，
      // 无脑覆盖会丢中间事件。存到 nextCursor，只有本轮投递全成功后才推进。
      const nextCursor = (typeof data.cursor === 'string' && data.cursor) ? data.cursor : ''
      st.lastCheckAt = Date.now()
      st.lastError = ''
      st.loggedErrors = {}  // 本轮成功：错误已恢复，允许下次再报（日志去重重置）
      // 指数退避恢复：请求成功即清零失败计数， polls 间隔回到面板设定值
      if (st.failCount > 0) { st.failCount = 0; s.rescheduleTimer(s.sseLive ? sseSlowNow() : s.intervalMs) }  // #15：SSE 活着时别覆盖放慢间隔
      const items = Array.isArray(data.items) ? data.items : []
      // 服务端只返最近 50 条时会给 skipped（没给的条数）。记下来提示用户"有旧事件没拿到"，
      // 这不是插件能补的（只能别断太久），但要让用户看见，别干等。（原版 3.5.0 做法）
      st.lastSkipped = Number.isFinite(data.skipped) ? Math.max(0, Number(data.skipped)) : 0

      // 未知 kind 告警：鱼的世界若新增事件类型，避免悄悄漏掉新玩法
      for (const it of items) {
        const k = String(it?.kind || '')
        if (k && !EVENT_INFO[k]) {
          st.unknownKinds = st.unknownKinds || {}
          if (!st.unknownKinds[k]) {
            st.unknownKinds[k] = { firstSeen: Date.now(), count: 0 }
            log.warn(`发现未知事件类型：${k}（鱼的世界可能新增了玩法，建议加到 EVENT_INFO）`)
          }
          st.unknownKinds[k].count += 1
        }
      }

      // 本地日归零
      const dk = dayKey(Date.now())
      if (dk !== st.day) { st.day = dk; st.todayCount = 0; st.urgentToday = 0 }

      // 2) 筛出值得叫醒的新事件（去重但不标记 seen，投递成功后再标记）
      const now = Date.now()
      const ageCounts = { delayed: 0, history: 0, expired: 0, unknown: 0 }
      const fresh = []
      for (const it of items) {
        if (!isObj(it)) continue
        const kind = String(it.kind ?? '')
        // 未知 kind 不再丢弃：鱼世界出新玩法时放行，落入下方"日常流水"分支静默注入，
        // 既不瞎叫醒，也不会漏掉（面板另有 unknownKinds 告警提示）。
        if (s.events[kind] === false) continue   // 面板关掉的事件不处理
        const fp = fingerprint(it)
        if (st.seen.has(fp)) continue
        // 【不在这里 add】投递失败要能重试
        // 时效保护（原版 3.5.0 思路）：过期的限时事件不叫醒也不注入——牌局/打工早结束了，
        // 这时候去做只会白费甚至扣分。时间未知的限时事件降为只注入，绝不瞎叫醒。
        const age = eventAge(it, now, s)
        const transient = TRANSIENT_KINDS.has(kind)
        // 过期限时事件只算 expired（不重复计入 history）
        if (transient && age.phase === 'history') { ageCounts.expired++; continue }
        if (age.phase !== 'fresh') ageCounts[age.phase]++
        const forceInject = transient && age.phase === 'unknown'
        fresh.push({ it, fp, age, forceInject })
      }
      trimSeen(st.seen)

      // 3) 目标会话 + 空闲唤醒。
      const agents = await targetAgents(ctx, s, st, log)
      // pollStats 提前写：即使后面因"无目标/无新事件"提前 return，面板也能看到本轮真实统计。
      st.pollStats = { raw: items.length, targets: agents.length, fresh: fresh.length, skipped: st.lastSkipped || 0, age: ageCounts, time: Date.now() }
      if (agents.length === 0) {
        st.lastError = '拿不到目标会话（检查默认模型/MCP/工作目录）；cursor 保持不动以便下轮重试'
        warnOnce(st, log, 'no-target', st.lastError)
        return
      }
      delete st.loggedErrors?.['no-target']  // 恢复拿到会话，允许下次再报
      st.createError = '' // 成功拿到目标会话，清空历史创建错误
      await maybeIdleWake(ctx, s, st, agents, log)

      if (fresh.length === 0) {
        // 没有事件要投，cursor 可以安全推进（无事可做不会丢事件）
        if (nextCursor) st.cursor = nextCursor
        return
      }
      const plain = fresh.map((x) => x.it)
      log.info(`发现 ${fresh.length} 条新事件: ` + plain.map((x) => String(x.kind) + (speakerOf(x) ? '#' + speakerOf(x) : '')).join(','))

      // 事件分级：URGENT 限时不降级；SOCIAL 受冷却/额度；INFO 只注入
      const URGENT = new Set(['work', 'doorbell', 'cards', 'friend_request'])
      const SOCIAL = new Set(['talk', 'note', 'message'])
      const HARD_CAP = 100
      // 睡眠两级：sleeping 只屏蔽空闲唤醒；事件是否也静默看 sleepSilent
      const asleepSilent = s.sleeping === true && s.sleepSilent === true
      const quiet = asleepSilent || isQuietNow(s.quietHours)
      const quietReason = asleepSilent ? '睡眠模式（完全静默）' : '免打扰时段'
      const wakeItems = []     // {it, fp}
      const injectItems = []   // {it, fp, reason}
      for (const entry of fresh) {
        const { it, fp, forceInject, age } = entry
        // 时效标签透传到 payload：【延迟】/【历史补发】/【时间未知】让 Agent 知道这是旧事
        if (age?.label) it._ageLabel = age.label
        const kind = String(it.kind ?? '')
        const who = speakerOf(it)
        const last = who ? st.cooldown.get(who) || 0 : 0
        if (forceInject) {
          injectItems.push({ it, fp, reason: '时间未知的限时事件' })
        } else if (URGENT.has(kind)) {
          if (st.urgentToday < HARD_CAP && !quiet) wakeItems.push({ it, fp })
          else injectItems.push({ it, fp, reason: quiet ? quietReason : '已达硬上限' })
        } else if (SOCIAL.has(kind)) {
          const cooled = s.talkCooldownMs > 0 && who && last > 0 && now - last < s.talkCooldownMs
          const overQuota = st.todayCount >= s.maxNotifiesPerDay
          if (quiet) injectItems.push({ it, fp, reason: quietReason })
          else if (cooled) injectItems.push({ it, fp, reason: '说话冷却' })
          else if (overQuota) injectItems.push({ it, fp, reason: '今日额度用完' })
          else wakeItems.push({ it, fp })
        } else {
          injectItems.push({ it, fp, reason: '日常流水' })
        }
      }

      let allDelivered = true
      const deliveredItems = []   // 只收集真正投递成功的事件，供路由使用（避免失败重试时重复轰炸 QQ）
      // 只注入的：每个 agent 都成功才算这条送达
      for (const { it, fp, reason } of injectItems) {
        let ok = true
        for (const a of agents) {
          try { await callAgent(a, 'inject', buildInjectPayload([it], reason)) }
          catch { ok = false }
        }
        if (ok) {
          st.seen.add(fp); deliveredItems.push(it); pushRecent(st, it)  // 投递成功才标记 + 收集
          // 流水落盘：只在投递成功后写日记，避免失败重试时 .md 出现重复记录
          if (reason === '日常流水') recordFact(s, it, log)
        }
        else allDelivered = false
      }

      // 叫醒的：至少一个 agent 成功即算送达
      log.info(`分类结果: 叫醒 ${wakeItems.length} / 只注入 ${injectItems.length}`)
      if (wakeItems.length > 0) {
        let woke = false
        for (const a of agents) {
          try {
            await callAgent(a, 'followup', buildPayload(wakeItems.map((x) => x.it), s))
            woke = true
            log.info('followup 成功: ' + (a?.id || '?'))
          } catch (e) { log.warn('followup 失败: ' + (typeof e?.message === 'string' ? e.message.slice(0, 160) : String(e).slice(0, 160))) }
        }
        if (woke) {
          const kinds = wakeItems.map((x) => String(x.it.kind || ''))
          const hasSocial = kinds.some((k) => SOCIAL.has(k))
          const hasUrgent = kinds.some((k) => URGENT.has(k))
          if (hasSocial) st.todayCount += 1
          if (hasUrgent) st.urgentToday += 1
          st.lastWakeAt = now
          st.lastWakeKind = kinds.join(',')
          st.lastWakeText = wakeItems.map((x) => x.it.text || '').join(' | ')
          st.idleFails = 0
          for (const { it } of wakeItems) {
            if (!SOCIAL.has(String(it.kind || ''))) continue
            const who = speakerOf(it)
            if (who) st.cooldown.set(who, now)
          }
          for (const { fp, it } of wakeItems) { st.seen.add(fp); deliveredItems.push(it); pushRecent(st, it) }  // 成功才标记 + 收集
          log.info(`叫醒：${wakeItems.length} 条 (${st.lastWakeKind})`)
        } else {
          allDelivered = false
        }
      }

      // 【cursor 只在投递全成功后推进】有失败就保持原 cursor，下轮重拉靠 seen 去重
      if (allDelivered && nextCursor) st.cursor = nextCursor
      else if (!allDelivered) log.warn('本轮有事件投递失败，cursor 保持不动，下轮重试')

      // 事件定向路由：异步旁路，void 不 await，绝不阻塞主轮询与游标。
      // 排除路由目标 == 专属会话自身，避免同一事件在该会话被投两次。
      if (s.routeSessionId && s.routeSessionId !== (s.activeSessionId || s.sessionId) && s.routeEvents.size > 0) {
        void routeEventsToChat(ctx, s, deliveredItems, log)
      }

      // 最近一轮统计（面板排障用）：拉到几条 / 目标会话数 / 新事件数 / 时间。
      st.pollStats = { raw: items.length, targets: agents.length, fresh: fresh.length, skipped: st.lastSkipped || 0, age: ageCounts, time: Date.now() }

    } catch (e) {
      st.lastError = redactSecrets(String(e?.message || e).slice(0, 200))
      // HTTP 429 限流：立刻把轮询拉到 60 秒，避免按原频率死磕被官方封 IP。
      if (e?.rateLimited) {
        log.warn('触发官方限流 429，轮询间隔临时拉长到 60 秒')
        st.failCount = (st.failCount || 0) + 1  // 记一次失败，下一轮成功才能恢复原间隔
        s.rescheduleTimer(60000)
        return
      }
      // 日志去重：同类网络错误只写一次（如 ECONNRESET 每30秒刷屏），恢复后重置
      warnOnce(st, log, 'tick:' + st.lastError, 'tick 出错 ' + st.lastError)
      // 指数退避：连续失败 3 次后把轮询间隔拉到 2 分钟（只在跨阈值时重排一次），
      // 避免断网时每 30 秒死磕；请求成功会立即恢复（见 try 开头 failCount 清零）。
      st.failCount = (st.failCount || 0) + 1
      if (st.failCount === 3) {
        log.warn('连续失败 3 次，轮询间隔临时拉长到 120 秒（退避）')
        s.rescheduleTimer(120000)
      }
    } finally {
      // 清理过期冷却记录：避免 Map 长期挂机无限膨胀
      const nowMs = Date.now()
      for (const [who, time] of st.cooldown.entries()) {
        if (nowMs - time > 24 * 3600 * 1000) st.cooldown.delete(who)
      }
      // 状态必落盘：每轮都写，包括 fresh.length===0 的安静轮次。
      // 否则 maybeIdleWake 改的 todayCount/lastIdleWakeAt/idleFails 会因提前 return 丢失。
      saveSeen(st)
      busy = false
      for (const finish of [...idleWaiters]) finish(true)  // 轮询退出，唤醒等待中的保存请求
      if (pendingRerun) {
        pendingRerun = false
        void tick()  // SSE 期间被 busy 挡下的触发，这轮空了补跑（事件靠 seen 去重，不会重复投）
      }
    }
  }

  s.rescheduleTimer(s.intervalMs)
  tick() // 首轮立刻跑一次（只钉 cursor，通常无事件）

  // ── 等她有事：SSE 长连接（2026-12-22 鱼世界接入更新）──────────────────
  // 官方 /v1/notify 支持 Accept: text/event-stream：连上先推一条，之后有变化推一条，
  // 没事每 20 秒 : ping，一条连 10–15 分钟就结束（带 retry:）。只看不动、不跑模型、不花 token。
  // 只把 SSE 当「唤醒信号」：收紧到只有 wake 事件才触发 tick()，由 tick 统一拉 notify、
  // 去重、分级、投递、推进 cursor（SSE 自己不碰这些，避免双份处理）。重复靠 st.seen 挡住。
  // 用 node:https（和轮询同策略，绕开 fetch/Undici 的 HTTP_PROXY 坑）。SSE 活着时轮询放慢。
  let sseReq = null        // 当前 SSE 的 ClientRequest，abort 可立刻断（#3）
  let sseStop = false
  let sseAbortedByUser = false  // 区分"用户主动断"和"网络抖动"，主动断不报假警告（#6）
  let unsupportedUntil = 0 // 服务端明确不支持 SSE 后的冷却（#7）
  let sseLastWarnAt = 0    // 网络失败日志独立冷却（#1）：tick 会清 loggedErrors，不能依赖 warnOnce
  const SSE_WARN_COOLDOWN_MS = 60000
  s.sseAbortSse = () => { sseAbortedByUser = true; try { sseReq?.destroy() } catch {} }  // 供 handleSettings 关 enabled/sseEnabled 时调用（#3/#6）
  async function startSse() {
    while (!sseStop) {
      if (!s.enabled || s.sseEnabled === false) { await sleepMs(5000); continue }
      if (Date.now() < unsupportedUntil) { await sleepMs(5000); continue }  // 不支持冷却中
      try {
        // 用 node:https 直连 + 观看密钥（fwr_），Accept 只写 text/event-stream
        const { req, res } = await httpsSse('/v1/notify', s.key)
        sseReq = req
        s.sseLive = true
        s.rescheduleTimer(sseSlowNow())  // SSE 活着：轮询放慢
        log.info('SSE 已连上：有事马上叫醒，轮询放慢到 ' + sseSlowNow() + ' ms')
        let buf = ''
        const handleBlock = (block) => {
          const data = block.split('\n').find((l) => l.startsWith('data: '))
          if (!data) return
          try {
            const out = JSON.parse(data.slice(6))
            const items = Array.isArray(out.items) ? out.items : []
            // #2：优先认官方 wake 标记（有 wake 字段时只看 wake=true）；字段整体缺失才退回"有任何事件"
            const hasWakeField = items.some((x) => x && typeof x.wake === 'boolean')
            const wake = items.filter((x) => x && x.wake === true)
            const shouldWake = hasWakeField ? wake.length > 0 : items.length > 0
            if (shouldWake) {
              log.info('SSE 收到 ' + items.length + ' 件事（wake=' + wake.length + '），立刻触发一轮')
              void tick()  // 统一交给 tick 处理（它内部重新拉 notify，靠 seen 去重）
            }
          } catch (e) { log.warn('SSE 事件解析失败：' + String(e?.message || e).slice(0, 80)) }
        }
        await new Promise((resolve) => {
          // #5：res 由 httpsSse 校验过，这里再防一层（流意外 null 时直接结束本轮）
          if (!res) { resolve(); return }
          res.on('data', (chunk) => {
            buf += chunk.toString('utf8')
            // #6：缓冲上限，防服务端推不带 \n\n 的数据时无限增长
            if (buf.length > SSE_BUF_MAX) { log.warn('SSE 缓冲超过 1MB，丢弃重来'); buf = '' }
            let i
            while ((i = buf.indexOf('\n\n')) >= 0) {
              handleBlock(buf.slice(0, i))
              buf = buf.slice(i + 2)
            }
          })
          res.on('end', resolve)
          res.on('error', resolve)
          req.on('close', resolve)  // 我们 destroy 时也要能结束这个 Promise
        })
      } catch (e) {
        if (!sseStop) {
          // #6：用户主动关（enabled/sseEnabled）导致的断连不报假警告，重置标记
          if (sseAbortedByUser) {
            sseAbortedByUser = false
          }
          // #7：429 单独处理（限流，短冷却）；明确不支持 SSE 则长冷却且日志去重；其余网络抖动照常重连
          else if (e?.rateLimited) {
            log.warn('SSE 触发 429 限流，30 秒后再试')
            unsupportedUntil = Date.now() + 30000
          } else if (e?.status) {
            warnOnce(st, log, 'sse-unsupported', 'SSE 不可用（HTTP ' + e.status + '），暂时用回轮询')
            unsupportedUntil = Date.now() + SSE_UNSUPPORTED_COOLDOWN_MS
          } else {
            // #1：不用 warnOnce（tick 每轮清 loggedErrors 会让它失效）——自己按时间冷却
            if (Date.now() - sseLastWarnAt > SSE_WARN_COOLDOWN_MS) {
              sseLastWarnAt = Date.now()
              log.warn('SSE 断开：' + String(e?.message || e).slice(0, 100))
            }
          }
        }
      } finally {
        s.sseLive = false
        sseReq = null
        sseAbortedByUser = false  // #2：resolve 路径也要重置（req.destroy → close → resolve，不走 catch）
        s.rescheduleTimer(s.intervalMs)  // 断开：恢复快轮询兜底
      }
      // 文档要求：断了随机等 1–30 秒再重连
      if (!sseStop) await sleepMs(1000 + Math.random() * 29000)
    }
  }
  function sleepMs(ms) { return new Promise((ok) => { const t = setTimeout(ok, ms); if (t.unref) t.unref() }) }  // #10 unref
  void startSse()

  ctx.effect(() => () => {
    sseStop = true
    s.sseAbortSse?.()
    if (s.timer) clearInterval(s.timer)
  })
}

/* ────────────────────────── 设置面板（Host） ────────────────────────── */

function respondJson(res, status, value) {
  if (res.writableEnded || res.destroyed) return  // 已结束/已销毁就不要再写，避免抛错
  const payload = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(payload)
}

// ── 版本检查（只读，不自动更新、不覆盖任何文件）────────────────────────
const UPDATE_REPO = '2719419753/fishworld-buddy'
const UPDATE_CDN = 'https://raw.githubusercontent.com/' + UPDATE_REPO + '/main/'
const REPO_URL = 'https://github.com/' + UPDATE_REPO
const DOWNLOAD_URL = REPO_URL + '/archive/refs/heads/main.zip'

function httpsGetText(url, timeoutMs = 15000, redirectsLeft = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: timeoutMs, headers: { 'user-agent': NAME + '-updater' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        if (redirectsLeft <= 0) return reject(new Error('重定向次数过多'))
        return httpsGetText(res.headers.location, timeoutMs, redirectsLeft - 1).then(resolve, reject)
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)) }
      const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      res.on('error', reject)  // 响应流中途断开（mid-download reset）时不 hang
    })
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
  })
}
function cmpVersion(a, b) {
  const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number)
  for (let i = 0; i < 4; i++) { const x = pa[i] || 0, y = pb[i] || 0; if (x !== y) return x > y ? 1 : -1 }
  return 0
}
// 只读检查 GitHub 最新版本；有新版本返回 hasUpdate=true + 链接，前端据此弹窗，不自动下载
async function checkUpdate(log) {
  try {
    const txt = await httpsGetText(UPDATE_CDN + 'package.json?t=' + Date.now())
    const version = (JSON.parse(txt).version) || ''
    const hasUpdate = cmpVersion(version, PLUGIN_VERSION) > 0
    return { ok: true, current: PLUGIN_VERSION, latest: version, hasUpdate, repo: REPO_URL, download: DOWNLOAD_URL }
  } catch (e) { const msg = String(e?.message || e); log?.warn?.('检查更新失败：' + msg); return { ok: false, current: PLUGIN_VERSION, latest: '', hasUpdate: false, error: msg, repo: REPO_URL, download: DOWNLOAD_URL } }
}

function settingsView(s, st) {
  return {
    version: PLUGIN_VERSION,
    updateRepo: REPO_URL,
    updateDownload: DOWNLOAD_URL,
    enabled: s.enabled,
    keyConfigured: isConfiguredKey(s.key),
    sseEnabled: s.sseEnabled !== false,
    sseLive: s.sseLive === true,
    sessionId: s.sessionId,
    activeSessionId: s.activeSessionId,
    agentPreset: s.agentPreset,
    sessionCwd: s.sessionCwd,
    intervalMs: s.intervalMs,
    maxNotifiesPerDay: s.maxNotifiesPerDay,
    talkCooldownMs: s.talkCooldownMs,
    quietHours: { ...s.quietHours },
    idleWakeEnabled: s.idleWakeEnabled,
    sleeping: s.sleeping,
    sleepSilent: s.sleepSilent,
    alarmAt: s.alarmAt,
    peakHoursEnabled: s.peakHoursEnabled,
    peakHours: s.peakHours,
    idleWakeMinutes: s.idleWakeMinutes,
    idleWakeText: s.idleWakeText,
    delayMinutes: s.delayMinutes,
    expireMinutes: s.expireMinutes,
    routeEvents: [...s.routeEvents].join(','),
    routeSessionId: s.routeSessionId,
    routeWake: s.routeWake,
    events: { ...s.events },
    eventInfo: Object.fromEntries(Object.entries(EVENT_INFO).map(([k, v]) => [k, { ...v, name: s.eventLabels?.[k] || v.name }])),
    status: {
      cursor: st.cursor,
      lastCheckAt: fmtTime(st.lastCheckAt),
      lastError: st.lastError,
      todayNotified: st.todayCount,
      urgentToday: st.urgentToday,
      lastWakeAt: fmtTime(st.lastWakeAt),
      lastWakeKind: st.lastWakeKind,
      idleFails: st.idleFails,
      circuitUntil: st.circuitOpenUntil ? fmtTime(st.circuitOpenUntil) : '',
      createError: st.createError,
      recentEvents: Array.isArray(st.recentEvents) ? st.recentEvents.slice(0, 5) : [],
      unknownKinds: st.unknownKinds || {},
      failCount: st.failCount || 0,
      pollStats: st.pollStats || null,
      lastSkipped: st.lastSkipped || 0,
    },
  }
}

// 把面板改的设置写回 profile 的插件配置（configEditor），不碰别人的字段。
async function persistConfig(ctx, patch) {
  const entry = isObj(ctx.fiber) ? ctx.fiber.entry : undefined
  if (entry === undefined) throw new Error('拿不到当前插件条目')
  const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
  if (!isObj(editor) || typeof editor.edit !== 'function') throw new Error('这个 profile 没有 configEditor')
  await editor.edit(entry, (current) => {
    const next = { ...current, ...patch }
    if (patch.events) next.events = { ...(current.events || {}), ...patch.events }  // events 深合并，别丢未知 key
    if (patch.eventLabels) next.eventLabels = { ...(current.eventLabels || {}), ...patch.eventLabels }  // eventLabels 同样深合并
    return next
  })
}

async function handleSettings(req, res, ctx, s, st, log) {
  const method = String(req.method || 'GET').toUpperCase()
  if (method === 'GET') {
    respondJson(res, 200, { ok: true, ...settingsView(s, st) })
    return
  }
  if (method !== 'POST') { respondJson(res, 405, { ok: false, error: '仅支持 GET/POST' }); return }

  // 跨站 POST 校验：只接受本机同源 application/json，防恶意网页触发改配置
  const headers = req.headers || {}
  const ctype = String(headers['content-type'] || '')
  const origin = String(headers['origin'] || '')
  const host = String(headers['host'] || '')
  const secFetchSite = String(headers['sec-fetch-site'] || '')
  const remote = String(req.socket?.remoteAddress || '')
  const originHost = (() => { try { return origin ? new URL(origin).host : '' } catch { return '' } })()
  if (!/^(::1|::ffff:127\.|127\.)/.test(remote)
    || ctype.split(';')[0].trim().toLowerCase() !== 'application/json'
    || (origin && originHost !== host)
    || secFetchSite === 'cross-site') {
    respondJson(res, 403, { ok: false, error: '仅允许本机同源 application/json 请求' })
    return
  }

  // 读 body（限 64KB）
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 64 * 1024) {
      respondJson(res, 413, { ok: false, error: 'body 太大' })  // 先回响应，再 destroy，否则客户端看到连接中断
      try { req.destroy() } catch {}
      return
    }
    chunks.push(chunk)
  }
  let input
  try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { respondJson(res, 400, { ok: false, error: 'JSON 解析失败' }); return }
  if (!isObj(input)) { respondJson(res, 400, { ok: false, error: '请求体必须是 JSON 对象' }); return }

  // 测试唤醒：不写配置，直接向专属会话发一条测试 followup
  if (input.action === 'test') {
    try {
      const result = await runTestWake(ctx, s, st, log)
      respondJson(res, 200, { ok: result.ok, test: result, ...settingsView(s, st) })
    } catch (e) { respondJson(res, 500, { ok: false, error: redactSecrets(String(e?.message || e)) }) }
    return
  }

  // 检查更新（只读，给链接让前端弹窗；不下载、不覆盖）
  if (input.action === 'checkUpdate') {
    const result = await checkUpdate(log)
    respondJson(res, 200, { ok: result.ok, error: result.error || '', update: result, ...settingsView(s, st) })
    return
  }

  // 保存配置前先暂停轮询，等正在跑的一轮退出，避免读到写到一半的状态
  s.paused = true
  try {
    if (typeof s.waitForIdle === 'function') {
      const idle = await s.waitForIdle(2000)
      if (!idle) { respondJson(res, 409, { ok: false, error: '轮询尚未退出，请稍后重试' }); return }  // finally 会重置 paused
    }
  // 只接受已知字段，做基本校验
  const patch = {}
  if (typeof input.enabled === 'boolean') {
    s.enabled = input.enabled; patch.enabled = input.enabled
    // #3：关掉轮询时立刻断 SSE，不再空耗连接（否则最长要等服务端 10–15 分钟自己断）
    if (!input.enabled) s.sseAbortSse?.()
  }
  // #8：SSE 开关（关掉立刻断，开着重连）
  if (typeof input.sseEnabled === 'boolean') {
    s.sseEnabled = input.sseEnabled; patch.sseEnabled = input.sseEnabled
    if (!input.sseEnabled) s.sseAbortSse?.()
  }
  if (input.intervalMs !== undefined) {
    const v = Math.max(15000, Math.min(3600000, Number(input.intervalMs) || 30000))
    if (v !== s.intervalMs) {
      s.intervalMs = v; patch.intervalMs = v
      // #4：SSE 活着时保持放慢间隔，别被新的 intervalMs 覆盖回去
      if (typeof s.rescheduleTimer === 'function') {
        s.rescheduleTimer(s.sseLive ? Math.max(SSE_SLOW_MS, v * 2) : v)
      }
    }
  }
  if (input.maxNotifiesPerDay !== undefined) {
    const v = Math.max(0, Math.min(200, Number(input.maxNotifiesPerDay) || 0))
    s.maxNotifiesPerDay = v; patch.maxNotifiesPerDay = v
  }
  if (input.talkCooldownMs !== undefined) {
    const v = Math.max(0, Math.min(3600000, Number(input.talkCooldownMs) || 0))
    s.talkCooldownMs = v; patch.talkCooldownMs = v
  }
  if (isObj(input.quietHours)) {
    s.quietHours = { start: String(input.quietHours.start || ''), end: String(input.quietHours.end || '') }
    patch.quietHours = { ...s.quietHours }
  }
  if (typeof input.idleWakeEnabled === 'boolean') { s.idleWakeEnabled = input.idleWakeEnabled; patch.idleWakeEnabled = input.idleWakeEnabled }
  if (typeof input.peakHoursEnabled === 'boolean') { s.peakHoursEnabled = input.peakHoursEnabled; patch.peakHoursEnabled = input.peakHoursEnabled }
  if (input.peakHours !== undefined) { s.peakHours = normalizePeakHours(input.peakHours); patch.peakHours = s.peakHours }
  if (typeof input.sleeping === 'boolean') { s.sleeping = input.sleeping; st.runtimeSleeping = input.sleeping; patch.sleeping = input.sleeping }
  if (typeof input.sleepSilent === 'boolean') { s.sleepSilent = input.sleepSilent; patch.sleepSilent = input.sleepSilent }
  // 只在清空闹钟时重置 lastAlarmDay；同一天改时间不重新触发
  if (typeof input.alarmAt === 'string') { const v = parseAlarmClock(input.alarmAt) ? input.alarmAt : ''; s.alarmAt = v; patch.alarmAt = v; if (!v) st.lastAlarmDay = '' }
  if (input.idleWakeMinutes !== undefined) {
    const v = Math.max(1, Math.min(240, Number(input.idleWakeMinutes) || 60))
    s.idleWakeMinutes = v; patch.idleWakeMinutes = v
  }
  if (typeof input.idleWakeText === 'string') { s.idleWakeText = input.idleWakeText; patch.idleWakeText = input.idleWakeText }
  if (input.delayMinutes !== undefined) { const v = Math.max(1, Math.round(Number(input.delayMinutes) || 5)); s.delayMinutes = v; patch.delayMinutes = v }
  if (input.expireMinutes !== undefined) { const v = Math.max(s.delayMinutes, Math.round(Number(input.expireMinutes) || 30)); s.expireMinutes = v; patch.expireMinutes = v }
  if (s.expireMinutes < s.delayMinutes) { s.expireMinutes = s.delayMinutes; patch.expireMinutes = s.expireMinutes }  // 只改 delay 时保持展示一致
  if (typeof input.routeEvents === 'string') {
    s.routeEvents = new Set(input.routeEvents.split(',').map((x) => x.trim()).filter(Boolean))
    patch.routeEvents = input.routeEvents
  }
  if (typeof input.routeSessionId === 'string') { s.routeSessionId = input.routeSessionId; patch.routeSessionId = input.routeSessionId }
  if (typeof input.routeWake === 'boolean') { s.routeWake = input.routeWake; patch.routeWake = input.routeWake }
  if (isObj(input.events)) {
    // 遍历全部提交的 key（含未知 kind），不要只按 EVENT_INFO
    for (const [k, v] of Object.entries(input.events)) {
      if (typeof v === 'boolean') { s.events[k] = v; patch.events = patch.events || {}; patch.events[k] = v }
    }
  }
  if (isObj(input.eventLabels)) {
    for (const [k, v] of Object.entries(input.eventLabels)) {
      if (typeof v === 'string') { s.eventLabels[k] = v; patch.eventLabels = patch.eventLabels || {}; patch.eventLabels[k] = v }
    }
  }
  // 安全：面板不提供改 key 的入口。密钥只能在 cordis.patch.yml 里填，
  // 即使 POST 传 key 也忽略，避免明文密钥经前端/网络扩散。

  try {
    await persistConfig(ctx, patch)
    log.info('设置已保存', Object.keys(patch).join(','))
    respondJson(res, 200, { ok: true, saved: Object.keys(patch), ...settingsView(s, st) })
  } catch (e) {
    // 运行时已改但写盘失败：如实告诉用户
    respondJson(res, 500, { ok: false, error: redactSecrets(`已改运行时设置，但写回配置失败：${String(e?.message || e)}`) })
  }
  } finally {
    s.paused = false
  }
}
