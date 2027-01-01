(function () {
  const now = Date.now()
  const mins = n => now - n * 60 * 1000

  const projects = [
    { key: 'proj-order', name: 'order-service', path: '/workspace/order-service' },
    { key: 'proj-web', name: 'studio-web', path: '/workspace/studio-web' },
    { key: 'proj-edge', name: 'edge-gateway', path: '/workspace/edge-gateway' }
  ]

  const legacy = new URLSearchParams(location.search).has('legacy')
  const composerListeners = new Set()
  const composerPrefs = {
    modelLine:{order:['model','effort','source'],hidden:[],source:'nearest'},
    indicators:['context','quota','reset','cacheHit'], tokenUnit:'locale',
    thread:{thoughtExpand:'collapsed',autoExpandTools:'none',autoExpandDepth:'details'}
  }
  const sampleReadings = legacy ? {
    model:'gpt-5.4', agent:'codex', effort:'medium',
    usage:{turn:{input:3000,output:513,thought:0,cacheRead:300,cacheWrite:0,requestCount:1}}
  } : {
    agent:'pi', model:'magpie/codex/gpt-6.3-astra', effort:'xhigh',
    usage: {
      speed: {rate:35, approx:false, scope:'turn', requests:57, tokens:27700,
        recent:[26,12,9,13,20,14,46,11,27,12,36,19].map(rate => ({rate,tokens:rate * 4})),
        last:{tokens:75,ms:4000,firstTokenMs:3900,generationRate:null},firstToken:{ms:136800,requests:18}},
      context:{used:222000,size:272000},
      tokens:{total:37774,input:9375,output:274,cacheRead:28125,cacheWrite:0},
      lastRequest:{input:2220,output:79,cacheRead:219780,cacheWrite:0}
    }
  }
  const models = {
    providers: [],
    agents: [
      {
        id: 'claude-code',
        name: 'Claude Code',
        harness: 'Claude Code',
        state: 'ready',
        default: true,
        models: [
          { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', efforts: ['low', 'medium', 'high'] },
          { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', efforts: ['low', 'medium', 'high', 'max'] }
        ]
      },
      {
        id: 'codex',
        name: 'Codex',
        harness: 'Codex',
        state: 'ready',
        models: [
          { id: 'gpt-5.4', name: 'GPT-5.4', efforts: ['low', 'medium', 'high', 'xhigh'] },
          { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', efforts: ['low', 'medium', 'high'] }
        ]
      },
      {
        id: 'gemini',
        name: 'Gemini CLI',
        harness: 'Gemini CLI',
        state: 'ready',
        models: [
          { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', efforts: ['low', 'medium', 'high'] },
          { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', efforts: ['low', 'medium', 'high'] }
        ]
      },
      {
        id: 'pi',
        name: 'Pi',
        harness: 'Pi',
        state: 'ready',
        models: [
          { id:'magpie/codex/gpt-6.3-astra',name:'magpie/GPT-6.3 Astra · ChatGPT',efforts:['high','xhigh'] },
          { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', efforts: ['low', 'medium', 'high'] },
          { id: 'deepseek-v3', name: 'DeepSeek V3', efforts: ['low', 'high'] }
        ]
      }
    ]
  }

  const bots = [
    {
      key: 'bot-ada',
      id: 'bot-ada',
      name: 'Ada',
      tag: 'ada',
      handle: 'ada',
      role: '后端架构与核心逻辑，负责接口契约、事务一致性与幂等设计',
      host: 'local',
      label: '本机',
      state: 'ok',
      canAsk: true,
      agent: 'claude-code',
      model: 'claude-sonnet-4-6',
      effort: 'high',
      resolvedModel: { agent: 'claude-code', model: 'claude-sonnet-4-6', effort: 'high', source: 'member' },
      workspace: '',
      resolvedWorkspace: { source: 'project', path: '/workspace/order-service' },
      avatar: { kind: 'pack', pack: 'micah', avatar: 'aria' }
    },
    {
      key: 'bot-ben',
      id: 'bot-ben',
      name: 'Ben',
      tag: 'ben',
      handle: 'ben',
      role: '代码审查与测试验证，负责并发回归用例、边界核查与性能剖析',
      host: 'local',
      label: '本机',
      state: 'ok',
      canAsk: true,
      agent: 'codex',
      model: 'gpt-5.4',
      effort: 'high',
      resolvedModel: { agent: 'codex', model: 'gpt-5.4', effort: 'high', source: 'member' },
      workspace: '',
      resolvedWorkspace: { source: 'project', path: '/workspace/order-service' },
      avatar: { kind: 'pack', pack: 'micah', avatar: 'leo' }
    },
    {
      key: 'bot-cy',
      id: 'bot-cy',
      name: 'Cy',
      tag: 'cy',
      handle: 'cy',
      role: '发布运维与可观测性，负责跨机构建、灰度指标与告警核验',
      host: 'peer-studio',
      label: 'Mac Studio · 办公室',
      state: 'ok',
      canAsk: false,
      agent: '',
      model: '',
      effort: '',
      resolvedModel: { agent: 'gemini', model: 'gemini-2.5-pro', effort: 'medium', source: 'bot' },
      workspace: '',
      resolvedWorkspace: { source: 'default', path: '/srv/order-service' },
      avatar: { kind: 'preset', preset: 'fox', palette: 'fox' }
    },
    {
      key: 'bot-mia',
      id: 'bot-mia',
      name: 'Mia',
      tag: 'mia',
      handle: 'mia',
      role: '前端交互与状态同步，负责控制台体验与响应性能',
      host: 'peer-studio',
      label: 'Mac Studio · 办公室',
      state: 'ok',
      canAsk: false,
      agent: '',
      model: '',
      effort: '',
      resolvedModel: { agent: 'claude-code', model: 'claude-sonnet-4-6', effort: 'medium', source: 'bot' },
      workspace: '',
      resolvedWorkspace: { source: 'default', path: '/srv/studio-web' },
      avatar: { kind: 'pack', pack: 'micah', avatar: 'maya' }
    }
  ]

  function makeInitialRooms() {
    return {
      'room-checkout': {
        id: 'room-checkout',
        title: '支付回调幂等改造',
        avatar: null,
        project: projects[0],
        workspace: '',
        effectiveWorkspace: projects[0].path,
        replyMode: 'auto',
        executionMode: 'work',
        lead: null,
        limits: { maxRounds: 5, maxMessages: 20, turnTimeoutMinutes: 10 },
        people: [bots[0], bots[1], bots[2]],
        pending: [],
        seq: 8,
        memory: '1. 支付回调须保证至少一次投递下的严格幂等，杜绝重复入账。\n2. 幂等键使用 merchant_id + trade_no，与订单状态迁移保持在同一数据库事务内。\n3. 变更完成后须通过 20x 并发重放测试，并核验灰度监控指标。',
        memoryAt: mins(18),
        log: [
          {
            id: 'm1',
            kind: 'owner',
            at: mins(26),
            text: '@ada @ben 线上偶发支付渠道重复回调导致订单状态抖动。请先定位回调处理链路，给出幂等改造方案并补齐并发重放测试。'
          },
          {
            id: 'm2',
            kind: 'system',
            at: mins(26),
            e: 'picked',
            a: { mode: 'mention', tags: ['ada', 'ben'] }
          },
          {
            id: 'm3',
            kind: 'bot',
            author: 'bot-ada',
            at: mins(23),
            tag: 'ada',
            who: 'Ada',
            model: 'claude-sonnet-4-6',
            usage: {quota:{label:'5-hour',used:47,resetsAt:Date.now()+7200000}},
            sid: 'sess-ada-01',
            thinking: '先检索 webhook 回调入口与订单状态机写入逻辑，确认目前是否缺少数据库级唯一约束，再设计最小改动且兼容重试的事务方案。',
            text: '已定位 `src/payments/webhook.ts`：当前实现先查状态再写入，并发回调会同时穿过前置判断。\n\n1. **唯一幂等索引**：为 `payment_events(merchant_id, trade_no)` 建唯一约束，入口执行 `INSERT ... ON CONFLICT DO NOTHING`。\n2. **单事务迁移**：仅插入成功时推进订单状态并写账务流水，重复回调直接返回 `200 OK`。\n\n```ts\nconst inserted = await tx.insertIdempotencyKey(merchantId, tradeNo)\nif (!inserted) return { status: \'duplicate\', ack: true }\nawait tx.transitionOrder(orderId, \'PAID\')\n```',
            tools: [
              { name: 'rg_search', status: 'ok', durationMs: 24, detail: 'handleWebhook in src/payments/' },
              { name: 'read_file', status: 'ok', durationMs: 36, detail: 'src/payments/webhook.ts (186 lines)' }
            ]
          },
          {
            id: 'm4',
            kind: 'bot',
            author: 'bot-ben',
            at: mins(19),
            tag: 'ben',
            who: 'Ben',
            ...sampleReadings,
            sid: 'sess-ben-02',
            re: { kind: 'back', tag: 'ada' },
            thinking: '核对 Ada 的方案在事务回滚、部分超时场景下的幂等键语义，并补写 20 并发重放单测跑一遍完整回归。',
            text: '方案边界清晰。已补齐 20 并发重放与回滚用例，本地回归 `14/14` 全部通过：\n\n- 幂等写入与状态迁移处于同一事务，写流水失败会自动回滚，不会误吞后续重试。\n- 建议同步记录 `duplicate_webhook_total` 指标，方便 `@cy` 在灰度期观测重复回调比例。',
            tools: [
              { name: 'read_file', status: 'ok', durationMs: 28, detail: 'test/payments/webhook.test.ts' },
              { name: 'run_test', status: 'error', durationMs: 92, detail: 'Initial run · duplicate callback' },
              { name: 'run_test', status: 'ok', durationMs: 318, detail: '14/14 passed (20x replay)' }
            ]
          },
          {
            id: 'm5',
            kind: 'bot',
            author: 'bot-cy',
            at: mins(12),
            tag: 'cy',
            who: 'Cy',
            source: 'Mac Studio · 办公室',
            model: 'gemini-2.5-pro',
            text: '收到，已在办公室构建节点核对好 Prometheus 规则与灰度看板模板，合并发布后同步跟踪 `duplicate_webhook_total` 与 P99 延迟。'
          }
        ]
      },
      'room-web': {
        id: 'room-web',
        title: 'Web 控制台性能优化',
        avatar: null,
        project: projects[1],
        workspace: '',
        effectiveWorkspace: projects[1].path,
        replyMode: 'lead',
        executionMode: 'work',
        lead: 'bot-ben',
        limits: { maxRounds: 3, maxMessages: 10, turnTimeoutMinutes: 10 },
        people: [bots[1], bots[3]],
        pending: [],
        seq: 4,
        memory: '首屏可交互时间目标 <= 600ms，长列表滚动稳定 60fps。',
        memoryAt: mins(90),
        log: [
          {
            id: 'a1',
            kind: 'owner',
            at: mins(75),
            text: '排查一下订单明细页切标签时的掉帧问题，看看是不是重复渲染导致的。'
          },
          {
            id: 'a2',
            kind: 'bot',
            author: 'bot-ben',
            at: mins(70),
            tag: 'ben',
            who: 'Ben',
            model: 'gpt-5.4',
            text: '已定位到筛选器每次变更都重建了整表列定义。改为稳定引用并接入虚拟滚动后，切换耗时从 48ms 降到 6ms。'
          }
        ]
      },
      'room-review': {
        id: 'room-review',
        title: 'v1.2 架构方案评审',
        avatar: { kind: 'preset', preset: 'owl', palette: 'sage' },
        project: null,
        workspace: '',
        effectiveWorkspace: '',
        replyMode: 'auto',
        executionMode: 'discuss',
        lead: null,
        limits: { maxRounds: 3, maxMessages: 10, turnTimeoutMinutes: 10 },
        people: [bots[0], bots[1]],
        pending: [],
        seq: 0,
        memory: '只读讨论模式，记录设计取舍与待决事项。',
        memoryAt: mins(180),
        log: []
      },
      '["peer-studio","ops"]': {
        id: '["peer-studio","ops"]',
        rid: 'ops',
        host: 'peer-studio',
        hostName: 'Mac Studio · 办公室',
        title: '跨机发布与健康巡检',
        avatar: null,
        project: projects[2],
        workspace: '/srv/edge-gateway',
        effectiveWorkspace: '/srv/edge-gateway',
        replyMode: 'mention',
        executionMode: 'discuss',
        lead: null,
        limits: { maxRounds: 3, maxMessages: 10, turnTimeoutMinutes: 10 },
        people: [bots[2]],
        pending: [],
        seq: 2,
        memory: '',
        memoryAt: null,
        log: [
          {
            id: 'r1',
            kind: 'bot',
            author: 'bot-cy',
            at: mins(140),
            tag: 'cy',
            who: 'Cy',
            source: 'Mac Studio · 办公室',
            model: 'gemini-2.5-pro',
            text: '办公室节点 3 个核心网关实例健康检查正常，P99 延迟 18ms，内存占用 39%。'
          }
        ]
      }
    }
  }

  let rooms = makeInitialRooms()
  let activeId = 'room-checkout'
  let currentTheme = 'light'
  let currentLocale = 'zh-CN'
  let currentScenario = 'active'
  let activeRound = null
  let replyTimer = null
  let sharedGrants = [{ host: 'peer-studio', id: 'bot-ada' }]
  let closedHosts = []
  let unreadMap = { 'room-web': 2 }

  const themeListeners = new Set()
  const localeListeners = new Set()
  const messageListeners = new Set()

  function emitMessage(msg) {
    for (const fn of messageListeners) {
      try { fn(msg) } catch (e) { console.error(e) }
    }
  }

  function buildGroupSummary(r) {
    const lastMsg = [...r.log].reverse().find(m => m.kind === 'owner' || m.kind === 'bot')
    const isLive = activeRound && activeId === r.id
    return {
      id: r.id,
      rid: r.rid,
      host: r.host,
      title: r.title,
      projectName: r.project?.name || '',
      avatar: r.avatar,
      n: r.people.length,
      unread: unreadMap[r.id] || 0,
      live: !!isLive,
      needs: !!(isLive && activeRound.current?.state === 'needs'),
      current: isLive ? activeRound.current?.tag : null,
      last: lastMsg ? {
        kind: lastMsg.kind,
        tag: lastMsg.tag,
        at: lastMsg.at,
        text: lastMsg.text
      } : null
    }
  }

  function buildPayload(extra = {}) {
    if (currentScenario === 'empty') {
      return {
        room: { id: '', title: '', people: [], log: [], pending: [], memory: '' },
        groups: [],
        hosts: [{ id: 'local', name: '本机', online: true }],
        machines: [],
        bots,
        shared: sharedGrants.map(g => ({ ...g })),
        closed: [...closedHosts],
        projects,
        models,
        mcpServers: [{ name: 'kettu', enabled: true }, { name: 'github', enabled: true }],
        capabilities: { canReadProviders: true, canDriveSessions: true, canReadProjectPaths: true },
        ...extra
      }
    }

    const room = rooms[activeId] || Object.values(rooms)[0]
    activeId = room.id
    return {
      room: structuredClone(room),
      round: activeRound ? structuredClone(activeRound) : null,
      groups: Object.values(rooms).map(buildGroupSummary),
      hosts: [
        { id: 'peer-studio', name: 'Mac Studio · 办公室', online: true, found: 2 },
        { id: 'peer-mini', name: 'Mac mini · 家里', online: false, found: 0 }
      ],
      machines: [
        { id: 'peer-studio', name: 'Mac Studio · 办公室', online: true, state: 'ok' },
        { id: 'peer-mini', name: 'Mac mini · 家里', online: false, state: 'offline' }
      ],
      bots: structuredClone(bots),
      shared: sharedGrants.map(g => ({ ...g })),
      closed: [...closedHosts],
      projects: structuredClone(projects),
      recentProjects: [],
      models: structuredClone(models),
      mcpServers: [
        { name: 'kettu', enabled: true },
        { name: 'github', enabled: true },
        { name: 'postgres', enabled: true }
      ],
      capabilities: {
        canReadProviders: true,
        canDriveSessions: true,
        canReadProjectPaths: true
      },
      ...extra
    }
  }

  function pushState(extra = {}) {
    emitMessage(buildPayload(extra))
  }

  function applyScenario(scenario) {
    clearTimeout(replyTimer)
    currentScenario = scenario
    if (scenario === 'error') {
      emitMessage({ error: { code: 'no_response' } })
      return
    }
    if (scenario === 'empty') {
      activeRound = null
      pushState()
      return
    }
    if (!rooms[activeId]) rooms = makeInitialRooms()
    activeId = 'room-checkout'
    if (scenario === 'live') {
      activeRound = {
        token: 'round-live-1',
        selecting: false,
        route: { mode: 'auto', tags: ['ada', 'ben', 'cy'] },
        done: ['ada'],
        queue: ['cy'],
        failed: [],
        current: {
          tag: 'ben',
          state: 'working',
          since: Date.now() - 42000,
          tokens: 14800,
          ...sampleReadings, sid:'sess-ben-live',
          thinking: '正在验证 20 并发回调重放测试在数据库唯一索引冲突时的事务回滚行为，准备整理指标改动建议。',
          resources:[{kind:'browser'},{kind:'terminal',label:'共作台预览'}],
          tools: [
            { name: 'read_file', status: 'ok', durationMs: 26, detail: 'src/payments/webhook.ts' },
            { name: 'run_test', status: 'ok', durationMs: 318, detail: 'test/payments/webhook.test.ts' }
          ]
        }
      }
    } else {
      activeRound = null
    }
    pushState()
  }

  function handleCommand(cmd) {
    if (!cmd || typeof cmd !== 'object') return
    if (currentScenario === 'error' && cmd.type === 'open') {
      setTimeout(() => emitMessage({ error: { code: 'no_response' } }), 250)
      return
    }

    const room = rooms[cmd.room || activeId]

    switch (cmd.type) {
      case 'composer_items': {
        const paths = cmd.path === 'src' ? [{path:'src/checkout.ts',kind:'file'}] : [
          {path:'src',kind:'folder'}, {path:'README.md',kind:'file'}, {path:'checkout.png',kind:'file'}
        ]
        const items = cmd.source === 'paths' ? paths : cmd.source === 'commands' ? [
          {name:'review'}, {name:'test'}
        ] : [{id:'art_01JYE000000000000000000000',title:'结算页设计稿',project:room.project?.name,type:'web'}]
        setTimeout(() => emitMessage({composerItems:{room:cmd.room,request:cmd.request,items}}), 60)
        return
      }
      case 'draft':
        // The standalone preview has no Kettu composer.
        emitMessage({error:{code:'draft_unavailable'}})
        return
      case 'open':
        setTimeout(() => pushState(), 40)
        return
      case 'resize':
      case 'sync':
        return
      case 'seen':
        if (cmd.room) unreadMap[cmd.room] = 0
        return
      case 'pick':
        if (rooms[cmd.id]) {
          activeId = cmd.id
          unreadMap[cmd.id] = 0
          activeRound = null
          setTimeout(() => pushState({ done: 'pick' }), 60)
        }
        return
      case 'send': {
        if (!room) return
        const id = 'm-' + Date.now()
        room.log.push({
          id,
          client: cmd.client,
          kind: 'owner',
          at: Date.now(),
          text: cmd.text
        })
        room.seq++
        const responder = room.people[0]
        if (responder) {
          activeRound = {
            token: 'round-' + Date.now(),
            selecting: false,
            route: { mode: 'auto', tags: [responder.tag] },
            done: [],
            queue: [],
            failed: [],
            current: { tag: responder.tag, state: 'working', since: Date.now() }
          }
        }
        emitMessage({ accepted: cmd.client, ...buildPayload() })
        if (responder) {
          clearTimeout(replyTimer)
          replyTimer = setTimeout(() => {
            room.log.push({
              id: 'b-' + Date.now(),
              kind: 'bot',
              author: responder.key,
              at: Date.now(),
              tag: responder.tag,
              who: responder.name,
              model: responder.model || 'claude-sonnet-4-6',
              text: '收到消息：「' + cmd.text + '」\n\n已结合绑定目录与群记忆生成响应（本地预览 Mock）。'
            })
            room.seq++
            activeRound = null
            pushState()
          }, 1200)
        }
        return
      }
      case 'stop':
        clearTimeout(replyTimer)
        activeRound = null
        setTimeout(() => pushState({ done: 'stop' }), 60)
        return
      case 'rename':
        if (room && cmd.title?.trim()) room.title = cmd.title.trim()
        setTimeout(() => pushState({ done: 'rename' }), 60)
        return
      case 'mode':
        if (room) {
          if (cmd.mode === 'lead') room.lead = cmd.key
          else {
            room.replyMode = cmd.mode
            room.lead = null
          }
        }
        setTimeout(() => pushState({ done: 'mode' }), 60)
        return
      case 'lead':
        if (room) {
          room.lead = cmd.key || null
          if (cmd.key) room.replyMode = 'lead'
        }
        setTimeout(() => pushState({ done: 'lead' }), 60)
        return
      case 'room_execution':
        if (room) room.executionMode = cmd.executionMode
        setTimeout(() => pushState({ done: 'room_execution' }), 60)
        return
      case 'room_workspace':
        if (room) {
          room.project = projects.find(p => p.key === cmd.projectKey) || null
          room.workspace = cmd.workspace || ''
          room.effectiveWorkspace = room.workspace || room.project?.path || ''
        }
        setTimeout(() => pushState({ done: 'room_workspace' }), 60)
        return
      case 'room_limits':
        if (room && cmd.limits) room.limits = { ...cmd.limits }
        setTimeout(() => pushState({ done: 'room_limits' }), 60)
        return
      case 'memory':
        if (room) {
          room.memory = cmd.text ?? ''
          room.memoryAt = Date.now()
        }
        setTimeout(() => pushState({ done: 'memory' }), 60)
        return
      case 'refresh_catalog':
        setTimeout(() => pushState({ done: 'refresh_catalog' }), 180)
        return
      case 'role':
      case 'member_config': {
        const person = room?.people.find(p => p.key === cmd.key)
        if (person) {
          if (cmd.role !== undefined) person.role = cmd.role
          if (cmd.workspace !== undefined) person.workspace = cmd.workspace
          if (cmd.agent !== undefined) person.agent = cmd.agent || ''
          if (cmd.model !== undefined) person.model = cmd.model || ''
          if (cmd.effort !== undefined) person.effort = cmd.effort || ''
        }
        setTimeout(() => pushState({ done: cmd.type }), 60)
        return
      }
      case 'authorize': {
        const person = room?.people.find(p => p.key === cmd.key)
        if (person) person.canAsk = !!cmd.on
        setTimeout(() => pushState({ done: 'authorize' }), 60)
        return
      }
      case 'invite': {
        const b = bots.find(x => x.key === cmd.key)
        if (room && b && !room.people.some(p => p.key === b.key)) {
          room.people.push(structuredClone(b))
        }
        setTimeout(() => pushState({ done: 'invite' }), 60)
        return
      }
      case 'remove':
        if (room) room.people = room.people.filter(p => p.key !== cmd.key)
        setTimeout(() => pushState({ done: 'remove' }), 60)
        return
      case 'clear':
        if (room) {
          room.log = []
          room.seq++
        }
        setTimeout(() => pushState({ done: 'clear' }), 60)
        return
      case 'delete':
        if (room) {
          delete rooms[room.id]
          const next = Object.keys(rooms)[0]
          activeId = next || ''
          if (!next) currentScenario = 'empty'
        }
        setTimeout(() => pushState({ done: 'delete' }), 60)
        return
      case 'create': {
        const newId = 'room-' + Date.now()
        const proj = projects.find(p => p.key === cmd.projectKey) || null
        const invited = Array.isArray(cmd.keys) ? bots.filter(b => cmd.keys.includes(b.key)) : []
        rooms[newId] = {
          id: newId,
          title: cmd.title?.trim() || '新建群聊',
          avatar: null,
          project: proj,
          workspace: cmd.workspace || '',
          effectiveWorkspace: cmd.workspace || proj?.path || '',
          replyMode: cmd.replyMode === 'lead' ? 'auto' : (cmd.replyMode || 'auto'),
          executionMode: cmd.executionMode || 'work',
          lead: cmd.replyMode === 'lead' ? (cmd.lead || null) : null,
          limits: cmd.limits ? { ...cmd.limits } : { maxRounds: 3, maxMessages: 10, turnTimeoutMinutes: 10 },
          people: structuredClone(invited),
          pending: [],
          seq: 0,
          memory: typeof cmd.memory === 'string' ? cmd.memory.trim() : '',
          memoryAt: typeof cmd.memory === 'string' && cmd.memory.trim() ? Date.now() : null,
          log: []
        }
        currentScenario = 'active'
        activeId = newId
        setTimeout(() => pushState({ done: 'create' }), 60)
        return
      }
      case 'avatar':
        if (room) {
          if (cmd.target === 'member' || cmd.key) {
            const p = room.people.find(x => x.key === cmd.key)
            if (p) {
              const bot = bots.find(x => x.key === cmd.key)
              if (cmd.avatar) {
                p.originalAvatar = bot?.avatar ?? p.originalAvatar ?? p.avatar
                p.avatar = cmd.avatar
                p.customized = true
              } else {
                p.avatar = bot?.avatar ?? p.originalAvatar ?? null
                delete p.customized
                delete p.originalAvatar
              }
            }
          } else {
            room.avatar = cmd.avatar || null
          }
        }
        setTimeout(() => pushState({ done: 'avatar' }), 60)
        return
      case 'share':
        if (cmd.on) {
          if (!sharedGrants.some(g => g.host === cmd.host && g.id === cmd.id)) {
            sharedGrants.push({ host: cmd.host, id: cmd.id })
          }
        } else {
          sharedGrants = sharedGrants.filter(g => !(g.host === cmd.host && g.id === cmd.id))
        }
        setTimeout(() => pushState({ done: 'share' }), 60)
        return
      case 'guest':
        if (cmd.on) {
          closedHosts = closedHosts.filter(h => h !== cmd.host)
        } else if (!closedHosts.includes(cmd.host)) {
          closedHosts.push(cmd.host)
        }
        setTimeout(() => pushState({ done: 'guest' }), 60)
        return
      case 'open_project_room': {
        const proj = projects.find(p => p.key === cmd.projectKey)
        if (proj) {
          handleCommand({ type: 'create', title: proj.name, projectKey: proj.key, keys: ['bot-ada', 'bot-ben'] })
        }
        return
      }
      default:
        setTimeout(() => pushState({ done: cmd.type }), 60)
    }
  }

  function setTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light'
    document.documentElement.dataset.theme = currentTheme
    window.kettu.theme = currentTheme
    for (const fn of themeListeners) fn(currentTheme)
  }

  function setLocale(locale) {
    currentLocale = locale
    window.kettu.locale = currentLocale
    for (const fn of localeListeners) fn(currentLocale)
  }

  window.kettu = {
    ...(legacy ? {} : {composer: {...composerPrefs,limits:'used'},
      onComposer(fn) {
        composerListeners.add(fn)
        return () => composerListeners.delete(fn)
      }
    }),
    theme: currentTheme,
    locale: currentLocale,
    onTheme(fn) {
      themeListeners.add(fn)
      return () => themeListeners.delete(fn)
    },
    onLocale(fn) {
      localeListeners.add(fn)
      return () => localeListeners.delete(fn)
    },
    onMessage(fn) {
      messageListeners.add(fn)
      return () => messageListeners.delete(fn)
    },
    postMessage(cmd) {
      handleCommand(cmd)
    }
  }

  window.__preview = {
    setTheme,
    setLocale,
    setScenario: applyScenario,
    setComposer(value) {
      window.kettu.composer = {...window.kettu.composer,...value}
      for (const fn of composerListeners) fn(window.kettu.composer)
    },
    getState: () => ({ theme: currentTheme, locale: currentLocale, scenario: currentScenario })
  }
})()
