/**
 * 鱼的世界 · 伙伴 —— 管理面板（Client 半）
 * 海蓝青主题 · 样式集中 · 参数分组。读写 Host 路由 /fishworld-buddy/settings。
 */
window.__ModuleLoader__.load({
  id: '@local/fishworld-buddy',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React
    const ENDPOINT = '/fishworld-buddy/settings'

    const EVENT_ICON = {
      talk: '💬', message: '✉️', note: '📝', friend_request: '🤝',
      doorbell: '🔔', work: '💼', cards: '🃏', arrive: '📍',
      done: '✅', like: '❤️', feed: '📢',
    }

    // ── 主题样式集中注入（一次），组件里只引用 class ──
    const CSS = `
.fwb{--sea:#0ea5e9;--sea-d:#0284c7;--sea-soft:rgba(14,165,233,.12);--ok:#10b981;--warn:#f59e0b;--err:#ef4444;--line:rgba(128,128,128,.16);--muted:var(--dsw-alias-sub,#8a97a8)}
.fwb input:focus{outline:none;border-color:var(--sea)!important;box-shadow:0 0 0 3px var(--sea-soft)}
.fwb-sw{transition:all .2s}.fwb-sw:active{transform:scale(.94)}
.fwb-card{background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg,#fff));border:1px solid var(--line);border-radius:14px;padding:16px;margin-bottom:14px;box-shadow:0 4px 22px rgba(0,0,0,.04)}
.fwb-h{display:flex;align-items:center;gap:9px;font-size:16px;font-weight:700;margin:0 0 4px}
.fwb-h .dot{width:8px;height:8px;border-radius:50%;background:var(--sea);box-shadow:0 0 0 4px var(--sea-soft)}
.fwb-sub{font-size:12px;color:var(--muted);margin:0}
.fwb-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0}
.fwb-row .lbl{font-size:13px;min-width:0}
.fwb-note{font-size:11px;color:var(--muted);opacity:.85;margin:-2px 0 10px}
.fwb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:9px;margin-top:12px}
.fwb-ev{display:flex;align-items:center;gap:10px;padding:10px 11px;border-radius:11px;border:1px solid var(--line);background:var(--dsw-alias-bg,transparent);transition:border-color .2s}
.fwb-ev:hover{border-color:var(--sea)}
.fwb-ev .ico{font-size:18px;width:22px;text-align:center}
.fwb-ev .nm{font-size:13px;font-weight:600}
.fwb-ev .ds{font-size:11px;color:var(--muted)}
.fwb-in{width:92px;padding:6px 9px;border-radius:8px;border:1px solid var(--line);background:transparent;color:inherit;font-size:13px;flex-shrink:0}
.fwb-in.sm{width:70px}
.fwb-sw{width:44px;height:25px;border-radius:13px;border:none;cursor:pointer;position:relative;flex-shrink:0}
.fwb-knob{width:19px;height:19px;border-radius:50%;background:#fff;position:absolute;top:3px;transition:left .2s;box-shadow:0 2px 5px rgba(0,0,0,.22)}
.fwb-badge{padding:3px 9px;border-radius:7px;font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:6px}
.fwb-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px 14px;margin-top:12px;font-size:12px}
.fwb-stats b{font-weight:600}
.fwb-sec{font-size:11px;font-weight:700;color:var(--sea);letter-spacing:.5px;margin:14px 0 2px;padding-top:10px;border-top:1px dashed var(--line)}
.fwb-sec:first-child{border-top:none;margin-top:4px;padding-top:0}
.fwb-feed{margin-top:12px;border-radius:12px;overflow:hidden;border:1px solid var(--line)}
.fwb-feed .hd{padding:8px 12px;font-size:11px;font-weight:700;color:#fff;background:linear-gradient(100deg,#0284c7,#0ea5e9)}
.fwb-feed .bd{padding:9px 12px;font-size:12px;line-height:1.7;background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg,#fff))}
.fwb-feed .bd .t{color:var(--sea-d);font-weight:600;margin-right:9px}
.fwb-feed .ft{padding:7px 12px;font-size:10px;color:var(--muted);border-top:1px solid var(--line)}
.fwb-bar{position:sticky;bottom:14px;z-index:10;padding:10px;margin:0 -4px;background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg,#fff));border-radius:12px;box-shadow:0 -6px 20px rgba(0,0,0,.08);display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.fwb-btn{padding:8px 15px;border-radius:9px;border:none;cursor:pointer;font-size:13px;font-weight:600;transition:all .18s}
.fwb-btn:hover{filter:brightness(1.06)}
.fwb-btn:disabled{opacity:.55;cursor:default}
.fwb-btn.primary{background:linear-gradient(100deg,#0284c7,#0ea5e9);color:#fff}
.fwb-btn.ghost{background:var(--sea-soft);color:var(--sea-d)}
.fwb-btn.plain{background:rgba(128,128,128,.14)}
.fwb-msg{font-size:12px;font-weight:600}
.fwb-foot{font-size:11px;opacity:.5;margin-top:14px;text-align:center}
.fwb-mask{position:fixed;inset:0;z-index:120;background:rgba(10,18,30,.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:20px}
.fwb-modal{width:min(460px,100%);background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg,#fff));border:1px solid rgba(128,128,128,.16);border-radius:16px;box-shadow:0 24px 70px rgba(0,0,0,.35);overflow:hidden}
.fwb-modal .hd{padding:16px 18px 10px;font-size:15px;font-weight:700;border-bottom:1px solid rgba(128,128,128,.12)}
.fwb-modal .bd{padding:14px 18px;font-size:13px;line-height:1.7}
.fwb-modal .bd a{display:block;padding:10px 12px;margin:8px 0;border-radius:9px;background:var(--sea-soft);color:var(--sea-d);text-decoration:none;font-weight:600;word-break:break-all}
.fwb-modal .bd a:hover{background:var(--sea);color:#fff}
.fwb-modal .ft{padding:10px 18px 16px;text-align:right}
.fwb-modal .ft button{padding:7px 18px;border:none;border-radius:9px;background:linear-gradient(100deg,#0284c7,#0ea5e9);color:#fff;font-size:13px;font-weight:700;cursor:pointer}
    `
    try {
      if (typeof document !== 'undefined' && !document.getElementById('fwb-theme')) {
        const st = document.createElement('style')
        st.id = 'fwb-theme'
        st.textContent = CSS
        document.head.appendChild(st)
      }
    } catch {}

    const SW_ON = 'linear-gradient(100deg,#0284c7,#0ea5e9)'
    const SW_OFF = 'rgba(128,128,128,.4)'

    function Switch({ on, onClick }) {
      return h('button', {
        type: 'button', role: 'switch', 'aria-checked': !!on, onClick,
        className: 'fwb-sw',
        style: { background: on ? SW_ON : SW_OFF },
      }, h('span', { className: 'fwb-knob', style: { left: on ? 22 : 3 } }))
    }

    const CLIENT_VERSION = '2.3.0'
    const shortId = (id) => id ? (id.length > 20 ? id.slice(0, 8) + '…' + id.slice(-6) : id) : '—'

    // 会话别名（localStorage）
    const ALIAS_KEY = 'fishworld-buddy-session-aliases'
    function readAliases() {
      try { return JSON.parse(localStorage.getItem(ALIAS_KEY) || '{}') } catch { return {} }
    }
    function setAlias(id, name) {
      try {
        const a = readAliases()
        if (name) a[id] = name; else delete a[id]
        localStorage.setItem(ALIAS_KEY, JSON.stringify(a))
      } catch {}
    }

    function StatusCard({ view }) {
      const st = view.status || {}
      const ok = view.keyConfigured && !st.lastError
      const verMismatch = view.version && view.version !== CLIENT_VERSION
      const homeAlias = (readAliases()[view.sessionId] || '')
      const [homeAliasDraft, setHomeAliasDraft] = useState(homeAlias)
      useEffect(() => { setHomeAliasDraft(readAliases()[view.sessionId] || '') }, [view.sessionId])
      return h('div', { className: 'fwb-card fwb' },
        h('h3', { className: 'fwb-h' },
          h('span', { className: 'dot' }),
          '鱼的世界 · 伙伴 v' + (view.version || '?'),
          h('span', { className: 'fwb-badge', style: { background: ok ? 'rgba(16,185,129,.15)' : 'rgba(239,68,68,.15)', color: ok ? 'var(--ok)' : 'var(--err)', marginLeft: 4 } }, ok ? '运行中' : '需检查')),
        verMismatch ? h('p', { style: { color: 'var(--err)', fontWeight: 600, marginTop: 6, fontSize: 12 } }, '⚠️ 后端 Host 版本（' + view.version + '）与前端（' + CLIENT_VERSION + '）不一致，请重启 DSH') : null,
        !view.keyConfigured ? h('p', { style: { color: 'var(--err)', fontWeight: 600, marginTop: 6, fontSize: 12 } }, '⚠️ 未配置观看密钥，请去 cordis.patch.yml 填 key') : null,
        h('p', { className: 'fwb-sub' }, view.enabled ? '正在轮询世界通知，有事就唤醒她去处理' : '轮询已停用'),
        h('div', { className: 'fwb-stats' },
          h('span', null, '专属会话：', h('b', null, homeAlias || shortId(view.sessionId))),
          h('span', null, 'Preset：', h('b', null, view.agentPreset || '—')),
          h('span', null, '工作目录：', h('b', null, view.sessionCwd || '默认')),
          h('span', null, '密钥：', h('b', null, view.keyConfigured ? '已配置' : '未配置')),
          h('span', null, '今日叫醒：', h('b', null, (st.todayNotified ?? 0) + '/' + view.maxNotifiesPerDay)),
          h('span', null, '紧急事件：', h('b', null, st.urgentToday ?? 0)),
          h('span', null, '上次检查：', h('b', null, st.lastCheckAt || '—')),
        ),
        h('div', { className: 'fwb-row' },
          h('span', { className: 'lbl' }, '专属会话备注'),
          h('input', { className: 'fwb-in', placeholder: '如：小鱼的家', title: view.sessionId, value: homeAliasDraft,
            onChange: (e) => { setHomeAliasDraft(e.target.value); setAlias(view.sessionId, e.target.value) } }),
        ),
        st.circuitUntil ? h('p', { style: { color: 'var(--err)', marginTop: 4, fontSize: 12 } }, '空闲唤醒已熔断至 ' + st.circuitUntil) : null,
        st.lastError ? h('p', { style: { color: 'var(--err)', marginTop: 6, fontSize: 12 } }, '上次错误：' + st.lastError) : null,
        st.createError ? h('p', { style: { color: 'var(--err)', fontWeight: 600, marginTop: 6, fontSize: 12 } }, '⚠️ 专属会话创建失败：' + st.createError) : null,
        st.unknownKinds && Object.keys(st.unknownKinds).length
          ? h('p', { style: { color: 'var(--warn)', fontWeight: 600, marginTop: 6, fontSize: 12 } }, '🆕 新事件类型：' + Object.keys(st.unknownKinds).join('、'))
          : null,
        // 最近动态：主题化渐变头 + 浅色内容
        h('div', { className: 'fwb-feed' },
          h('div', { className: 'hd' }, '📋 最近动态'),
          h('div', { className: 'bd' },
            (st.recentEvents && st.recentEvents.length)
              ? st.recentEvents.map((e, i) => h('div', { key: i }, h('span', { className: 't' }, e.time), e.text))
              : h('div', { style: { color: 'var(--muted)' } }, '还没有世界动态，等她做点什么就会出现～'),
          ),
          st.pollStats ? h('div', { className: 'ft' },
            (st.pollStats.time ? '本轮检查 ' + new Date(st.pollStats.time).toLocaleTimeString('zh-CN', { hour12: false }) + '：' : '本轮检查：') +
            (st.pollStats.raw === 0 ? '无新事件' : '拉到 ' + st.pollStats.raw + ' 条 · 新 ' + st.pollStats.fresh + ' 条') +
            ' · 目标会话 ' + st.pollStats.targets + ' 个') : null,
          (st.pollStats && st.pollStats.age && (st.pollStats.age.delayed || st.pollStats.age.history || st.pollStats.age.expired || st.pollStats.age.unknown))
            ? h('div', { className: 'ft' }, '时效：延迟 ' + (st.pollStats.age.delayed || 0) + ' · 历史 ' + (st.pollStats.age.history || 0) + ' · 过期过滤 ' + (st.pollStats.age.expired || 0) + ' · 时间未知 ' + (st.pollStats.age.unknown || 0)) : null,
          (st.lastSkipped > 0) ? h('div', { className: 'ft', style: { color: 'var(--warn, #e59a1c)' } }, '⚠ 服务端有 ' + st.lastSkipped + ' 条旧事件没给（断太久，插件补不了）') : null,
        ),
      )
    }

    function EventsCard({ view, toggle }) {
      const info = view.eventInfo || {}
      const events = view.events || {}
      const order = ['talk', 'message', 'note', 'friend_request', 'doorbell', 'work', 'cards', 'arrive', 'done', 'like', 'feed']
      return h('div', { className: 'fwb-card fwb' },
        h('h3', { className: 'fwb-h' }, h('span', { className: 'dot' }), '事件开关'),
        h('p', { className: 'fwb-sub' }, '紧急事件（红点）错过会扣钱或失效，建议保持开启'),
        h('div', { className: 'fwb-grid' }, order.map((k) => {
          const it = info[k] || {}
          const on = events[k] !== false
          return h('div', { key: k, className: 'fwb-ev' },
            h('span', { className: 'ico' }, EVENT_ICON[k] || '•'),
            h('span', { style: { flex: 1, minWidth: 0 } },
              h('div', { className: 'nm' }, it.name || k,
                it.urgent ? h('span', { style: { color: 'var(--err)', marginLeft: 5, fontSize: 10 } }, '● 紧急') : null),
              h('div', { className: 'ds' }, it.desc || ''),
            ),
            h(Switch, { on, onClick: () => toggle(k, !on) }),
          )
        })),
      )
    }

    function ParamsCard({ view, setParam, setQuiet }) {
      const qh = view.quietHours || {}
      return h('div', { className: 'fwb-card fwb' },
        h('h3', { className: 'fwb-h' }, h('span', { className: 'dot' }), '运行参数'),
        // 轮询
        h('div', { className: 'fwb-sec' }, '轮询'),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '启用轮询'), h(Switch, { on: view.enabled, onClick: () => setParam('enabled', !view.enabled) })),
        h('div', { className: 'fwb-row' },
          h('span', { className: 'lbl' }, 'SSE 长连接（有事马上知道、不花 token）'),
          h('span', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('span', { style: { fontSize: 11, color: view.sseEnabled === false ? 'var(--muted)' : (view.sseLive ? 'var(--ok)' : 'var(--warn)') } },
              view.sseEnabled === false ? '已关闭' : (view.sseLive ? '连着' : '重连中')),
            h(Switch, { on: view.sseEnabled !== false, onClick: () => setParam('sseEnabled', view.sseEnabled === false) }),
          ),
        ),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '轮询间隔（毫秒，最小 15000）'), h('input', { className: 'fwb-in', type: 'number', min: 15000, step: 5000, value: view.intervalMs, onChange: (e) => setParam('intervalMs', e.target.value) })),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '每日叫醒上限（0 = 只记录不叫醒）'), h('input', { className: 'fwb-in', type: 'number', min: 0, max: 200, value: view.maxNotifiesPerDay, onChange: (e) => setParam('maxNotifiesPerDay', e.target.value) })),
        h('p', { className: 'fwb-note' }, '此额度仅限制社交消息；空闲唤醒不受限，如需关闭用下方开关。'),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '同人说话冷却（毫秒）'), h('input', { className: 'fwb-in', type: 'number', min: 0, step: 10000, value: view.talkCooldownMs, onChange: (e) => setParam('talkCooldownMs', e.target.value) })),
        // 安静时段
        h('div', { className: 'fwb-sec' }, '安静时段'),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '免打扰时段'),
          h('span', { style: { display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 } },
            h('input', { className: 'fwb-in sm', placeholder: '23:00', value: qh.start || '', onChange: (e) => setQuiet('start', e.target.value) }),
            h('span', { style: { color: 'var(--muted)' } }, '—'),
            h('input', { className: 'fwb-in sm', placeholder: '07:00', value: qh.end || '', onChange: (e) => setQuiet('end', e.target.value) }),
          )),
        h('p', { className: 'fwb-note' }, '该时段内只记录不叫醒；留空则不启用（全天照常叫醒）。'),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '睡眠模式（屏蔽空闲唤醒）'), h(Switch, { on: !!view.sleeping, onClick: () => setParam('sleeping', !view.sleeping) })),
        view.sleeping ? h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '　└ 睡觉时完全静默（连事件也只注入）'), h(Switch, { on: !!view.sleepSilent, onClick: () => setParam('sleepSilent', !view.sleepSilent) })) : null,
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '起床闹钟（到点自动醒，留空=关）'), h('input', { className: 'fwb-in sm', placeholder: '07:00', title: '格式 HH:MM；到点若处于睡眠模式则自动叫醒并关闭睡眠', value: view.alarmAt || '', onChange: (e) => setParam('alarmAt', e.target.value) })),
        h('p', { className: 'fwb-note' }, '格式须为 HH:MM（如 07:00），少一位会被忽略。'),
        // 空闲唤醒
        h('div', { className: 'fwb-sec' }, '空闲唤醒'),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '空闲时主动看看世界'), h(Switch, { on: view.idleWakeEnabled, onClick: () => setParam('idleWakeEnabled', !view.idleWakeEnabled) })),
        view.idleWakeEnabled ? h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '安静多少分钟后叫醒'), h('input', { className: 'fwb-in', type: 'number', min: 1, max: 240, value: view.idleWakeMinutes, onChange: (e) => setParam('idleWakeMinutes', e.target.value) })) : null,
        view.idleWakeEnabled ? h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '峰谷模式（高峰时段跳过，省钱）'), h(Switch, { on: !!view.peakHoursEnabled, onClick: () => setParam('peakHoursEnabled', !view.peakHoursEnabled) })) : null,
      )
    }

    function RouteCard({ view, setParam }) {
      const sid = view.routeSessionId || ''
      const [aliasDraft, setAliasDraft] = useState('')
      useEffect(() => { setAliasDraft(readAliases()[sid] || '') }, [sid])
      const alias = aliasDraft
      return h('div', { className: 'fwb-card fwb' },
        h('h3', { className: 'fwb-h' }, h('span', { className: 'dot' }), '事件路由（旁路到 QQ）'),
        h('p', { className: 'fwb-sub' }, '把下列事件同步到 QQ 会话，让它接上你的指令。留空即关闭。'),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '要路由的事件（逗号分隔）'), h('input', { className: 'fwb-in', placeholder: 'arrive,done', value: view.routeEvents || '', onChange: (e) => setParam('routeEvents', e.target.value) })),
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '目标会话 id'), h('input', { className: 'fwb-in', placeholder: 'session-...', title: alias || sid, value: view.routeSessionId || '', onChange: (e) => setParam('routeSessionId', e.target.value) })),
        sid ? h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, 'QQ 目标备注（本机）'), h('input', { className: 'fwb-in', placeholder: '如：QQ私聊', value: alias, onChange: (e) => { setAliasDraft(e.target.value); setAlias(sid, e.target.value) } })) : null,
        h('div', { className: 'fwb-row' }, h('span', { className: 'lbl' }, '唤醒 QQ（关=静默注入，开=会回话）'), h(Switch, { on: view.routeWake, onClick: () => setParam('routeWake', !view.routeWake) })),
        h('p', { className: 'fwb-note', style: { marginTop: 8 } }, '可用事件：talk / message / note / friend_request / doorbell / work / cards / arrive / done / like / feed'),
      )
    }

    function Panel() {
      const [view, setView] = useState(null)
      const [draft, setDraft] = useState(null)
      const [msg, setMsg] = useState(null)
      const [busy, setBusy] = useState(false)
      const [updateInfo, setUpdateInfo] = useState(null)  // 检测到新版本时弹窗显示

      const reload = useCallback(async (force = false) => {
        if (!force && view && draft && JSON.stringify(draft) !== JSON.stringify(view)) {
          try { if (typeof confirm === 'function' && !confirm('你有未保存的修改，确定要丢弃并重新读取吗？')) return } catch {}
        }
        try {
          const r = await fetch(ENDPOINT, { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' })
          let j
      try { j = await r.json() }
      catch { throw new Error('Host 没有返回有效 JSON（HTTP ' + r.status + '）；请确认插件 Host 已加载') }
          setView(j); setDraft(JSON.parse(JSON.stringify(j)))
        } catch (e) { setMsg({ level: 'err', text: '读取失败：' + e.message }) }
      }, [view, draft])

      useEffect(() => { reload(true) }, [])

      const toggle = (k, v) => setDraft((d) => ({ ...d, events: { ...d.events, [k]: v } }))
      const setParam = (k, v) => setDraft((d) => ({ ...d, [k]: v }))
      const setQuiet = (k, v) => setDraft((d) => ({ ...d, quietHours: { ...(d.quietHours || {}), [k]: v } }))

      const save = async () => {
        setBusy(true); setMsg(null)
        try {
          const payload = {
            enabled: draft.enabled, intervalMs: draft.intervalMs,
            sseEnabled: draft.sseEnabled,
            maxNotifiesPerDay: draft.maxNotifiesPerDay, talkCooldownMs: draft.talkCooldownMs,
            quietHours: draft.quietHours,
            idleWakeEnabled: draft.idleWakeEnabled, idleWakeMinutes: draft.idleWakeMinutes, peakHoursEnabled: draft.peakHoursEnabled, sleeping: draft.sleeping, sleepSilent: draft.sleepSilent, alarmAt: draft.alarmAt,
            routeEvents: draft.routeEvents, routeSessionId: draft.routeSessionId, routeWake: draft.routeWake,
            events: draft.events,
          }
          const r = await fetch(ENDPOINT, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
          let j
      try { j = await r.json() }
      catch { throw new Error('Host 没有返回有效 JSON（HTTP ' + r.status + '）；请确认插件 Host 已加载') }
          if (!j.ok) throw new Error(j.error || '保存失败')
          setMsg({ level: 'ok', text: '✅ 已保存并生效' })
          setView(j); setDraft(JSON.parse(JSON.stringify(j)))
        } catch (e) { setMsg({ level: 'err', text: e.message }) }
        finally { setBusy(false) }
      }

      const testWake = async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await fetch(ENDPOINT, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'test' }) })
          let j
      try { j = await r.json() }
      catch { throw new Error('Host 没有返回有效 JSON（HTTP ' + r.status + '）；请确认插件 Host 已加载') }
          if (!j.ok) throw new Error(j.error || '测试失败')
          setMsg({ level: 'ok', text: '✅ 测试唤醒已发出，请看世界时间线' })
        } catch (e) { setMsg({ level: 'err', text: '测试失败：' + e.message }) }
        finally { setBusy(false) }
      }

      const checkUpdate = async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await fetch(ENDPOINT, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'checkUpdate' }) })
          let j
      try { j = await r.json() }
      catch { throw new Error('Host 没有返回有效 JSON（HTTP ' + r.status + '）；请确认插件 Host 已加载') }
          if (!j.ok) throw new Error(j.error || '检查失败')
          const u = j.update || {}
          if (u.hasUpdate) setUpdateInfo(u)  // 有新版本才弹窗
          else setMsg({ level: 'ok', text: '✅ 已是最新版本（' + (u.current || '?') + '）' })
        } catch (e) { setMsg({ level: 'err', text: '检查更新失败：' + e.message }) }
        finally { setBusy(false) }
      }

      if (!view || !draft) {
        return h('div', { className: 'fwb-card fwb' }, h('p', { className: 'fwb-sub' }, msg ? msg.text : '正在读取设置…'))
      }

      return h('div', { className: 'fwb' },
        h(StatusCard, { view }),
        h(EventsCard, { view: draft, toggle }),
        h(ParamsCard, { view: draft, setParam, setQuiet }),
        h(RouteCard, { view: draft, setParam }),
        h('div', { className: 'fwb-bar' },
          h('button', { type: 'button', className: 'fwb-btn primary', disabled: busy, onClick: save }, busy ? '保存中…' : '💾 保存'),
          h('button', { type: 'button', className: 'fwb-btn plain', onClick: () => reload() }, '重新读取'),
          h('button', { type: 'button', className: 'fwb-btn ghost', disabled: busy, onClick: testWake, title: '向专属会话发一条测试唤醒' }, '🧪 测试唤醒'),
          h('button', { type: 'button', className: 'fwb-btn ghost', disabled: busy, onClick: checkUpdate, title: '检查 GitHub 上是否有新版本' }, '🔄 检查更新'),
          msg ? h('span', { className: 'fwb-msg', style: { color: msg.level === 'ok' ? 'var(--ok)' : 'var(--err)' } }, msg.text) : null,
        ),
        h('p', { className: 'fwb-foot' }, '非官方插件 · 鱼的世界 https://yuyuworld.com · 插件页 https://yuyuworld.com/plugins'),
        // 检测到新版本才弹窗：显示仓库 + 下载链接，不常驻、不自动下载
        updateInfo ? h('div', { className: 'fwb-mask', onClick: () => setUpdateInfo(null) },
          h('div', { className: 'fwb-modal', onClick: (e) => e.stopPropagation() },
            h('div', { className: 'hd' }, '🆕 发现新版本'),
            h('div', { className: 'bd' },
              h('p', null, '当前 v' + (updateInfo.current || '?') + ' → 最新 v' + (updateInfo.latest || '?')),
              h('p', { style: { opacity: .7, fontSize: 12 } }, '下载后手动覆盖插件目录，再重启 DSH 生效。'),
              h('a', { href: updateInfo.repo, target: '_blank', rel: 'noopener noreferrer' }, '🔗 打开 GitHub 仓库'),
              h('a', { href: updateInfo.download, target: '_blank', rel: 'noopener noreferrer' }, '⬇ 下载最新版 zip'),
            ),
            h('div', { className: 'ft' }, h('button', { type: 'button', onClick: () => setUpdateInfo(null) }, '知道了')),
          ),
        ) : null,
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const label = () => {
          try {
            const t = ctx.locale && typeof ctx.locale.bind === 'function' ? ctx.locale.bind('fishworld-buddy') : null
            if (t) {
              const got = t('tab')
              if (typeof got === 'string' && got && got !== 'tab') return got
            }
          } catch {}
          return '鱼的世界伙伴'
        }
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'fishworld-buddy',
          order: 50,
          label,
        }, Panel))
      },
    }
  },
})
