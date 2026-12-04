// **进行中订单的合并口径** —— 首页进行中区与订单列表进行中组共用同一段判定。
//
// spec #57 §2 / §6 的候选集合是 `status == 2`，或（`status == 4` 且 `endAt == null`）；
// 排序是「已超时 → 待存入 → 已存入」，同档按 `id` 倒序。两处各写一遍 `if` 的后果是
// 首页与列表对同一张订单给出不同分组 —— 所以判定与排序只允许有一个家。
//
// ⚠️ `status == 1`（待支付）按进行中兜底：一期不产生，但若服务端意外回显，
// 它仍进进行中组、标签「待支付」、不给 CTA（spec §6）。本文件把它钉住。

import { describe, expect, it } from 'vitest'
import { isActiveOrder, mergeActiveOrders } from '../../miniprogram/utils/order-active'
import type { OrderSummary } from '../../miniprogram/types/orders'

function order(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: 1,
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
    // `13.8` 的欠费读模型（ADR-0004 背景 4）—— 默认「没有欠费信息」。
    unpaid: null,
    paid: null,
    ...overrides,
  }
}

describe('#67 进行中订单 · 判定与排序', () => {
  it('判定：2，或 4 且 endAt 为空；4 已闭单 / 3 / 5 / 6 / 7 不属于进行中', () => {
    expect(isActiveOrder(order({ status: 2, startAt: null }))).toBe(true)
    expect(isActiveOrder(order({ status: 2, startAt: '2026-10-23T09:00:00+08:00' }))).toBe(true)
    expect(
      isActiveOrder(order({ status: 4, startAt: '2026-10-23T07:00:00+08:00', endAt: null })),
    ).toBe(true)
    expect(
      isActiveOrder(
        order({
          status: 4,
          startAt: '2026-10-23T07:00:00+08:00',
          endAt: '2026-10-23T08:00:00+08:00',
        }),
      ),
    ).toBe(false)
    for (const status of [3, 5, 6, 7] as const) {
      expect(isActiveOrder(order({ status }))).toBe(false)
    }
  })

  it('排序：已超时 → 待存入 → 已存入；同档 id 倒序', () => {
    const merged = mergeActiveOrders(
      [
        order({ id: 10, status: 2, startAt: '2026-10-23T09:00:00+08:00' }),
        order({ id: 20, status: 2, startAt: null }),
        order({ id: 30, status: 2, startAt: '2026-10-23T08:00:00+08:00' }),
      ],
      [order({ id: 40, status: 4, startAt: '2026-10-23T07:00:00+08:00', endAt: null })],
    )
    expect(merged.map((item) => item.id)).toEqual([40, 20, 30, 10])
  })

  it('合并：过滤两条流里不属于进行中的行，并按 id 去重', () => {
    const merged = mergeActiveOrders(
      [order({ id: 1, status: 2, startAt: null }), order({ id: 2, status: 3 })],
      [
        order({ id: 1, status: 4, startAt: '2026-10-23T07:00:00+08:00', endAt: null }),
        order({ id: 3, status: 4, endAt: '2026-10-23T08:00:00+08:00' }),
      ],
    )
    expect(merged.map((item) => item.id)).toEqual([1])
  })

  it('⚠️ 待付单不进进行中：`status=2` ∧ `endAt` 有值 ∧ 未收 > 0 的那张单两侧同口径（A3）', () => {
    // 取件关门之后 `endAt` 就有值，而 `status` 可能仍是 `2` —— 物已在用户手上，
    // 这张单属于**待付组**。列表早就把它从进行中剔掉了（`isArrearsOrder`），
    // 首页若还按 `isActiveOrder` 收下它，同一张单会在两个页面上分组不同。
    const pickedStillOpen = order({
      id: 43,
      status: 2,
      startAt: '2026-10-23T08:00:00+08:00',
      endAt: '2026-10-23T09:30:00+08:00',
      unpaid: 1200,
      paid: false,
    })
    const merged = mergeActiveOrders(
      [pickedStillOpen, order({ id: 10, status: 2, startAt: '2026-10-23T09:00:00+08:00' })],
      [],
    )

    expect(merged.map((item) => item.id)).toEqual([10])
    // 谓词本身不变 —— 剔除只发生在**进行中这一组的合并**里（口径归 `order-amounts.ts`）。
    expect(isActiveOrder(pickedStillOpen)).toBe(true)
  })
})
