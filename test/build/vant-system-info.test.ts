// **@vant/weapp 系统信息读取**的守卫。
//
// @vant/weapp 1.11.7 的 `common/version.js` 直接调用 `wx.getSystemInfoSync()`。
// 该 API 自基础库 2.20.1 起已废弃，开发者工具每次启动都会打印：
//
//   wx.getSystemInfoSync is deprecated. Please use wx.getSystemSetting /
//   wx.getAppAuthorizeSetting / wx.getDeviceInfo / wx.getWindowInfo /
//   wx.getAppBaseInfo instead.
//
// 当前锁定的 1.11.7 仍直接调用它，所以仓库用 pnpm patch 把这一处改成
// 用 `getWindowInfo` / `getDeviceInfo` / `getAppBaseInfo` 合成
// （`patches/@vant__weapp@1.11.7.patch`，配置在 `pnpm-workspace.yaml`）。
// Vant 实际只读 `platform` / `SDKVersion` 与窗口几何；旧 `SystemInfo.environment`
// 新接口不再提供（只有本仓库未使用的 uploader 会读 `isWxWork`）。
//
// ⚠️ 这里测的是**安装后的依赖**，不是 `miniprogram_npm/`：后者是 gitignore 的构建产物，
// CI 没有它；而 patch 必须先作用于 `node_modules`，才会被「构建 npm」带进产物。

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { installWxStub } from '../helpers/wx'

interface VantVersionModule {
  getSystemInfoSync: () => {
    windowWidth?: number
    platform?: string
    SDKVersion?: string
  }
}

const requireFromTest = createRequire(import.meta.url)
const vantVersionPath = requireFromTest.resolve('@vant/weapp/lib/common/version')

describe('@vant/weapp 的系统信息读取', () => {
  it('⚠️ 用 getWindowInfo / getDeviceInfo / getAppBaseInfo 合成，不再走废弃 API', () => {
    const wxStub = installWxStub()
    wxStub.getWindowInfo.mockReturnValue({ windowWidth: 375 })
    wxStub.getDeviceInfo.mockReturnValue({ platform: 'ios' })
    wxStub.getAppBaseInfo.mockReturnValue({ SDKVersion: '3.17.6' })

    // version.js 在模块作用域缓存 systemInfo —— 清掉 Node 的 require 缓存，
    // 让本次编排真正决定第一次读取的结果（vi.resetModules 管不到 createRequire）。
    delete requireFromTest.cache[vantVersionPath]
    const vantVersionModule = requireFromTest(vantVersionPath) as VantVersionModule

    // 旧 API 不在桩里：若实现仍调用它，这里会直接抛错而不是静默通过。
    expect(vantVersionModule.getSystemInfoSync()).toEqual({
      windowWidth: 375,
      platform: 'ios',
      SDKVersion: '3.17.6',
    })
    expect(wxStub.getWindowInfo).toHaveBeenCalledOnce()
    expect(wxStub.getDeviceInfo).toHaveBeenCalledOnce()
    expect(wxStub.getAppBaseInfo).toHaveBeenCalledOnce()
  })
})
