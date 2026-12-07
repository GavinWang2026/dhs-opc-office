const now = Date.now()

export const DEMO_TEAM = {
  id: 'demo:opc',
  name: '阿岚工作室',
  isGroup: true,
  virtual: false,
  members: [
    { id: 'chief', name: '阿岚', role: '主理人 · Chief', color: '#5b8cff' },
    { id: 'engineer', name: '林一', role: '全栈工程', color: '#63c6a5' },
    { id: 'designer', name: '米娅', role: '品牌设计', color: '#ee7b63' },
    { id: 'product', name: '小野', role: '产品策划', color: '#b08cff' },
    { id: 'ops', name: '老周', role: '增长运营', color: '#f2b44c' },
  ],
}

export function seedConversation() {
  return [
    {
      id: 'seed-1',
      role: 'user',
      name: '你',
      text: '今天先把官网首页和报价页推进一下，晚上我想看到能点的版本。',
      ts: now - 1000 * 60 * 26,
    },
    {
      id: 'seed-2',
      role: 'assistant',
      memberId: 'chief',
      name: '阿岚',
      text: '收到。我拆成三块：小野整理报价页的信息架构，米娅出首屏视觉，林一先把页面骨架和交互跑通。我来收口。',
      ts: now - 1000 * 60 * 25,
    },
    {
      id: 'seed-3',
      role: 'assistant',
      memberId: 'product',
      name: '小野',
      text: '报价页我建议先做三档：单人版、团队版、按次合作。每档只留三个关键差异，避免用户比价时迷失。',
      ts: now - 1000 * 60 * 23,
    },
    {
      id: 'seed-4',
      role: 'assistant',
      memberId: 'designer',
      name: '米娅',
      text: '首屏我想用“办公室”的概念：一张长桌、几位同事、屏幕上的工作流。配色延续 DHS 的深蓝，但加一点暖光。',
      ts: now - 1000 * 60 * 21,
    },
    {
      id: 'seed-5',
      role: 'assistant',
      memberId: 'engineer',
      name: '林一',
      text: '骨架已经搭好，路由和聊天输入框能跑。等视觉稿进来我就接样式，今晚可以给你们一个能点的预览。',
      ts: now - 1000 * 60 * 19,
    },
  ]
}

const RULES = [
  {
    match: /(网站|官网|首页|页面|前端|代码|部署|性能|bug|修)/,
    replies: [
      { memberId: 'engineer', text: '页面这块我来。先把首屏、报价页和聊天入口串起来，交互先用最小可用版本，今晚给你可点的预览。' },
      { memberId: 'chief', text: '好，林一先出可运行版本；米娅同步把首屏视觉压进去，别等所有细节都定完。' },
    ],
  },
  {
    match: /(设计|视觉|海报|配色|品牌|logo|图标)/,
    replies: [
      { memberId: 'designer', text: '视觉我先出两版方向：一版偏冷静的深蓝工作台，一版加暖光和纸张质感。你更想要哪种气质？' },
      { memberId: 'chief', text: '先把两版并排给我看，别急着定稿。办公室场景要让人一眼觉得“可以走进去”。' },
    ],
  },
  {
    match: /(报价|定价|价格|客户|合同|收费)/,
    replies: [
      { memberId: 'product', text: '报价页我建议做成三档，每档只讲一个核心差别：一个人用、带团队用、按项目合作。先降低决策成本。' },
      { memberId: 'ops', text: '我可以补一版真实成交话术，把“为什么值这个价”写在 FAQ 里。客户最常问的其实是交付边界。' },
      { memberId: 'chief', text: '小野出结构，老周出话术，米娅做视觉层级。今天先把第一屏定下来。' },
    ],
  },
  {
    match: /(增长|运营|获客|推广|流量|小红书|内容)/,
    replies: [
      { memberId: 'ops', text: '我建议这周先发三条“一个人公司怎么运转”的幕后内容，用办公室画面做封面，比硬广更容易起量。' },
      { memberId: 'chief', text: '可以。内容里别只展示办公室好看，要把“AI 同事真的在干活”讲清楚。' },
    ],
  },
  {
    match: /(会议|开会|计划|排期|进度|今天|明天)/,
    replies: [
      { memberId: 'chief', text: '我把今天收口成三件事：官网可点版本、报价页三档结构、办公室场景的演示录屏。谁卡住就直接在群里说。' },
    ],
  },
  {
    match: /(咖啡|休息|累|放松)/,
    replies: [
      { memberId: 'chief', text: '去吧，咖啡机在休闲区。休息十分钟不会耽误进度，回来我们继续把首页收口。' },
    ],
  },
]

const GENERIC = [
  { memberId: 'chief', text: '收到。我先判断一下优先级：这件事和今天的官网交付直接相关吗？相关就先做，不相关我排到明天。' },
  { memberId: 'product', text: '我补一个角度：先明确这件事的验收标准，不然很容易做着做着跑偏。' },
]

export function demoReplies(text) {
  const rule = RULES.find((r) => r.match.test(text))
  const picked = rule ? rule.replies : GENERIC
  return picked.map((reply, index) => ({
    ...reply,
    delay: 700 + index * 900 + Math.random() * 500,
  }))
}
