// **取件确认层**（`pickup-sheet`）的契约 —— ticket #82 / spec #81。
//
// 本文件只驱动组件级 seam：`Component()` 定义 + `order` 观察者 + 方法 +
// `wx.request` 响应。断言的是**用户看到什么**（`data`）、**弹层发给了宿主什么**
// （`triggerEvent`）、**发出了哪些请求**（只允许 `13.23` 取件端点）。
//
// ⚠️ **取件不再经过支付**：整条链路（确认层 / 详情 / 列表 / 等待页）一个支付端点都不调。
// 这里改的是既有的支付用例，不是删除 —— `3001` / `8003` / `3002` / `6001` 四条归因
// 逐字保留，只是改由 `13.23` 驱动。
//
// ⚠️ 组件**不导航**：成功后的去向由宿主决定（详情 `redirectTo`、列表 `navigateTo`）。
// 因此这里不会出现任何 `wx.*To` 的目标路径断言 —— 只断言「组件一次都没调」。
//
// ⚠️ `13.23` 响应**恰好四个字段**（`orderStatus` / `receivable` / `unpaid` /
// `openCommandIssued`）：没有 `payNo` / `payAmount` / `paid`。按支付回执去解析它就是
// 把「不收款」读成了「收过款」。`openCommandIssued` 恒 `true`，本组件也零引用
// （全站守卫在 `test/startup/conventions.test.ts`）。

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installWxStub, jsonResponse } from '../helpers/wx'
import { requestsTo, sentRequests } from '../helpers/http'
import { BASE_URL } from '../../miniprogram/request/config'
import { NO_RESULT_COPY, PICKUP_SHEET_COPY } from '../../miniprogram/startup/copy'
import type { PickupOrder } from '../../miniprogram/types/orders'
import type { InstalledWxStub, WxRequestOptions } from '../helpers/wx'

const mocks = vi.hoisted(() => ({
  showToast: vi.fn(),
}))

