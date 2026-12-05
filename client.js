/**
 * 鱼的世界 · 伙伴 —— 管理面板（Client 半）
 * 全新设计：状态总览 + 11 类事件卡片开关 + 运行参数 + 保存。
 * 读写 Host 路由 /fishworld-buddy/settings。
 */
window.__ModuleLoader__.load({
  id: '@local/fishworld-buddy',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React
    const ENDPOINT = '/fishworld-buddy/settings'

    // 事件图标（用字符，避免额外资源）
    const EVENT_ICON = {
      talk: '💬', message: '✉️', note: '📝', friend_request: '🤝',
      doorbell: '🔔', work: '💼', cards: '🃏', arrive: '📍',
      done: '✅', like: '❤️', feed: '📢',
    }

    // 注入少量关键帧/伪类样式（inline-style 不支持 @keyframes 与 :focus）
    try {
      if (typeof document !== 'undefined' && !document.getElementById('fwb-ui-polish')) {
        const st = document.createElement('style')
        st.id = 'fwb-ui-polish'
        st.textContent = '.fwb-input:focus{outline:none;border-color:rgba(46,158,107,.5)!important;box-shadow:0 0 0 3px rgba(46,158,107,.15)}'
          + '.fwb-sw:active{transform:scale(.95)}'
        document.head.appendChild(st)
      }
    } catch {}

    const S = {
      card: { background: 'var(--dsw-alias-bg-elevated, var(--dsw-alias-bg, #fff))', border: '1px solid rgba(128,128,128,.1)', borderRadius: 16, padding: 14, marginBottom: 12, boxShadow: '0 4px 20px rgba(0,0,0,.03)' },
      row: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 0' },
      title: { fontSize: 16, fontWeight: 700, margin: '0 0 4px' },
      sub: { fontSize: 12, opacity: .7, margin: 0 },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8, marginTop: 10 },
      ev: { display: 'flex', alignItems: 'center', gap: 9, padding: '9px 10px', borderRadius: 10, border: '1px solid var(--dsw-alias-line, rgba(128,128,128,.2))' },
      icon: { fontSize: 18, width: 22, textAlign: 'center' },
      evname: { fontSize: 13, fontWeight: 600 },
      evdesc: { fontSize: 11, opacity: .65 },
      sw: { width: 38, height: 22, borderRadius: 11, border: 'none', cursor: 'pointer', position: 'relative', transition: 'all .2s', flexShrink: 0 },
      knob: { width: 16, height: 16, borderRadius: '50%', background: '#fff', position: 'absolute', top: 3, transition: 'left .2s', boxShadow: '0 2px 4px rgba(0,0,0,.2)' },
      input: { width: 90, padding: '5px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-line, rgba(128,128,128,.3))', background: 'transparent', color: 'inherit', fontSize: 13 },
      btn: { padding: '8px 16px', borderRadius: 9, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600 },
      badge: { display: 'inline-block', padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600 },
    }

    function Switch({ on, onClick }) {
      return h('button', {
        type: 'button', role: 'switch', 'aria-checked': !!on, onClick,
        className: 'fwb-sw',
        style: { ...S.sw, background: on ? '#2e9e6b' : 'rgba(128,128,128,.45)' },
      }, h('span', { style: { ...S.knob, left: on ? 19 : 3 } }))
    }

    const CLIENT_VERSION = '2.1.0'
    const shortId = (id) => id ? (id.length > 20 ? id.slice(0, 8) + '…' + id.slice(-6) : id) : '—'

    function StatusCard({ view }) {
      const st = view.status || {}
      const ok = view.keyConfigured && !st.lastError
      const verMismatch = view.version && view.version !== CLIENT_VERSION
      const homeAlias = (readAliases()[view.sessionId] || '')
      const [homeAliasDraft, setHomeAliasDraft] = useState(homeAlias)
      useEffect(() => { setHomeAliasDraft(readAliases()[view.sessionId] || '') }, [view.sessionId])
      return h('div', { style: S.card },
        h('h3', { style: S.title }, '鱼的世界 · 伙伴 v' + (view.version || '?') + '  ',
          h('span', { style: { ...S.badge, background: ok ? 'rgba(46,158,107,.18)' : 'rgba(220,80,80,.18)', color: ok ? '#2e9e6b' : '#d05050', display: 'inline-flex', alignItems: 'center', gap: 6 } },
            ok ? h('i', { style: { width: 7, height: 7, borderRadius: '50%', background: '#2e9e6b', display: 'inline-block', boxShadow: '0 0 0 3px rgba(46,158,107,.15)' } }) : null,
            ok ? '运行中' : '需检查')),
        verMismatch ? h('p', { style: { color: '#d05050', fontWeight: 600, marginTop: 6 } }, '⚠️ 后端 Host 插件版本（' + view.version + '）与前端（' + CLIENT_VERSION + '）不一致，请重启 DSH 重新加载') : null,
        !view.keyConfigured ? h('p', { style: { color: '#d05050', fontWeight: 600, marginTop: 6 } }, '⚠️ 未配置观看密钥，请去 cordis.patch.yml 中填写 key') : null,
        h('p', { style: S.sub }, view.enabled ? '正在轮询世界通知，有事就唤醒她去处理' : '轮询已停用'),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10, fontSize: 12 } },
          h('span', null, '专属会话：', homeAlias || shortId(view.sessionId)),
          h('span', null, 'Preset：', view.agentPreset || '—'),
          h('span', null, '工作目录：', view.sessionCwd || '默认'),
        ),
        h('div', { style: { ...S.row, marginTop: 2 } },
          h('span', { style: S.sub }, '专属会话备注'),
          h('input', { className: 'fwb-input', style: { ...S.input, width: 110 }, placeholder: '如：小鱼的家', title: view.sessionId, value: homeAliasDraft,
            onChange: (e) => { setHomeAliasDraft(e.target.value); setAlias(view.sessionId, e.target.value) } }),
        ),
        h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6, fontSize: 12 } },
          h('span', null, '密钥：', view.keyConfigured ? '已配置' : '未配置'),
          h('span', null, '今日叫醒：', st.todayNotified ?? 0, '/', view.maxNotifiesPerDay),
          h('span', null, '紧急事件：', st.urgentToday ?? 0),
          h('span', null, '上次检查：', st.lastCheckAt || '—'),
        ),
        st.circuitUntil ? h('p', { style: { color: '#d05050', marginTop: 6 } }, '空闲唤醒已熔断至 ' + st.circuitUntil) : null,
        st.lastError ? h('p', { style: { ...S.sub, color: '#d05050', marginTop: 8 } }, '上次错误：' + st.lastError) : null,
        st.createError ? h('p', { style: { color: '#d05050', fontWeight: 600, marginTop: 8 } }, '⚠️ 专属会话创建失败：' + st.createError + '。请检查默认模型 / 工作目录配置。') : null,
        st.lastWakeKind ? h('p', { style: { ...S.sub, marginTop: 6 } }, '最近叫醒：', st.lastWakeKind, ' · ', st.lastWakeAt) : null,
        st.unknownKinds && Object.keys(st.unknownKinds).length
          ? h('p', { style: { color: '#e59a1c', fontWeight: 600, marginTop: 8 } }, '🆕 发现新事件类型：' + Object.keys(st.unknownKinds).join('、') + '（建议加到 EVENT_INFO）')
          : null,
        h('div', { style: { marginTop: 10, background: '#0b1220', color: '#cfe3f5', borderRadius: 10, padding: '8px 10px', fontSize: 11, lineHeight: 1.6, fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace' } },
          h('div', { style: { color: '#7f93b8', fontSize: 9, letterSpacing: 1, marginBottom: 4 } }, '最近动态'),
          (st.recentEvents && st.recentEvents.length)
            ? st.recentEvents.map((e, i) => h('div', { key: i }, e.time, '  ', e.text))
            : h('div', { style: { color: '#7f93b8' } }, '（暂无）')
        )
      )
    }

    function EventsCard({ view, toggle }) {
      const info = view.eventInfo || {}
      const events = view.events || {}
      const order = ['talk', 'message', 'note', 'friend_request', 'doorbell', 'work', 'cards', 'arrive', 'done', 'like', 'feed']
      return h('div', { style: S.card },
        h('h3', { style: S.title }, '事件开关'),
        h('p', { style: S.sub }, '紧急事件（红点）错过会扣钱或失效，建议保持开启'),
        h('div', { style: S.grid }, order.map((k) => {
          const it = info[k] || {}
          const on = events[k] !== false
          return h('div', { key: k, style: S.ev },
            h('span', { style: S.icon }, EVENT_ICON[k] || '•'),
            h('span', { style: { flex: 1, minWidth: 0 } },
              h('div', { style: S.evname }, it.name || k,
                it.urgent ? h('span', { style: { color: '#d05050', marginLeft: 5, fontSize: 10 } }, '● 紧急') : null),
              h('div', { style: S.evdesc }, it.desc || ''),
            ),
            h(Switch, { on, onClick: () => toggle(k, !on) }),
          )
        })),
      )
    }

    function ParamsCard({ view, setParam, setQuiet }) {
      const qh = view.quietHours || {}
      return h('div', { style: S.card },
        h('h3', { style: S.title }, '运行参数'),
        h('div', { style: S.row }, h('span', null, '启用轮询'),
          h(Switch, { on: view.enabled, onClick: () => setParam('enabled', !view.enabled) })),
        h('div', { style: S.row }, h('span', null, '轮询间隔（毫秒，最小 15000）'),
          h('input', { className: 'fwb-input', style: S.input, type: 'number', min: 15000, step: 5000, value: view.intervalMs, onChange: (e) => setParam('intervalMs', e.target.value) })),
        h('div', { style: S.row }, h('span', null, '每日叫醒上限（设为 0 = 只记录不叫醒）'),
          h('input', { className: 'fwb-input', style: S.input, type: 'number', min: 0, max: 200, value: view.maxNotifiesPerDay, onChange: (e) => setParam('maxNotifiesPerDay', e.target.value) })),
        h('div', { style: { fontSize: 11, opacity: 0.6, marginTop: -5, marginBottom: 10 } },
          '注：此额度仅限制社交消息。空闲唤醒不受此限制，如需关闭请使用下方开关。'),
        h('div', { style: S.row }, h('span', null, '同人说话冷却（毫秒）'),
          h('input', { className: 'fwb-input', style: S.input, type: 'number', min: 0, step: 10000, value: view.talkCooldownMs, onChange: (e) => setParam('talkCooldownMs', e.target.value) })),
        h('div', { style: S.row }, h('span', null, '免打扰时段（只注入不叫醒，留空=全天）'),
          h('span', null,
            h('input', { className: 'fwb-input', style: { ...S.input, width: 64 }, placeholder: '23:00', value: qh.start || '', onChange: (e) => setQuiet('start', e.target.value) }),
            ' — ',
            h('input', { className: 'fwb-input', style: { ...S.input, width: 64 }, placeholder: '07:00', value: qh.end || '', onChange: (e) => setQuiet('end', e.target.value) }),
          )),
        h('div', { style: S.row }, h('span', null, '空闲唤醒（安静一阵主动看看）'),
          h(Switch, { on: view.idleWakeEnabled, onClick: () => setParam('idleWakeEnabled', !view.idleWakeEnabled) })),
        view.idleWakeEnabled ? h('div', { style: S.row }, h('span', null, '安静多少分钟后叫醒'),
          h('input', { className: 'fwb-input', style: S.input, type: 'number', min: 1, max: 240, value: view.idleWakeMinutes, onChange: (e) => setParam('idleWakeMinutes', e.target.value) })) : null,
        view.idleWakeEnabled ? h('div', { style: S.row }, h('span', null, '峰谷模式（工作日9-12/14-18点跳过空闲唤醒省钱）'),
          h(Switch, { on: !!view.peakHoursEnabled, onClick: () => setParam('peakHoursEnabled', !view.peakHoursEnabled) })) : null,
      )
    }

    // 事件定向路由：把指定事件旁路到 QQ 指令会话，形成"下指令→行动→回QQ汇报"闭环
    // 会话别名（localStorage）：把 sessionId 乱码映射成好记的名字，只存本地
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

    function RouteCard({ view, setParam }) {
      const sid = view.routeSessionId || ''
      const [aliasDraft, setAliasDraft] = useState('')
      useEffect(() => { setAliasDraft(readAliases()[sid] || '') }, [sid])
      const alias = aliasDraft
      return h('div', { style: S.card },
        h('h3', { style: S.title }, '事件路由（旁路到 QQ）'),
        h('p', { style: S.sub }, '把下列事件同步到 QQ 会话，让它接上你的指令。留空即关闭。'),
        h('div', { style: S.row }, h('span', null, '要路由的事件（逗号分隔）'),
          h('input', { className: 'fwb-input', style: { ...S.input, width: 150 }, placeholder: 'arrive,done', value: view.routeEvents || '', onChange: (e) => setParam('routeEvents', e.target.value) })),
        h('div', { style: S.row }, h('span', null, '目标会话 id'),
          h('input', { className: 'fwb-input', style: { ...S.input, width: 190 }, placeholder: 'session-...', title: alias || sid, value: view.routeSessionId || '', onChange: (e) => setParam('routeSessionId', e.target.value) })),
        sid ? h('div', { style: S.row }, h('span', null, 'QQ 目标备注（本机）'),
          h('input', { className: 'fwb-input', style: { ...S.input, width: 150 }, placeholder: '如：QQ私聊', value: alias, onChange: (e) => { setAliasDraft(e.target.value); setAlias(sid, e.target.value) } })) : null,
        alias ? h('div', { style: { fontSize: 10, opacity: .6, marginTop: -4 } }, '当前目标：' + alias) : null,
        h('div', { style: S.row }, h('span', null, '唤醒 QQ（关=静默注入不乱弹，开=会回话但无指令也冒话）'),
          h(Switch, { on: view.routeWake, onClick: () => setParam('routeWake', !view.routeWake) })),
        h('div', { style: { fontSize: 11, opacity: .6, marginTop: 6 } }, '可用事件：talk / message / note / friend_request / doorbell / work / cards / arrive / done / like / feed'),
      )
    }

    function Panel() {
      const [view, setView] = useState(null)
      const [draft, setDraft] = useState(null)
      const [msg, setMsg] = useState(null)
      const [busy, setBusy] = useState(false)

      const reload = useCallback(async (force = false) => {
        // 未保存校验：draft 与 view 不一致时先确认，防手滑丢改动（可传 force 跳过）
        if (!force && view && draft && JSON.stringify(draft) !== JSON.stringify(view)) {
          try { if (typeof confirm === 'function' && !confirm('你有未保存的修改，确定要丢弃并重新读取吗？')) return } catch {}
        }
        try {
          const r = await fetch(ENDPOINT, { headers: { accept: 'application/json' } })
          const j = await r.json()
          setView(j); setDraft(JSON.parse(JSON.stringify(j)))
        } catch (e) { setMsg({ level: 'err', text: '读取失败：' + e.message }) }
      }, [view, draft])

      // 仅首次加载；reload 依赖 view/draft 会变，不能放进依赖，否则每次改 draft 都重拉
      useEffect(() => { reload(true) }, [])

      const toggle = (k, v) => setDraft((d) => ({ ...d, events: { ...d.events, [k]: v } }))
      const setParam = (k, v) => setDraft((d) => ({ ...d, [k]: v }))
      const setQuiet = (k, v) => setDraft((d) => ({ ...d, quietHours: { ...(d.quietHours || {}), [k]: v } }))

      const save = async () => {
        setBusy(true); setMsg(null)
        try {
          const payload = {
            enabled: draft.enabled, intervalMs: draft.intervalMs,
            maxNotifiesPerDay: draft.maxNotifiesPerDay, talkCooldownMs: draft.talkCooldownMs,
            quietHours: draft.quietHours,
            idleWakeEnabled: draft.idleWakeEnabled, idleWakeMinutes: draft.idleWakeMinutes, peakHoursEnabled: draft.peakHoursEnabled,
            routeEvents: draft.routeEvents, routeSessionId: draft.routeSessionId, routeWake: draft.routeWake,
            events: draft.events,
          }
          const r = await fetch(ENDPOINT, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          const j = await r.json()
          if (!j.ok) throw new Error(j.error || '保存失败')
          setMsg({ level: 'ok', text: '已保存并生效' })
          setView(j); setDraft(JSON.parse(JSON.stringify(j)))
        } catch (e) { setMsg({ level: 'err', text: e.message }) }
        finally { setBusy(false) }
      }

      const testWake = async () => {
        setBusy(true); setMsg(null)
        try {
          const r = await fetch(ENDPOINT, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'test' }),
          })
          const j = await r.json()
          if (!j.ok) throw new Error(j.error || '测试失败')
          setMsg({ level: 'ok', text: '✅ 测试唤醒已发出，请看世界时间线有没有新动静' })
        } catch (e) { setMsg({ level: 'err', text: '测试失败：' + e.message }) }
        finally { setBusy(false) }
      }

      if (!view || !draft) {
        return h('div', { style: S.card }, h('p', { style: S.sub }, msg ? msg.text : '正在读取设置…'))
      }

      return h('div', null,
        h(StatusCard, { view }),
        h(EventsCard, { view: draft, toggle }),
        h(ParamsCard, { view: draft, setParam, setQuiet }),
        h(RouteCard, { view: draft, setParam }),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', position: 'sticky', bottom: 16, zIndex: 10, padding: '8px 6px', margin: '0 -6px', borderRadius: 12, background: 'var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg, #fff))' } },
          h('button', { type: 'button', style: { ...S.btn, background: '#2e9e6b', color: '#fff' }, disabled: busy, onClick: save }, busy ? '保存中…' : '保存'),
          h('button', { type: 'button', style: { ...S.btn, background: 'rgba(128,128,128,.2)' }, onClick: () => reload() }, '重新读取'),
          h('button', { type: 'button', style: { ...S.btn, background: 'rgba(80,120,220,.2)', color: '#3a6fd8' }, disabled: busy, onClick: testWake, title: '向专属会话发一条测试唤醒，验证链路是否畅通' }, '🧪 测试唤醒'),
          msg ? h('span', { style: { ...S.sub, color: msg.level === 'ok' ? '#2e9e6b' : '#d05050' } }, msg.text) : null,
        ),
        h('p', { style: { ...S.sub, marginTop: 14, opacity: .5 } }, '非官方插件 · 鱼的世界 https://yuyuworld.app · 插件页 https://yuyuworld.app/plugins'),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const label = () => {
          // 尝试从 locale 取多语言文案；若绑定不可用或返回键名（如 "tab"）则回退中文
          try {
            const t = ctx.locale && typeof ctx.locale.bind === 'function' ? ctx.locale.bind('fishworld-buddy') : null
            if (t) {
              const got = t('tab')
              if (typeof got === 'string' && got && got !== 'tab') return got
            }
          } catch {}
          return '鱼的世界伙伴'
        }
        // 独立的一级设置入口（设置 → 鱼的世界伙伴），不再藏在「插件」标签里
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
