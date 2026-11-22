import type { SimStats, Stage } from '../types/game'

export interface StageResult {
  passed: boolean
  reason: string
}

/** 五关递进：负重上限 20 → 19 → 18.5 → 18 → 17.5 斤（方案第一节） */
export const STAGES: Stage[] = [
  {
    id: 1,
    name: '硗碛试装',
    subtitle: '学会取舍',
    weightLimit: 20,
    goal: '全员翻越雪山，三项数值均不为零',
    situation: '天气尚算平稳，先熟悉背囊与雪线的规矩。',
    requireItems: [],
    minStats: {},
  },
  {
    id: 2,
    name: '雪线夜营',
    subtitle: '寒夜考验',
    weightLimit: 19,
    goal: '翻越雪山，且最终体温不低于 40',
    situation: '夜宿雪线，寒风比预想更烈，御寒物资的分量变重了。',
    requireItems: [],
    minStats: { warmth: 40 },
  },
  {
    id: 3,
    name: '垭口风暴',
    subtitle: '双重消耗',
    weightLimit: 18.5,
    goal: '翻越垭口，且体力、士气均不低于 40',
    situation: '垭口风暴骤起，缺氧与疲劳同时啃噬队伍。',
    requireItems: [],
    minStats: { stamina: 40, morale: 40 },
  },
  {
    id: 4,
    name: '电台护送',
    subtitle: '最高任务',
    weightLimit: 18,
    goal: '携带半部电台并全员存活',
    situation: '联络命脉必须带上山顶，哪怕为此丢掉别的物资。',
    requireItems: ['radio'],
    minStats: {},
  },
  {
    id: 5,
    name: '会师突围',
    subtitle: '终极考验',
    weightLimit: 17.5,
    goal: '同时携带电台与步枪，三项数值均不低于 30',
    situation: '最后的山道上有敌军侦察，既要联络，也要自卫。',
    requireItems: ['radio', 'rifle'],
    minStats: { stamina: 30, warmth: 30, morale: 30 },
  },
]

/** 动态负重系数：0.80 + 0.20 ×（当前体力 / 100） */
export function dynamicWeightLimit(base: number, stamina: number): number {
  return Math.max(4, Math.round(base * (0.8 + 0.2 * (stamina / 100)) * 10) / 10)
}

const ITEM_LABEL: Record<string, string> = { radio: '半部电台', rifle: '汉阳造步枪' }

/** 关卡目标由代码判定，与评级相互独立 */
export function evaluateStage(
  stage: Stage,
  finalStats: SimStats,
  survived: boolean,
  carriedItemIds: string[],
): StageResult {
  if (!survived) {
    return { passed: false, reason: '队伍有数值归零，未能翻越雪山，关卡通关失败。' }
  }

  const missing = stage.requireItems.filter((id) => !carriedItemIds.includes(id))
  if (missing.length > 0) {
    const names = missing.map((id) => ITEM_LABEL[id] ?? id).join('、')
    return { passed: false, reason: `本关必须携带：${names}。请重新整备。` }
  }

  for (const [key, minimum] of Object.entries(stage.minStats) as Array<[keyof SimStats, number]>) {
    if (finalStats[key] < minimum) {
      const label = key === 'stamina' ? '体力' : key === 'warmth' ? '体温' : '士气'
      return {
        passed: false,
        reason: `最终${label}为 ${finalStats[key]}，未达到本关要求的 ${minimum}。调整物资再试。`,
      }
    }
  }

  return { passed: true, reason: `目标达成：${stage.goal}。雪线已被踩在脚下。` }
}
