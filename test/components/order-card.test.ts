// **订单卡**（`order-card`）的契约 —— ticket #66 / spec #57 §2 + §6。
//
// 这个组件是订单的**唯一**呈现单元：首页卡用 `home` 变体，订单列表用
// `active` / `history` 两个变体。三条硬边界：
//   1. **组件不导航**：整卡点击与卡内主行动都只 `triggerEvent`，去向归宿主；
//   2. **状态标签与色档只有一套**（`utils/order-status.ts` + `ORDER_STATUS_LABELS`），
//      组件里不得再出现第二张状态表；
//   3. **字段矩阵是逐状态的**：已取消不显示格口 / 时间、已退款不显示金额、
//      已存入已支付显示实付、`TIMEOUT` 终局显示已付 —— 不是「有值就画」。
//
// 断言只落在组件级 seam：`Component()` 定义 + `order` 观察者 + 事件。
// 不渲染模板、不测样式，也不碰任何 `wx.*To`（组件根本不该调用它们）。

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installWxStub } from '../helpers/wx'
import {
  ORDER_COPY,
  ORDER_STATUS_LABELS,
  PICKUP_SHEET_COPY,
  SETTLE_COPY,
} from '../../miniprogram/startup/copy'
import type { OrderSummary } from '../../miniprogram/types/orders'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const cardDir = join(repoRoot, 'miniprogram', 'components', 'order-card')
const cardSource = (): string =>
  readFileSync(join(cardDir, 'order-card.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
const cardWxml = (): string =>
  readFileSync(join(cardDir, 'order-card.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')

interface ComponentDefinition {
  properties: Record<string, { type?: unknown; value?: unknown }>
  data: Record<string, unknown>
  observers?: Record<string, (...args: unknown[]) => void>
  methods: Record<string, (...args: unknown[]) => unknown>
  lifetimes?: Record<string, (...args: unknown[]) => unknown>
}

interface CardInstance {
  data: Record<string, unknown>
  setData: (patch: Record<string, unknown>) => void
  triggerEvent: ReturnType<typeof vi.fn>
  onCardTap: () => void
  onCardAction: () => void
}

const ORDER_ID = 1001

/** 一份 `13.8` 行形状的最小订单 —— 每个用例只覆盖它要测的那几个字段。 */
function order(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: ORDER_ID,
    orderNo: '20250401001',
    lockerId: 11,
    lockerNo: 'WD-01',
    siteName: '万达广场店',
    cellNo: 'S03',
    cellType: 2,
    startAt: null,
    endAt: null,
    status: 2,
    payAmount: null,
    estimatedAmount: null,
    pickupCode: null,
    unpaid: null,
    paid: null,
    ...overrides,
  }
}

let definition: ComponentDefinition | null = null

beforeEach(() => {
  definition = null
  const host = globalThis as unknown as Record<string, unknown>
  host.Component = (def: Record<string, unknown>): void => {
    definition = def as unknown as ComponentDefinition
  }
})

async function loadComponent(): Promise<ComponentDefinition> {
  vi.resetModules()
  await import('../../miniprogram/components/order-card/order-card')
  if (definition === null) throw new Error('order-card.ts 没有调用 Component()')
  return definition
}

function instantiate(def: ComponentDefinition, current: OrderSummary): CardInstance {
  const instance = {
    data: { ...def.data, order: current },
    setData(patch: Record<string, unknown>): void {
      Object.assign(instance.data, patch)
    },
    triggerEvent: vi.fn(),
  } as unknown as CardInstance
  for (const [name, fn] of Object.entries(def.methods)) {
    ;(instance as unknown as Record<string, unknown>)[name] = fn.bind(instance)
  }
  return instance
}

/**
 * 走一遍真实属性观察者 —— 断言看到的就是模板能拿到的渲染模型。
 *
 * `primaryAction` 是**宿主给的那颗按钮的词**（#84）：不传就是「这一行没有主行动」，
 * 与真实模板里属性缺省（`''`）同义。
 */
async function render(
  current: OrderSummary,
  variant: 'home' | 'active' | 'history' | 'arrears',
  primaryAction?: string,
): Promise<CardInstance> {
  const def = await loadComponent()
  const instance = instantiate(def, current)
  instance.data.variant = variant
  if (primaryAction !== undefined) instance.data.primaryAction = primaryAction
  def.observers?.order?.call(instance, current)
  return instance
}

describe('#66 order-card · 入参与事件边界', () => {
  it('⚠️ 属性只有 order / variant / primaryAction，事件只发 tap / action', async () => {
    const definition = await loadComponent()
    // `primaryAction` 是 #84 加的第三个属性：待付卡的「结清」由**宿主**给词，
    // 卡片自己不从 `status` 推断任何 CTA（详见主行动矩阵里的那两条用例）。
    expect(Object.keys(definition.properties).sort()).toEqual([
      'order',
      'primaryAction',
      'variant',
    ])
  })

  it('⚠️ 整卡点击与主行动都只发事件，组件自己不导航', async () => {
    const wxStub = installWxStub()
    const instance = await render(order(), 'active')

    instance.onCardTap()
    expect(instance.triggerEvent).toHaveBeenCalledWith('tap', { id: ORDER_ID })
    expect(wxStub.navigateTo).not.toHaveBeenCalled()
    expect(wxStub.redirectTo).not.toHaveBeenCalled()
    expect(wxStub.switchTab).not.toHaveBeenCalled()

    instance.onCardAction()
    expect(instance.triggerEvent).toHaveBeenCalledWith('action', { id: ORDER_ID })
    expect(wxStub.navigateTo).not.toHaveBeenCalled()
    expect(wxStub.redirectTo).not.toHaveBeenCalled()
    expect(wxStub.switchTab).not.toHaveBeenCalled()
  })

  it('⚠️ 组件源码不出现跳转 API 与页面路径字面量', () => {
    const source = cardSource()
    expect(source).not.toMatch(/wx\.(navigateTo|redirectTo|switchTab|navigateBack)/)
    expect(source).not.toMatch(/['"`]\/?pages\//)
  })

  it('⚠️ 卡内主行动用 catchtap（不冒泡到整卡），整卡自身也 catchtap', () => {
    const wxml = cardWxml()
    expect(wxml).toMatch(/catchtap="onCardAction"/)
    expect(wxml).toMatch(/catchtap="onCardTap"/)
  })
})

describe('#66 order-card · 九种状态标签与色档', () => {
  const cases: Array<{
    name: string
    current: OrderSummary
    variant: 'active' | 'history'
    label: string
    tone: string
  }> = [
    {
      name: '待支付（兜底）',
      current: order({ status: 1, startAt: null, estimatedAmount: null }),
      variant: 'active',
      label: '待支付',
      tone: 'warn',
    },
    {
      name: '待存入',
      current: order({ status: 2, startAt: null }),
      variant: 'active',
      label: '待存入',
      tone: 'ok',
    },
    {
      name: '已存入',
      current: order({ status: 2, startAt: '2025-04-01T09:00:00+08:00' }),
      variant: 'active',
      label: '已存入',
      tone: 'ok',
    },
    {
      name: '已超时',
      current: order({ status: 4, startAt: '2025-04-01T09:00:00+08:00', endAt: null }),
      variant: 'active',
      label: '已超时',
      tone: 'warn',
    },
    {
      name: '超时结束',
      current: order({
        status: 4,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T11:00:00+08:00',
      }),
      variant: 'history',
      label: '超时结束',
      tone: 'muted',
    },
    {
      name: '已完成',
      current: order({
        status: 3,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
      }),
      variant: 'history',
      label: '已完成',
      tone: 'muted',
    },
    {
      name: '已结束',
      current: order({
        status: 5,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
      }),
      variant: 'history',
      label: '已结束',
      tone: 'muted',
    },
    {
      name: '已退款',
      current: order({
        status: 6,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
      }),
      variant: 'history',
      label: '已退款',
      tone: 'muted',
    },
    {
      name: '已取消',
      current: order({ status: 7, startAt: null, endAt: null }),
      variant: 'history',
      label: '已取消',
      tone: 'muted',
    },
  ]

  for (const item of cases) {
    it(`⚠️ ${item.name} → 「${item.label}」/ ${item.tone}`, async () => {
      const instance = await render(item.current, item.variant)
      expect(instance.data.statusLabel).toBe(item.label)
      expect(instance.data.statusTone).toBe(item.tone)
    })
  }

  it('⚠️ 标签逐字来自共享状态表（组件里没有第二张表）', () => {
    expect(ORDER_STATUS_LABELS).toEqual({
      pendingPayment: '待支付',
      waitingDrop: '待存入',
      stored: '已存入',
      timeout: '已超时',
      timeoutEnd: '超时结束',
      completed: '已完成',
      ended: '已结束',
      refunded: '已退款',
      cancelled: '已取消',
    })
    expect(cardSource()).not.toMatch(/待支付|待存入|已存入|已超时|超时结束|已完成|已结束|已退款|已取消/)
  })
})

describe('#66 order-card · 字段 / 金额 / 主行动矩阵', () => {
  it('⚠️ 待存入：只有格口，无时间、无取件码、无金额，主行动「继续等待关门」', async () => {
    const instance = await render(
      order({ status: 2, startAt: null, estimatedAmount: 1800, pickupCode: null }),
      'active',
    )

    expect(instance.data.cellLine).toBe('S03')
    expect(instance.data.showPickupCode).toBe(false)
    expect(instance.data.showAmount).toBe(false)
    expect(instance.data.showAction).toBe(true)
    expect(instance.data.actionLabel).toBe(ORDER_COPY.continueWaiting)
  })

  it('⚠️ 已存入（未支付）：格口 · 存入时间、取件码、参考金额、主行动「开门取件」', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-23T12:00:00+08:00'))
    const instance = await render(
      order({
        status: 2,
        startAt: '2025-04-01T09:00:00+08:00',
        estimatedAmount: 1800,
        pickupCode: '385214',
      }),
      'active',
    )

    // ⚠️ 时间写法全站一套（spec §14.3）：跨年 → 补全年份，前缀「存入」。
    expect(instance.data.cellLine).toBe('S03 · 存入 2025-04-01 09:00')
    expect(instance.data.showPickupCode).toBe(true)
    expect(instance.data.pickupCode).toBe('385214')
    expect(instance.data.showAmount).toBe(true)
    expect(instance.data.amountLabel).toBe(ORDER_COPY.referenceLabel)
    expect(instance.data.amount).toBe('¥18.00')
    expect(instance.data.showAction).toBe(true)
    expect(instance.data.actionLabel).toBe(PICKUP_SHEET_COPY.pickupAction)
  })

  it('⚠️ 列表卡的存入时间也走三档写法（今天 / 当年 / 跨年），不是只省年份', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-23T12:00:00+08:00'))

    const today = await render(
      order({ status: 2, startAt: '2026-10-23T09:05:00+08:00', pickupCode: '385214' }),
      'active',
    )
    expect(today.data.cellLine).toBe('S03 · 存入 今天 09:05')

    const sameYear = await render(
      order({ status: 2, startAt: '2026-04-01T09:00:00+08:00', pickupCode: '385214' }),
      'active',
    )
    expect(sameYear.data.cellLine).toBe('S03 · 存入 04-01 09:00')

    const crossYear = await render(
      order({ status: 3, startAt: '2025-04-01T09:00:00+08:00', endAt: '2025-04-01T10:30:00+08:00' }),
      'history',
    )
    expect(crossYear.data.cellLine).toBe('S03 · 2025-04-01 10:30')
  })

  it('⚠️ 已存入（已支付）：金额词是「实付」，不是「已付」', async () => {
    const instance = await render(
      order({
        status: 2,
        startAt: '2025-04-01T09:00:00+08:00',
        payAmount: 1500,
        estimatedAmount: null,
        pickupCode: '385214',
      }),
      'active',
    )

    expect(instance.data.showAmount).toBe(true)
    expect(instance.data.amountLabel).toBe(ORDER_COPY.paidLabel)
    expect(instance.data.amountLabel).toBe('实付')
    expect(instance.data.amount).toBe('¥15.00')
    expect(instance.data.showAction).toBe(true)
  })

  it('⚠️ 已超时（未取件、已定价）：格口 · 存入时间、取件码、**本次应收**（定格未收，不是还在涨的预估）', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-23T12:00:00+08:00'))
    const instance = await render(
      order({
        status: 4,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: null,
        // 服务端对已超时单的预估仍按 now() 现算（known bias，不在客户端修） ——
        // 它不是定格的应收，金额位不得拿它当数。
        estimatedAmount: 9900,
        unpaid: 2400,
        pickupCode: '385214',
      }),
      'active',
    )

    expect(instance.data.cellLine).toBe('S03 · 存入 2025-04-01 09:00')
    expect(instance.data.showPickupCode).toBe(true)
    expect(instance.data.amountLabel).toBe(ORDER_COPY.receivableLabel)
    expect(instance.data.amountLabel).toBe('本次应收')
    expect(instance.data.amount).toBe('¥24.00')
    expect(JSON.stringify(instance.data)).not.toContain('参考')
    expect(instance.data.actionLabel).toBe(PICKUP_SHEET_COPY.pickupAction)
  })

  it('⚠️ 未定价的超时单（应收定不下来）：**不给取件行动位**，只说「需人工处理」', async () => {
    // A1：`/pickup` 对这类单恒 `3002`（应收未定价，唯一出口是管理端人工闭合）。
    // 卡片若继续给「开门取件」，用户能反复走同一条永远不会成功的路 ——
    // AC #82 要的是「明确告知…不提供重试」。
    const instance = await render(
      order({
        status: 4,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: null,
        // 服务端仍在按 now() 现算 —— 未知 ≠ 零，一个数都不画。
        estimatedAmount: 9900,
        unpaid: null,
      }),
      'active',
    )

    expect(instance.data.showAction).toBe(false)
    expect(instance.data.actionLabel).toBe('')
    expect(instance.data.showAmount).toBe(false)
    // 句子按引用取自 `PICKUP_SHEET_COPY.manualRequired`（不是新写的第二句）。
    expect(instance.data.showHint).toBe(true)
    expect(instance.data.hint).toBe(PICKUP_SHEET_COPY.manualRequired)
  })

  it('⚠️ 已完成：格口 · 取件时间、无取件码、实付、无行动', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-23T12:00:00+08:00'))
    const instance = await render(
      order({
        status: 3,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
        payAmount: 1500,
        pickupCode: '385214',
      }),
      'history',
    )

    expect(instance.data.cellLine).toBe('S03 · 2025-04-01 10:30')
    expect(instance.data.showPickupCode).toBe(false)
    expect(instance.data.amountLabel).toBe(ORDER_COPY.paidLabel)
    expect(instance.data.amount).toBe('¥15.00')
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 超时结束：金额词是「已付」，无行动', async () => {
    const instance = await render(
      order({
        status: 4,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T11:00:00+08:00',
        payAmount: 2400,
      }),
      'history',
    )

    expect(instance.data.amountLabel).toBe(ORDER_COPY.timeoutPaidLabel)
    expect(instance.data.amountLabel).toBe('已付')
    expect(instance.data.amount).toBe('¥24.00')
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 已结束（5）：有实付才显示，无行动', async () => {
    const instance = await render(
      order({
        status: 5,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
        payAmount: 1500,
      }),
      'history',
    )

    expect(instance.data.amountLabel).toBe(ORDER_COPY.paidLabel)
    expect(instance.data.amount).toBe('¥15.00')
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 已退款：不显示金额（退款额不在契约里，「实付」会误导）', async () => {
    const instance = await render(
      order({
        status: 6,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
        payAmount: 1500,
      }),
      'history',
    )

    expect(instance.data.showAmount).toBe(false)
    expect(instance.data.amount).toBe('')
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 已取消：不显示格口与时间，无金额、无行动', async () => {
    const instance = await render(
      order({ status: 7, cellNo: 'S03', startAt: null, endAt: null, payAmount: 1500 }),
      'history',
    )

    expect(instance.data.cellLine).toBe('')
    expect(instance.data.showAmount).toBe(false)
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 待支付兜底：按进行中呈现、无 CTA', async () => {
    const instance = await render(
      order({ status: 1, startAt: null, estimatedAmount: 1800 }),
      'active',
    )

    expect(instance.data.statusLabel).toBe('待支付')
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 待付卡（arrears 变体）：金额词只说「待付」；时间格口照常；自己不给 CTA', async () => {
    // ⚠️ 卡片对 `arrears` 变体**不派生任何主行动**：它既不知道「结清」这个词，
    // 也不从 `status` 推断。物已交付，「取件」在这里是错的（`/pickup` 只会返 3002）。
    // 真正的那颗按钮由宿主传 `primaryAction`（见下面两条用例）。
    const instance = await render(
      order({
        status: 3,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
        payAmount: null,
        unpaid: 3600,
        paid: false,
      }),
      'arrears',
    )

    expect(instance.data.showAmount).toBe(true)
    expect(instance.data.amountLabel).toBe(ORDER_COPY.unpaidLabel)
    expect(instance.data.amountLabel).toBe('待付')
    expect(instance.data.amount).toBe('¥36.00')
    expect(instance.data.showAction).toBe(false)
    expect(instance.data.actionLabel).toBe('')
    expect(instance.data.showPickupCode).toBe(false)
    expect(instance.data.cellLine).toBe('S03 · 2025-04-01 10:30')
  })

  it('⚠️ 待付卡（arrears 变体）在超时结束单上也只说「待付」，不退回「已付」', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-23T12:00:00+08:00'))
    const instance = await render(
      order({
        status: 4,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T11:00:00+08:00',
        payAmount: null,
        unpaid: 2400,
        paid: false,
      }),
      'arrears',
    )

    expect(instance.data.amountLabel).toBe(ORDER_COPY.unpaidLabel)
    expect(instance.data.amount).toBe('¥24.00')
    expect(instance.data.showAction).toBe(false)
  })

  it('⚠️ 待付金额只有一处取数：未交付（`endAt` 空）的行连待付都不画（B4）', async () => {
    // 卡片拿不到 `paid`（守卫只放行 `types/` + `utils/order-amounts.ts`），也不许
    // 为了它放宽守卫 ⇒ 它只问 `deliveredUnpaidAmountOf()` 取那个数，
    // 「已交付 ∧ 未收 > 0」这一半也因此只有一处实现。
    // 未交付的行即使带 `unpaid`，也不该被画成待付（物还在柜里，账还没落定）。
    const instance = await render(
      order({
        status: 4,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: null,
        payAmount: null,
        unpaid: 2400,
        paid: false,
      }),
      'arrears',
    )

    // 超时未取件的单在金额位上走的是「本次应收」那一支（已定价）——
    // 无论走哪一支，都不会落到「待付」这个说法上。
    expect(instance.data.amountLabel).not.toBe(ORDER_COPY.unpaidLabel)
  })

  it('⚠️ 待付卡的「结清」由宿主给词：传了 primaryAction 才有那颗按钮，词逐字用宿主的', async () => {
    const owed = order({
      status: 3,
      startAt: '2025-04-01T09:00:00+08:00',
      endAt: '2025-04-01T10:30:00+08:00',
      payAmount: null,
      unpaid: 3600,
      paid: false,
    })

    const withAction = await render(owed, 'arrears', SETTLE_COPY.action)
    expect(withAction.data.showAction).toBe(true)
    // 词来自宿主（`copy.ts` 的 `SETTLE_COPY.action`），组件里没有第二个「结清」字面量。
    expect(withAction.data.actionLabel).toBe(SETTLE_COPY.action)
    expect(withAction.data.actionLabel).toBe('结清')

    // 没有宿主给词 ⇒ 没有主行动：待付组之外（或宿主还没接线时）不会凭空长出一颗按钮。
    const withoutAction = await render(owed, 'arrears')
    expect(withoutAction.data.showAction).toBe(false)
    expect(withoutAction.data.actionLabel).toBe('')
  })

  it('⚠️ 主行动只发 action 事件（带 id）—— 组件不知道「结清」会去哪', async () => {
    const instance = await render(
      order({
        status: 3,
        startAt: '2025-04-01T09:00:00+08:00',
        endAt: '2025-04-01T10:30:00+08:00',
        payAmount: null,
        unpaid: 3600,
        paid: false,
      }),
      'arrears',
      SETTLE_COPY.action,
    )

    instance.onCardAction()

    expect(instance.triggerEvent).toHaveBeenCalledWith('action', { id: ORDER_ID })
  })

  it('⚠️ home 变体永不画主行动 —— 宿主传了 primaryAction 也不画', async () => {
    const instance = await render(order({ status: 2, startAt: null }), 'home', SETTLE_COPY.action)

    expect(instance.data.showAction).toBe(false)
    expect(instance.data.actionLabel).toBe('')
  })

  it('⚠️ home 变体：无金额、无 CTA；有取件码就显示', async () => {
    const instance = await render(
      order({
        status: 2,
        startAt: '2025-04-01T09:00:00+08:00',
        estimatedAmount: 1800,
        payAmount: 1500,
        pickupCode: '385214',
      }),
      'home',
    )

    expect(instance.data.showAmount).toBe(false)
    expect(instance.data.showAction).toBe(false)
    expect(instance.data.showPickupCode).toBe(true)
    expect(instance.data.pickupCode).toBe('385214')
  })

  it('⚠️ home 变体：存入时间按「今天 / 当年 / 跨年」三档写法显示', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-23T12:00:00+08:00'))

    const today = await render(
      order({ status: 2, cellNo: 'S03', startAt: '2026-10-23T09:05:00+08:00' }),
      'home',
    )
    expect(today.data.cellLine).toBe('S03 · 今天 09:05')

    const sameYear = await render(
      order({ status: 2, cellNo: 'S03', startAt: '2026-04-01T09:00:00+08:00' }),
      'home',
    )
    expect(sameYear.data.cellLine).toBe('S03 · 04-01 09:00')

    const crossYear = await render(
      order({ status: 2, cellNo: 'S03', startAt: '2025-04-01T09:00:00+08:00' }),
      'home',
    )
    expect(crossYear.data.cellLine).toBe('S03 · 2025-04-01 09:00')
  })

  it('⚠️ home 变体：未存入时不显示时间，只留格口', async () => {
    const instance = await render(
      order({ status: 2, cellNo: 'S03', startAt: null }),
      'home',
    )
    expect(instance.data.cellLine).toBe('S03')
  })

  it('⚠️ 金额缺值时不编一个「¥0.00」出来', async () => {
    const instance = await render(
      order({ status: 2, startAt: '2025-04-01T09:00:00+08:00', estimatedAmount: null }),
      'active',
    )

    expect(instance.data.showAmount).toBe(false)
    expect(instance.data.amount).toBe('')
  })
})

