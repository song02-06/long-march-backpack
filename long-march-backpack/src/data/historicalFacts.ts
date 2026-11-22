export interface HistoricalFact {
  id: string
  title: string
  text: string
  /** 命中任一 itemId 即展示该条 */
  match: string[]
}

/**
 * 本地核验过的史料白名单。
 * AI 不得再自行生成 historical_fact，只能按本局带出的文物 / 核心物资精确匹配。
 */
export const HISTORICAL_FACTS: HistoricalFact[] = [
  {
    id: 'hook',
    title: '金色的鱼钩',
    match: ['hook'],
    text: '长征过草地时，一位老班长用鱼钩钓鱼煮汤照顾三名生病的小战士，自己却一口未尝，最终牺牲在草地边缘。这枚鱼钩被战友珍藏至今。',
  },
  {
    id: 'page',
    title: '遵义会议',
    match: ['page'],
    text: '1935 年 1 月，中共中央在遵义召开政治局扩大会议，确立了毛泽东在党和红军中的领导地位，是党的历史上一个生死攸关的转折点。',
  },
  {
    id: 'book',
    title: '红军的无线电联络',
    match: ['book'],
    text: '红军时期的无线电密码本关系到全军联络安危。1935 年 6 月中央红军翻越夹金山后，与红四方面军在懋功会师，电波成为连接两支主力军的纽带。',
  },
  {
    id: 'compass',
    title: 'guide 与向导',
    match: ['compass'],
    text: '翻越夹金山时，红军聘请当地藏族、羌族群众作向导，凭借对山间路径与天气的熟悉，在风雪中辨明方向，避免了迷失。',
  },
  {
    id: 'radio',
    title: '拼死护送电台',
    match: ['radio'],
    text: '1935 年 6 月，中央红军翻越第一座大雪山夹金山。电台是部队指挥联络的命脉，红军曾多次拼死保护通信设备，不让联络中断。',
  },
  {
    id: 'chili',
    title: '姜汤与辣椒御寒',
    match: ['chili'],
    text: '据亲历者回忆，翻越夹金山前，红军指战员喝姜汤、嚼辣椒御寒，这一办法来自当地群众的传授。',
  },
  {
    id: 'coat',
    title: '夹金山六月飞雪',
    match: ['coat'],
    text: '夹金山主峰海拔 4114 米，六月仍飞雪。许多指战员只穿单衣，御寒衣物成为翻山时最紧缺的装备之一。',
  },
  {
    id: 'shoes',
    title: '草鞋与减员',
    match: ['shoes'],
    text: '长征途中，草鞋磨穿、脚部冻裂是造成减员的重要原因。两双草鞋轮换穿着，是雪线上稳稳行走的基本保障。',
  },
]

const DEFAULT_FACT: HistoricalFact = {
  id: 'default',
  title: '翻越夹金山',
  match: [],
  text: '1935 年 6 月，中央红军翻越海拔 4114 米的夹金山，随后与红四方面军在懋功会师。这是红军长征中翻越的第一座大雪山。',
}

/** 按优先级匹配白名单：带出的传世文物优先，其次核心物资 */
export function matchHistoricalFact(carriedItemIds: string[]): HistoricalFact {
  for (const fact of HISTORICAL_FACTS) {
    if (fact.match.some((id) => carriedItemIds.includes(id))) return fact
  }
  return DEFAULT_FACT
}

/** 武器 / 电台等常量物品的可读名 */
export function itemLabel(id: string): string {
  const labels: Record<string, string> = {
    radio: '半部电台',
    rifle: '汉阳造步枪',
    chili: '干辣椒',
    bandage: '急救绷带',
    coat: '棉大衣',
  }
  return labels[id] ?? id
}
