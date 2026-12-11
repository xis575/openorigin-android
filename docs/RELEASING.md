# 发布与应用内更新

应用从 `release.config.json` 指定仓库的最新正式 GitHub Release 检查更新。仓库源码更新不会直接触发客户端下载；需要发布带 APK 的正式 Release。

## 1.4.1 维护修复发布说明

本轮发布目标为 `1.4.1` / versionCode `8`，tag 为 `v1.4.1`，APK 资产名为 `openorigin-1.4.1-release.apk`。修复评论后续页省略主楼时无法加载、跨页引用回复绕路、高级搜索条件与返回状态、账号草稿隔离和重复提交/迟到响应，并精简消息页重复刷新入口。

维护源码已通过 34 个文件、518 项测试，TypeScript 与生产构建、资源同步通过；Android 9 / API28、WebView138 的维护候选已完成保留数据覆盖安装和核心流程烟测。该候选仍使用 `1.4.0 / code7`，正式版本号的签名包、GitHub 资产摘要及 1.4.0 → 1.4.1 在线升级需单独记录，不能沿用候选包的大小或摘要。当前状态见 [更新验收记录](VERIFICATION.md)。

正式发布时使用既有发布证书，核对 `versionCode` 递增、通用 APK 大小及 SHA-256、Release 非草稿且非预发布，以及 GitHub latest 返回本版。随后从旧正式 App 完整实测检查更新、下载校验及 Android 系统覆盖安装，更新验收记录后再同步论坛说明。

发布说明保留适用边界：消息没有后台推送，较新 Android 系统和真实账号写入操作未在本轮实测。现有钱包、投币、附件解锁、主题和应用内更新能力继续保留。

## 1.3.1 返回修复发布说明（历史）

本修复版为 `1.3.1` / versionCode `6`。主要修复多数功能页面返回时需要重复操作、通知和私信不能恢复来源目录，以及取消登录和消息类型的返回状态问题；保留现有页面过渡动画。Android API 33+ 增加 `OnBackInvokedCallback`，传统返回键与新回调共用同一处理入口。

源码全量 366 项测试及前端生产构建、资源同步已通过。发布前还应完成本轮签名 APK 的安装、逐级返回和覆盖升级验收，记录大小及 SHA-256 后上传。Android 9 模拟器能够覆盖传统返回入口；Android 17 真机尚未验证，发布说明应保留这一区别。详细执行状态见 [更新验收记录](VERIFICATION.md)。

## 版本与签名

- 同时更新 `package.json`、`package-lock.json` 和 Android `versionName`，并递增 `android/app/build.gradle` 中的 `versionCode`。
- GitHub tag 使用 `v主版本.次版本.修订号`，例如 `v1.4.1`。
- 后续 APK 必须与已安装版本采用相同签名。使用固定的发布密钥，并独立备份；不要把密钥、密码或本机调试签名提交到仓库。
- `release.config.json` 中的 `repository` 必须是实际发布 APK 的 `owner/repo`。

## 构建

使用 Node.js 22.12+、JDK 17、Android SDK 35 和 build-tools 35.0.0。先在仓库之外保存自己的签名文件及 `release-signing.properties`：

```properties
storeFile=/absolute/path/to/private-release-key.p12
storePassword=YOUR_PRIVATE_STORE_PASSWORD
keyAlias=YOUR_KEY_ALIAS
keyPassword=YOUR_PRIVATE_KEY_PASSWORD
```

这些是需要自行替换的配置占位符。保持文件仅供本机使用；仓库不包含维护者的私钥或密码。已有安装的升级包必须继续使用原证书，否则 Android 会拒绝覆盖。

Linux / macOS 设置配置文件的绝对路径后构建：

```sh
npm ci
npm test
npm run build
npm run sync:android
cd android
export OPENORIGIN_SIGNING_PROPERTIES=/absolute/path/to/release-signing.properties
./gradlew assembleRelease
```

PowerShell 使用 `$env:OPENORIGIN_SIGNING_PROPERTIES = 'C:/absolute/path/to/release-signing.properties'`，再执行 `./gradlew.bat assembleRelease`。

Gradle 直接生成已签名且关闭调试的 `android/app/build/outputs/apk/release/app-release.apk`。未配置发布签名时，release 打包会明确失败；`assembleDebug` 仍可用于本地开发。发布前使用 Android build-tools 核对签名：

```sh
apksigner verify --verbose --print-certs app/build/outputs/apk/release/app-release.apk
```

上述校验命令在 `android` 目录执行；`apksigner` 来自 SDK 的 `build-tools/35.0.0`，可添加到 `PATH` 或使用其完整路径。Linux / macOS 如无 Wrapper 执行权限，用 `sh gradlew assembleRelease`。

不要把密码写入命令、源码或日志。自行构建的调试包通常与维护者的发布包签名不同，不能互相覆盖；是否可升级以实际证书为准。

## GitHub Release

1. 确认测试、安装和升级检查通过。
2. 创建对应版本 tag 的正式 Release，写明新增功能、修复和已知问题。
3. 上传一个通用 APK，推荐名为 `openorigin-版本号-release.apk`；可同时提供 SHA-256 校验文件。客户端读取 GitHub 资产元数据中的 `digest` 字段进行摘要校验；独立校验文件供维护者和用户手动核对，不会被客户端自动读取。
4. 不要将测试版本设置为最新正式 Release；草稿和预发布版本不会进入稳定更新通道。
5. 在旧版 App 的“设置 → 关于 App → 检查更新”核对版本、更新记录、下载与系统安装流程。

## 更新行为

客户端只接受配置仓库的 GitHub Release APK。下载时不携带论坛 Cookie；完成后核对摘要（Release 提供时）、包名、递增的 Android 版本号与当前安装签名。验证失败不会交给安装器。

安装需要用户点击，并由 Android 系统确认。Android 8.0+ 首次安装时，系统可能要求为本 App 开启“允许安装未知应用”；返回后可继续安装。应用不会静默安装。

尚无正式 Release 时显示“暂无已发布版本”。网络失败、GitHub 请求限额和缺少通用 APK 会分别提示，不会误报为已是最新版。