vi.mock('../../miniprogram/utils/feedback', () => ({
  showToast: mocks.showToast,
}))

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const sheetDir = join(repoRoot, 'miniprogram', 'components', 'pickup-sheet')
const sheetSource = (): string =>
  readFileSync(join(sheetDir, 'pickup-sheet.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
const sheetWxml = (): string =>
  readFileSync(join(sheetDir, 'pickup-sheet.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')
const sheetScss = (): string =>
  readFileSync(join(sheetDir, 'pickup-sheet.scss'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')

const ORDER_ID = 1001
const PICKUP_URL = `${BASE_URL}/api/app/v1/orders/${ORDER_ID}/pickup`
const DETAIL_URL = `${BASE_URL}/api/app/v1/orders/${ORDER_ID}`

/** 一份取件层需要的最小订单视图 —— 详情页由 `13.9` 的 order + locker 拼成。 */
function pickupOrder(overrides: Partial<PickupOrder> = {}): PickupOrder {
  return {
    id: ORDER_ID,
    status: 2,
    startAt: '2025-04-01T09:00:00+08:00',
    endAt: null,
    payAmount: null,
    estimatedAmount: 1800,
    unpaid: null,
    siteName: '万达广场店',
    lockerNo: 'WD-01',
    cellNo: 'S03',
    ...overrides,
  }
}

/** `13.23` 的成功响应 —— 恰好四个字段，没有任何支付回执字段。 */
function pickupBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    code: 0,
    message: 'ok',
    data: {
      orderStatus: 2,
      receivable: 1800,
      unpaid: 1800,
      openCommandIssued: true,
      ...overrides,
    },
  }
}

function businessError(code: number, message: string | null = 'boom'): Record<string, unknown> {
  return { code, message, data: null }
}

interface ComponentDefinition {
  properties: Record<string, { type?: unknown; value?: unknown }>
  data: Record<string, unknown>
  observers?: Record<string, (...args: unknown[]) => void>
  methods: Record<string, (...args: unknown[]) => unknown>
}

interface SheetInstance {
  data: Record<string, unknown>
  setData: (patch: Record<string, unknown>) => void
  triggerEvent: ReturnType<typeof vi.fn>
  onSubmit: () => void
  onKnow: () => void
  onDismiss: () => void
}

let definition: ComponentDefinition | null = null

beforeEach(() => {
  definition = null
  mocks.showToast.mockReset()
  const host = globalThis as unknown as Record<string, unknown>
  host.Component = (def: Record<string, unknown>): void => {
    definition = def as unknown as ComponentDefinition
  }
})

async function loadComponent(): Promise<ComponentDefinition> {
  definition = null
  const host = globalThis as unknown as Record<string, unknown>
  host.Component = (def: Record<string, unknown>): void => {
    definition = def as unknown as ComponentDefinition
  }
  vi.resetModules()
  await import('../../miniprogram/components/pickup-sheet/pickup-sheet')
  delete host.Component
  if (definition === null) throw new Error('pickup-sheet.ts 没有调用 Component()')
  return definition
}

function instantiate(def: ComponentDefinition): SheetInstance {
  const instance = {
    data: { ...def.data },
    setData(patch: Record<string, unknown>): void {
      Object.assign(instance.data, patch)
    },
    triggerEvent: vi.fn(),
  } as unknown as SheetInstance
  const writable = instance as unknown as Record<string, unknown>
  for (const [name, fn] of Object.entries(def.methods)) {
    writable[name] = fn.bind(instance)
  }
  return instance
}

/** 让挂起的微任务链走完（api → request 是纯 Promise 链）。 */
async function settle(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve()
}

/**
 * 手动排队的 `wx.request` 桩 —— 让「开门中」这个中间态可断言。
 *
 * `respondInOrder()` 会在下一个微任务就回话；而本文件需要先看到「开门中…」再回话。
 */
function pendingRequests(wx: InstalledWxStub): WxRequestOptions[] {
  const pending: WxRequestOptions[] = []
  wx.request.mockImplementation((options) => {
    pending.push(options)
  })
  return pending
}

async function openSheet(order: PickupOrder): Promise<SheetInstance> {
  const def = await loadComponent()
  const instance = instantiate(def)
  def.observers?.['order']?.call(instance, order)
  return instance
}

function view(instance: SheetInstance): Record<string, unknown> {
  return instance.data
}

// ---------------------------------------------------------------------------
// 金额口径：只看「这单定价了没有」（旧的三档分支已废）
// ---------------------------------------------------------------------------

describe('#82 pickup-sheet · 金额口径', () => {
  it('⚠️ 入参只有 order，事件只有 success / dismiss / refresh', async () => {
    const def = await loadComponent()
    expect(Object.keys(def.properties)).toEqual(['order'])
    expect(Object.keys(def.methods).sort()).toEqual(
      ['onDismiss', 'onKnow', 'onSubmit'].sort(),
    )
  })

  it('⚠️ 未定价（status=2 / payAmount=null）：参考金额 + 「开门后计入待付」+ 开门取件', async () => {
    const instance = await openSheet(pickupOrder())

    expect(view(instance).visible).toBe(true)
    expect(view(instance).locationLine).toBe('万达广场店 · WD-01 · S03')
    expect(view(instance).showAmount).toBe(true)
    expect(view(instance).amountLabel).toBe(PICKUP_SHEET_COPY.referenceLabel)
    expect(view(instance).amountValue).toBe('¥18.00')
    expect(view(instance).note).toBe(PICKUP_SHEET_COPY.confirmNote)
    expect(view(instance).actionLabel).toBe(PICKUP_SHEET_COPY.pickupAction)
  })

  it('⚠️ 已定价（超时单 status=4 / endAt=null）：本次应收取**定格值**（13.8 行的 unpaid），不是还在涨的预估', async () => {
    // 超时单的 estimatedAmount 按 now 现算、会继续长；定格的那一笔是 unpaid。
    const instance = await openSheet(
      pickupOrder({ status: 4, payAmount: 500, estimatedAmount: 2600, unpaid: 1900 }),
    )

    expect(view(instance).showAmount).toBe(true)
    expect(view(instance).amountLabel).toBe(PICKUP_SHEET_COPY.receivableLabel)
    expect(view(instance).amountLabel).not.toBe(PICKUP_SHEET_COPY.referenceLabel)
    // 1900 = 2400 定格应收 − 500 已付；2600 只是那一刻的现算值，不得上屏。
    expect(view(instance).amountValue).toBe('¥19.00')
    expect(view(instance).note).toBe(PICKUP_SHEET_COPY.confirmNote)
    expect(view(instance).actionLabel).toBe(PICKUP_SHEET_COPY.pickupAction)
  })

  it('⚠️ 超时单的未收为 0（旧客端已通过 13.11 付清）：不画金额位，只留「开门取件」', async () => {
    const instance = await openSheet(pickupOrder({ status: 4, payAmount: 1800, unpaid: 0 }))

    expect(view(instance).showAmount).toBe(false)
    expect(view(instance).amountValue).toBe('')
    expect(view(instance).note).toBe(PICKUP_SHEET_COPY.confirmNote)
    expect(view(instance).actionLabel).toBe(PICKUP_SHEET_COPY.pickupAction)
  })

  it('⚠️ 超时单应收未定价（unpaid 为 null）：不画金额位 —— 未知 ≠ 零', async () => {
    const instance = await openSheet(pickupOrder({ status: 4, unpaid: null }))

    expect(view(instance).showAmount).toBe(false)
    expect(view(instance).amountValue).toBe('')
  })

  it('⚠️ 已定价（已付过的正常单 payAmount!=null）：同样说「本次应收」，不退回参考金额', async () => {
    // 正常单支付成功即定格，13.9 之后回读的就是定格值（不再随时间增长）。
    const instance = await openSheet(
      pickupOrder({ payAmount: 1800, estimatedAmount: 1800, unpaid: 0 }),
    )

    expect(view(instance).showAmount).toBe(true)
    expect(view(instance).amountLabel).toBe(PICKUP_SHEET_COPY.receivableLabel)
    expect(view(instance).amountValue).toBe('¥18.00')
    expect(view(instance).note).toBe(PICKUP_SHEET_COPY.confirmNote)
  })

  it('⚠️ 确认层只说「开门取件」—— 不再有「补缴并开门」这种三档分支按钮', async () => {
    for (const order of [pickupOrder(), pickupOrder({ status: 4 }), pickupOrder({ payAmount: 500 })]) {
      const instance = await openSheet(order)
      expect(view(instance).actionLabel).toBe(PICKUP_SHEET_COPY.pickupAction)
    }
  })

  it('⚠️ 金额缺失时整行不渲染，绝不写「暂不可用」', async () => {
    const instance = await openSheet(pickupOrder({ estimatedAmount: null }))

    expect(view(instance).showAmount).toBe(false)
    expect(view(instance).amountValue).toBe('')
    expect(JSON.stringify(view(instance))).not.toContain('暂不可用')
  })
})

// ---------------------------------------------------------------------------
// 提交：只打取件端点
// ---------------------------------------------------------------------------

describe('#82 pickup-sheet · 提交取件', () => {
  it('⚠️ 取件中：按钮「开门中…」、遮罩不可关、同一次请求在飞时重复提交被挡住', async () => {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder())

    instance.onSubmit()
    instance.onSubmit()
    instance.onSubmit()
    await settle()

    expect(view(instance).phase).toBe('opening')
    expect(view(instance).actionLabel).toBe(PICKUP_SHEET_COPY.opening)
    expect(view(instance).actionDisabled).toBe(true)
    expect(view(instance).overlayClosable).toBe(false)
    const sent = sentRequests(wx.request)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ url: PICKUP_URL, method: 'POST' })
    expect(pending).toHaveLength(1)

    // 取件中遮罩点击不关闭、不发 dismiss。
    instance.onDismiss()
    expect(view(instance).visible).toBe(true)
    expect(instance.triggerEvent).not.toHaveBeenCalled()
  })

  it('⚠️ 整条取件链路零支付端点调用（不走 /pay，也不查 13.9）', async () => {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder())

    instance.onSubmit()
    await settle()
    pending[0]?.success?.(jsonResponse(pickupBody()))
    await settle()

    const sent = sentRequests(wx.request)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(PICKUP_URL)
    expect(sent.filter((request) => request.url.endsWith('/pay'))).toEqual([])
    expect(requestsTo(sent, DETAIL_URL)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// 成功态：只说「请取走物品并关门」+「本次 ¥X 已计入待付」
// ---------------------------------------------------------------------------

describe('#82 pickup-sheet · 成功态', () => {
  it('⚠️ 成功态：标题「请取走物品并关门」+「本次 ¥18.00 已计入待付」+ 一致副行；必须点「知道了」才发 success', async () => {
    const wx = installWxStub()
    wx.switchTab.mockImplementation(() => {})
    wx.navigateTo.mockImplementation(() => {})
    wx.redirectTo.mockImplementation(() => {})
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder())

    instance.onSubmit()
    await settle()
    pending[0]?.success?.(jsonResponse(pickupBody()))
    await settle()

    expect(view(instance).phase).toBe('success')
    expect(view(instance).showSuccess).toBe(true)
    expect(view(instance).successTitle).toBe(PICKUP_SHEET_COPY.successTitle)
    expect(view(instance).showSuccessNote).toBe(true)
    expect(view(instance).successNote).toBe('本次 ¥18.00 已计入待付')
    expect(view(instance).successHint).toBe(PICKUP_SHEET_COPY.successHint)
    expect(view(instance).overlayClosable).toBe(false)
    expect(view(instance).showAction).toBe(false)

    // 成功态不自动跳转、也不自动发事件 —— 必须由用户点「知道了」。
    expect(instance.triggerEvent).not.toHaveBeenCalled()
    instance.onDismiss()
    expect(view(instance).visible).toBe(true)
    expect(instance.triggerEvent).not.toHaveBeenCalled()

    instance.onKnow()
    expect(instance.triggerEvent).toHaveBeenCalledTimes(1)
    expect(instance.triggerEvent.mock.calls[0]?.[0]).toBe('success')
    expect(view(instance).visible).toBe(false)
    expect(wx.switchTab).not.toHaveBeenCalled()
    expect(wx.navigateTo).not.toHaveBeenCalled()
    expect(wx.redirectTo).not.toHaveBeenCalled()
  })

  it('⚠️ 成功态的金额取响应里的未收（unpaid），不是应收，也不是 13.11 的 payAmount', async () => {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder({ status: 4 }))

    instance.onSubmit()
    await settle()
    pending[0]?.success?.(jsonResponse(pickupBody({ orderStatus: 4, receivable: 2400, unpaid: 1900 })))
    await settle()

    expect(view(instance).successNote).toBe('本次 ¥19.00 已计入待付')
  })

  it('⚠️ 已被 13.11 付过的单：未收为 0 时不说「已计入待付」', async () => {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder({ payAmount: 1800 }))

    instance.onSubmit()
    await settle()
    pending[0]?.success?.(jsonResponse(pickupBody({ unpaid: 0 })))
    await settle()

    expect(view(instance).phase).toBe('success')
    expect(view(instance).showSuccessNote).toBe(false)
    expect(view(instance).successNote).toBe('')
    expect(view(instance).successHint).toBe(PICKUP_SHEET_COPY.successHint)
  })

  it('⚠️ 重复点取件按成功处理：门会再开一次，金额沿用服务端已定格值，不重复计', async () => {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder())

    // 第一次失败（费率未配置），回到失败态后可重试。
    instance.onSubmit()
    await settle()
    pending[0]?.success?.(jsonResponse(businessError(6001)))
    await settle()
    expect(view(instance).phase).toBe('failed')

    instance.onSubmit()
    await settle()
    pending[1]?.success?.(jsonResponse(pickupBody()))
    await settle()

    expect(view(instance).phase).toBe('success')
    // 金额是「这次这一单」的，不是把两次加起来。
    expect(view(instance).successNote).toBe('本次 ¥18.00 已计入待付')
    expect(sentRequests(wx.request)).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------
// 失败归因：四条既有归因逐条保留 + 未定价超时单 fail-closed
// ---------------------------------------------------------------------------

describe('#82 pickup-sheet · 失败归因', () => {
  async function submitWith(
    response: Record<string, unknown>,
    orderOverrides: Partial<PickupOrder> = {},
  ): Promise<{ wx: InstalledWxStub; instance: SheetInstance }> {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder(orderOverrides))
    instance.onSubmit()
    await settle()
    pending[0]?.success?.(jsonResponse(response))
    await settle()
    return { wx, instance }
  }

  it('⚠️ 3002（状态不允许）：逐字告知 → 关闭并 refresh 来源页', async () => {
    const { instance } = await submitWith(businessError(3002))

    expect(mocks.showToast).toHaveBeenCalledWith(PICKUP_SHEET_COPY.stateChanged)
    expect(view(instance).visible).toBe(false)
    expect(instance.triggerEvent).toHaveBeenCalledWith('refresh', { missing: false })
  })

  it('⚠️ 未定价的超时单（status=4 + 3002）：告知「需人工处理，请联系客服」，不给重试', async () => {
    const { instance } = await submitWith(businessError(3002, '应收未定价，无法取件'), { status: 4 })

    expect(view(instance).phase).toBe('failed')
    expect(view(instance).visible).toBe(true)
    expect(view(instance).failureMessage).toBe(PICKUP_SHEET_COPY.manualRequired)
    // 不给重试：主按钮整个不渲染，用户只能关掉弹层。
    expect(view(instance).showAction).toBe(false)
    expect(view(instance).overlayClosable).toBe(true)
    expect(instance.triggerEvent).not.toHaveBeenCalled()
  })

  it('⚠️ 死路态仍然只有一个出口：遮罩可关（dismiss），既不刷新也不重试', async () => {
    const { instance } = await submitWith(businessError(3002, '应收未定价，无法取件'), {
      status: 4,
    })

    instance.onDismiss()

    expect(view(instance).visible).toBe(false)
    expect(instance.triggerEvent).toHaveBeenCalledTimes(1)
    expect(instance.triggerEvent).toHaveBeenCalledWith('dismiss')
  })

  it('⚠️ 6001（费率未配置）：逐字告知 → 停留，可重试', async () => {
    const { instance } = await submitWith(businessError(6001))

    expect(view(instance).visible).toBe(true)
    expect(view(instance).phase).toBe('failed')
    expect(view(instance).failureMessage).toBe(PICKUP_SHEET_COPY.feeUnavailable)
    expect(view(instance).showAction).toBe(true)
    expect(instance.triggerEvent).not.toHaveBeenCalled()
    expect(mocks.showToast).not.toHaveBeenCalled()
  })

  it('⚠️ 3001 / 8003（不存在 / 非本人）：统一「订单不存在或已删除」→ 关闭并 refresh(missing)，宿主回列表', async () => {
    for (const code of [3001, 8003]) {
      mocks.showToast.mockReset()
      const { instance } = await submitWith(businessError(code))

      expect(mocks.showToast).toHaveBeenCalledWith(PICKUP_SHEET_COPY.missing)
      expect(view(instance).visible).toBe(false)
      expect(instance.triggerEvent).toHaveBeenCalledWith('refresh', { missing: true })
    }
  })

  it('⚠️ 其他业务码：服务端 message 直出，停留可重试', async () => {
    const { instance } = await submitWith(businessError(9999, '后端给的原因'))

    expect(view(instance).phase).toBe('failed')
    expect(view(instance).failureMessage).toBe('后端给的原因')
    expect(view(instance).visible).toBe(true)
    expect(instance.triggerEvent).not.toHaveBeenCalled()
  })

  it('⚠️ 其他业务码且无 message：兜底「请稍后重试」，停留可重试', async () => {
    const { instance } = await submitWith(businessError(9999, null))

    expect(view(instance).phase).toBe('failed')
    expect(view(instance).failureMessage).toBe(PICKUP_SHEET_COPY.fallback)
  })

  it('⚠️ 网络失败（没收到结果）：停留可重试，不猜、也不再去核对 13.9', async () => {
    const wx = installWxStub()
    const pending = pendingRequests(wx)
    const instance = await openSheet(pickupOrder())

    instance.onSubmit()
    await settle()
    pending[0]?.fail?.({ errMsg: 'request:fail timeout' })
    await settle()

    expect(view(instance).phase).toBe('failed')
    expect(view(instance).failureMessage).toBe(NO_RESULT_COPY)
    expect(view(instance).showAction).toBe(true)
    expect(view(instance).overlayClosable).toBe(true)
    // 幂等且不收款 ⇒ 重试是安全的；没有回执也不去查 13.9（取件端点不产生可回读的金额）。
    const sent = sentRequests(wx.request)
    expect(requestsTo(sent, DETAIL_URL)).toEqual([])
    expect(sent).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// 源码守卫：组件永远不替宿主做决定
// ---------------------------------------------------------------------------

describe('#82 pickup-sheet · 源码守卫', () => {
  it('⚠️ 组件不导航、不写路径字面量、不碰 storage、不直接 import Vant 反馈', async () => {
    const source = sheetSource()
    expect(source).not.toMatch(/\bwx\s*\.\s*(navigateTo|redirectTo|switchTab|reLaunch)\b/)
    expect(source).not.toMatch(/url:\s*['"`]\/?pages\//)
    expect(source).not.toContain('/api/app/v1')
    expect(source).not.toMatch(/\bwx\s*\.\s*(get|set|remove)Storage(Sync)?\b/)
    expect(source).not.toContain('@vant/weapp')
  })

  it('⚠️ 取件层零支付端点引用 —— 支付是服务端兼容路径，页面不再调用', async () => {
    const source = sheetSource()
    expect(source).not.toContain('payOrder')
    expect(source).not.toMatch(/['"`/]pay['"`]/)
  })

  it('⚠️ wxml 没有中文文案 —— 每一个字都来自 copy.ts', () => {
    expect(sheetWxml()).not.toMatch(/[\u4e00-\u9fa5]/)
  })

  it('⚠️ 弹层是 Vant 的底部 popup：round + 阴影 custom-class', async () => {
    const wxml = sheetWxml()
    expect(wxml).toContain('position="bottom"')
    expect(wxml).toContain('round="{{ true }}"')
    expect(wxml).toContain('custom-class="app-popup-shadow pickup-sheet"')
    expect(wxml).toContain('close-on-click-overlay="{{ overlayClosable }}"')
  })

  it('⚠️ 样式只走 token：零裸 hex、无 transition / animation、根节点显式主文字色', async () => {
    const scss = sheetScss()
    expect(scss.match(/#[0-9a-f]{3,8}\b/gi) ?? []).toEqual([])
    expect(scss).not.toMatch(/\btransition(?:-[\w-]+)?\s*:/)
    expect(scss).not.toMatch(/\banimation(?:-[\w-]+)?\s*:/)
    expect(scss).not.toContain(':active')
    const rootBlock = /\.pickup-sheet\s*\{([^}]*)\}/s.exec(scss)?.[1] ?? ''
    expect(rootBlock).toMatch(/color:\s*v\.\$color-text-main/)
  })

  it('⚠️ 非取件条件（待存入 / 历史单）即使被误传也不渲染', async () => {
    const waiting = await openSheet(pickupOrder({ startAt: null }))
    expect(view(waiting).visible).toBe(false)
    expect(view(waiting).phase).toBe('idle')
  })
})
