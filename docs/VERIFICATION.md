# 1.3.0 更新验收记录

验证日期：2026-12-10 至 2026-12-11（Asia/Shanghai）。

## 产物与源码检查

- 前端：351 项测试通过，TypeScript 与生产构建通过。
- Android：真实 release Gradle 构建通过，包含 ASM 兼容处理、签名验证与 lintVital。
- 正式包：`link.openorigin.app`，版本 `1.3.0` / versionCode `5`，minSdk 26、targetSdk 35，关闭调试。
- APK 签名验证通过；嵌入的 5 个前端及兼容资源与构建输入逐字节一致。
- 实际 DEX 已核对 apksig 的 Android API 26 兼容处理。更新文件 Provider 不对外导出。
- 公开文件检查未发现真实凭据、Cookie、私钥或参考 APK / DEX。签名资料独立保存在发布机器，未提交到仓库。
- GitHub Source checks 自动检查通过。

正式 APK：`openorigin-1.3.0-release.apk`，480069 字节。

```text
SHA-256 bbfec622a59dd847cd5e12ce75796bbdf0b0c1c144b7ae61f5762111f3a53c63
```

## Android 上的真实在线更新

环境：本机 Android 9 / API 28 模拟器，Android System WebView 138。旧版基线为仅在本机使用的 `1.2.9` / code4，含本次更新界面，与正式包同签名；该基线未公开发布。

候选验收先使用公开预发布 APK 验证下载和系统安装。候选阶段只对一次 latest 元数据响应做了测试替换，实际 APK URL、大小、摘要和原生校验均保持真实。此测试对象随进程退出消失，未进入正式包。

转为正式 Release 后，重新安装本机旧版基线，再通过手机界面从头实测了一遍，整个流程未替换任何网络响应：

1. “设置 → 关于 App → 检查更新”直接读取 GitHub 正式 `/releases/latest`，显示“发现新版本 1.3.0”。
2. 手动点击“下载更新”，从本仓库真实 GitHub Release URL 下载 480069 字节的 APK。
3. 原生下载器核对完整性、包名、递增版本和安装签名，界面显示“安装包已准备好”。
4. 手动点击“安装更新”，进入 Android 系统安装器；安装来源显示 openorigin。
5. 系统确认安装后，包管理器报告 `1.3.0` / code5，正式包调试标志关闭。测试没有卸载 App 或清除应用数据。

正式 Release 的 APK 摘要与本机产物一致。仓库地址复制与 Android 系统分享入口也已检查，分享测试仅打开系统面板，未发送到其他应用。

## 适用边界

本记录证明上述模拟器环境中的完整更新流程，尚未覆盖所有品牌真机、网络线路及 Android 版本。账号登录、真实发帖、私信、上传和积分操作不是本轮更新验收范围。

1.2.1 及更早版本不包含本次更新入口，需要先手动安装 1.3.0。后续发布必须继续使用同一签名证书，并递增 versionCode；发布步骤见 [RELEASING.md](RELEASING.md)。