describe('#86 order-card · 金额四口径（参考金额 / 本次应收 / 待付 / 实付）', () => {
  interface AmountCase {
    name: string
    current: OrderSummary
    variant: 'active' | 'arrears' | 'history'
    label: string
    amount: string
  }

  const storedAt = '2025-04-01T09:00:00+08:00'
  const endedAt = '2025-04-01T10:30:00+08:00'

  const cases: readonly AmountCase[] = [
    {
      name: '未定价（已存入未取件）→ 参考金额（永远带「参考」二字）',
      current: order({
        status: 2,
        startAt: storedAt,
        estimatedAmount: 1800,
        pickupCode: '385214',
      }),
      variant: 'active',
      label: ORDER_COPY.referenceLabel,
      amount: '¥18.00',
    },
    {
      name: '已定价超时单（未取件）→ 本次应收（取定格的 unpaid，不取还在涨的 estimatedAmount）',
      current: order({
        status: 4,
        startAt: storedAt,
        endAt: null,
        estimatedAmount: 9900,
        unpaid: 2400,
        pickupCode: '385214',
      }),
      variant: 'active',
      label: ORDER_COPY.receivableLabel,
      amount: '¥24.00',
    },
    {
      name: '已定价超时单（旧客端已付）→ 已付，也不退回「参考」',
      current: order({
        status: 4,
        startAt: storedAt,
        endAt: null,
        payAmount: 2400,
        unpaid: 0,
        paid: true,
      }),
      variant: 'active',
      label: ORDER_COPY.timeoutPaidLabel,
      amount: '¥24.00',
    },
    {
      name: '已交付欠费（待付组）→ 待付',
      current: order({
        status: 3,
        startAt: storedAt,
        endAt: endedAt,
        payAmount: null,
        unpaid: 3600,
        paid: false,
      }),
      variant: 'arrears',
      label: ORDER_COPY.unpaidLabel,
      amount: '¥36.00',
    },
    {
      name: '已交付欠费（即使落在历史变体）→ 待付，不是一片空白',
      current: order({
        status: 3,
        startAt: storedAt,
        endAt: endedAt,
        payAmount: null,
        unpaid: 3600,
        paid: false,
      }),
      variant: 'history',
      label: ORDER_COPY.unpaidLabel,
      amount: '¥36.00',
    },
    {
      name: '结清之后（已完成）→ 实付',
      current: order({
        status: 3,
        startAt: storedAt,
        endAt: endedAt,
        payAmount: 3600,
        unpaid: null,
        paid: true,
      }),
      variant: 'history',
      label: ORDER_COPY.paidLabel,
      amount: '¥36.00',
    },
    {
      name: '结清之后（超时结束）→ 已付（TIMEOUT 单不说「已付清」）',
      current: order({
        status: 4,
        startAt: storedAt,
        endAt: endedAt,
        payAmount: 2400,
        unpaid: 0,
        paid: true,
      }),
      variant: 'history',
      label: ORDER_COPY.timeoutPaidLabel,
      amount: '¥24.00',
    },
  ]

  for (const item of cases) {
    it(`⚠️ ${item.name}`, async () => {
      const instance = await render(item.current, item.variant)

      expect(instance.data.showAmount).toBe(true)
      expect(instance.data.amountLabel).toBe(item.label)
      expect(instance.data.amount).toBe(item.amount)
    })
  }

  it('⚠️ 实收为 0 时不画「实付 ¥0」—— 金额位整块不渲染', async () => {
    const instance = await render(
      order({
        status: 3,
        startAt: storedAt,
        endAt: endedAt,
        payAmount: 0,
        unpaid: null,
        paid: true,
      }),
      'history',
    )

    expect(instance.data.showAmount).toBe(false)
    expect(JSON.stringify(instance.data)).not.toContain('¥0.00')
  })

  it('⚠️ 未定价的超时单（unpaid 为 null）：未知 ≠ 零，一个数都不画，也不退回「参考」', async () => {
    // #86 AC1 的未定价分支**不覆盖**这一种单（A5 裁决）：它的应收永远定不下来，
    // 把还在涨的 `estimatedAmount` 标成「参考金额」等于给它一个永远不会成立的账单。
    const instance = await render(
      order({
        status: 4,
        startAt: storedAt,
        endAt: null,
        estimatedAmount: 9900,
        unpaid: null,
      }),
      'active',
    )

    expect(instance.data.showAmount).toBe(false)
    expect(JSON.stringify(instance.data)).not.toContain('参考')
  })
})
