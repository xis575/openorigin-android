# 发布与应用内更新

应用从 `release.config.json` 指定仓库的最新正式 GitHub Release 检查更新。仓库源码更新不会直接触发客户端下载；需要发布带 APK 的正式 Release。

## 1.5.17 / 35 已正式发布 · 2026-12-15

[正式版](https://github.com/xis575/openorigin-android/releases/tag/v1.5.17)基于 4ac095a。[源码检查](https://github.com/xis575/openorigin-android/actions/runs/49531450621)和[发布工作流](https://github.com/xis575/openorigin-android/actions/runs/49531985982)均通过。最新正式版指向 v1.5.17，公开 APK 与签名包一致。

## 1.5.16 / 34 已正式发布

[正式版](https://github.com/xis575/openorigin-android/releases/tag/v1.5.16)基于 `c8af4c7`；[源码检查](https://github.com/xis575/openorigin-android/actions/runs/49525264051) 与[发布任务](https://github.com/xis575/openorigin-android/actions/runs/49525864760)均通过。应用内检查使用同一份 GitHub 最新正式版信息。1.5.15 仅为本地候选。

## 1.5.14 / 32 已正式发布

[正式版](https://github.com/xis575/openorigin-android/releases/tag/v1.5.14)基于 `069a096`，通过[源码检查](https://github.com/xis575/openorigin-android/actions/runs/49519896182)和[发布校验](https://github.com/xis575/openorigin-android/actions/runs/49520499694)。正式渠道提供同一通用 APK 和校验文件。应用内检查使用公开 GitHub Releases 最新正式版。

## 1.5.13 / 31 更新提醒验收（未发布）

在下方本地候选检查之外，运行独立 Java 规则测试。签名包和构建配置都应使用正式的应用 ID；调试与预览渠道不投递正式更新提醒。

```sh
javac -encoding UTF-8 -d build/alerts android/app/src/main/java/link/openorigin/app/UpdateAlertPolicy.java scripts/UpdateAlertPolicyCheck.java
java -cp build/alerts link.openorigin.app.UpdateAlertPolicyCheck
```

- 在「我的 → 版本与更新」开启「新版本通知」；确认 Android 13+ 权限允许、拒绝与从系统设置返回的状态。开关默认关闭，独立于前台自动检查。
- 通知采用本机定期检查，Android 可能因联网和省电调度延迟，并非服务器即时推送。服务从配置的 GitHub 仓库读取正式版信息；不会在后台下载或安装 APK。
- 核对同一版本不重复提示、点击进入更新页、编辑器不丢草稿、关闭后取消通知及任务。尚未装入该功能的旧版只能靠既有前台更新渠道升级，不会追溯收到该通知。

## 1.5.12 / 30 本地候选检查

正式打包和签名前的本地检查使用 JDK 17、SDK 35 与 Build Tools 35.0.0。CI 用独立目录安装 Playwright 和 Chromium，运行移动布局回归及无发布密钥的 Lint、Debug 编译。CI 不代替本机签名验包或真机验收。

在仓库根目录运行，`--previous` 指向上一个已发布 APK（不是中间的本地候选）。验包使用 Python 3、环境变量 ANDROID_HOME 和 JAVA_HOME。

```sh
npm test
npm run build
npm run test:mobile
npm run sync:android
sh android/gradlew -p android :app:assembleRelease
npm run verify:release -- --previous /path/to/openorigin-1.5.10-release.apk
```

移动检查需要安装 Playwright 和 Chromium，或设置 OPENORIGIN_PLAYWRIGHT 和 OPENORIGIN_CHROMIUM。Windows 下将 Gradle 一行替换为 `android\gradlew.bat -p android :app:assembleRelease`。发布证书仅固定公开 SHA-256 指纹，私钥不进仓库。验包同时检查版本名和版本码递增、生产包名、非调试、APK 完整性和资源逐字节一致。

候选验包通过后仍须在 WebView 111+ 的设备确认正式包界面与登录态更新路径。不要把 .preview 的游客测试算成应用内更新：该包名下自动检查默认不可用。

## 1.5.10 / 28 已正式发布

[正式版](https://github.com/xis575/openorigin-android/releases/tag/v1.5.10)对应源码 `6ff528c`。源码检查通过后，由 `publish/v1.5.10` 发布通用签名 APK 及校验文件，应用内更新沿用 GitHub 最新正式版通道。详见[验收记录](VERIFICATION.md)。

## 1.5.9 / 27 已正式发布

[正式版](https://github.com/xis575/openorigin-android/releases/tag/v1.5.9)对应源码 `fb4ce39`。签名包 `openorigin-1.5.9-release.apk` 和同名 `.sha256` 已通过 `publish/v1.5.9` 发布流程核对。客户端沿用 GitHub 最新正式版通道，无需另发清单。检查结果见[验收记录](VERIFICATION.md)。

## 1.5.1 / 19 已正式发布 · 自动检查更新

使用正式应用 ID `link.openorigin.app` 和既有签名。独立预览工程不属于正式通道。通过源码 CI 后，用单独的 `publish/v1.5.1` 分支核对签名包摘要并创建正式 Release，标签指向源码提交，而非发布辅助分支。

1.5.0 仍需手动检查一次。从 1.5.1 起，正式包默认在启动和回到前台等时机联网检查。成功后间隔 12 小时，失败至少等待 30 分钟；开关在「设置 → 关于 App」。下载和安装始终需要用户操作。验证记录见 [VERIFICATION.md](VERIFICATION.md)。

## 1.5.0 / 18 已正式发布（历史）

正式签名使用本地私有配置，包名 link.openorigin.app。发布 tag v1.5.0 指向通过 Source checks 的源码提交；隔离分支 publish/v1.5.0 只用于上传已签名文件，不合并回 main。正式 Release 提供一个通用 APK 和对应 SHA-256 校验文件。

已核对 latest 的标签、非草稿/非预发布状态、文件名、摘要及下载内容。用实际响应回放 1.4.1–1.4.3 均可发现更新，1.5.0 显示已是最新，详见[验收记录](VERIFICATION.md)。原生安装需单独验收。

## 1.4.3 已正式发布（历史）

[v1.4.3](https://github.com/xis575/openorigin-android/releases/tag/v1.4.3)为当时的稳定正式版，`versionCode=10`。正式资产`openorigin-1.4.3-release.apk`与已验证本地候选完全相同：520773字节，SHA-256 `8820a25ec6a59adeb450ec93a08863a5936e1ddcf5b263d4ecc97c11f03b4af4`。GitHub latest和实际下载摘要已核对，App原有“设置 → 关于App → 检查更新”可获取本版。

源码CI和发布工作流成功；实际latest元数据回放检查器确认1.4.1/1.4.2发现更新，1.4.3为current。论坛原帖已补本次说明和4张GitHub原图，6张旧图保留。设备覆盖安装未在本轮实测，详见[验收记录](VERIFICATION.md)。下方发布准备与暂停记录均为历史过程。

## 1.4.3 正式发布准备

当前发布目标为1.4.3/code10：正式资产`openorigin-1.4.3-release.apk`与本地候选完全相同，520773字节，SHA-256 `8820a25ec6a59adeb450ec93a08863a5936e1ddcf5b263d4ecc97c11f03b4af4`。本轮已获得公开GitHub、应用内更新及论坛原帖更新指令；下方暂停记录为历史阶段。

先公开本轮源码并核对Source checks，再沿用独立publish分支的既有方式发布已签名APK；工作流以源码提交作为tag目标，正式Release只提供一个通用APK及校验文件。核对latest及线上下载摘要后再同步原帖。最终设备安装未实测，发布说明保留这一边界。

## 1.4.3 当前本地候选：数字说明与App交互，暂停发布

唯一新候选为 `openorigin-1.4.3-local.apk`（`1.4.3/code10`），520773字节，SHA-256 `8820a25ec6a59adeb450ec93a08863a5936e1ddcf5b263d4ecc97c11f03b4af4`。既有1.4.2候选全部保留；同版本/同code的多包交付存在歧义，后续每次交付均递增code。关于页可直接核对构建号与界面版本。

包含此前未发布的状态栏/账号/资料卡优化、本轮统计标签兼容回退及关注摘要、明确分页与更多菜单、AI新闻完整公开阅读流程、SSR秘籍排行与筛选、12种固定界面语言。43文件619项测试、资料112/新闻108/控件100项本地界面检查、TypeScript/生产构建、资源同步和同证书非调试包静态验证通过。

最终未安装，ADB无设备、模拟器保持停机。真实私有页面、账号写入、现代Android/品牌真机与完整语言服务仍待验收，详见[更新验收记录](VERIFICATION.md)。代码与APK均留在本地；不推送、不创建Release、不更新在线通道，也不编辑论坛，等待用户设备验证及新的明确发布指令。

## 1.4.2 前轮本地候选：个人中心与资料页优化（历史）

本轮继续不推送、不创建 Release、不修改论坛。`1.4.2/code9` 的最新本地包是 `openorigin-1.4.2-profile-polish.apk`；前轮 `local-candidate` 保留，不使用其旧摘要代表新包。

包含状态栏/账号修复，以及个人中心清晰分区、文字入口、长昵称处理、个人主页帖子/回复卡片、有名统计、分页状态和重复入口合并。550 项完整回归、64 项最终离线界面/交互检查、TypeScript/生产构建与资源同步通过。

最新包 503201 字节，SHA-256 `7e9c095998e8e7a33c60c618b27b45c72e400872ec6324621d7ab023fa92082e`；同正式证书、非调试、5 资源匹配。设备安装验证受阻：ADB 未发现设备，模拟器已停机；未恢复模拟器或启动主 App。真实私有资料、在线跨页和现代系统/品牌真机仍待验收，详见 [更新验收记录](VERIFICATION.md)。当前候选不进入公开更新通道，公开发布等待用户新的明确指令。

## 1.4.1 维护修复正式发布（历史）

`1.4.1` / versionCode `8` 已发布为 [v1.4.1](https://github.com/xis575/openorigin-android/releases/tag/v1.4.1)，APK 为 `openorigin-1.4.1-release.apk`。本版修复评论后续页省略主楼时无法加载、跨页引用回复绕路、高级搜索条件与返回状态、账号草稿隔离和重复提交/迟到响应，并精简消息页重复刷新入口。

34 个文件、518 项测试及源码检查通过；正式包与既有发布证书相同，GitHub 发布工作流成功，资产摘要匹配。正式 1.4.0 已实际发现并下载 1.4.1，下载校验通过；系统日志、后续包管理器及已安装 APK 摘要确认覆盖安装结果。系统安装器确认页未逐屏观察，相关限制和完整证据见 [更新验收记录](VERIFICATION.md)。论坛原帖已同步说明并保留 6 张图片。

消息仍无后台推送；较新 Android 系统和 App 内真实账号写入操作不属于本版实测范围。钱包、投币、附件解锁、主题和应用内更新能力保留。

## 1.3.1 返回修复发布说明（历史）

本修复版为 `1.3.1` / versionCode `6`。主要修复多数功能页面返回时需要重复操作、通知和私信不能恢复来源目录，以及取消登录和消息类型的返回状态问题；保留现有页面过渡动画。Android API 33+ 增加 `OnBackInvokedCallback`，传统返回键与新回调共用同一处理入口。

源码全量 366 项测试及前端生产构建、资源同步已通过。发布前还应完成本轮签名 APK 的安装、逐级返回和覆盖升级验收，记录大小及 SHA-256 后上传。Android 9 模拟器能够覆盖传统返回入口；Android 17 真机尚未验证，发布说明应保留这一区别。详细执行状态见 [更新验收记录](VERIFICATION.md)。

## 版本与签名

- 同时更新 `package.json`、`package-lock.json` 和 Android `versionName`，并递增 `android/app/build.gradle` 中的 `versionCode`。
- GitHub tag 使用 `v主版本.次版本.修订号`，例如 `v1.4.2`。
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
