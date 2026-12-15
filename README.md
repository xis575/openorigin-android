# openorigin Android

openorigin 社区的 Android 客户端。使用 Konsta UI Material、React 和 Android 容器，在应用内阅读、搜索与参与讨论。

[![Android](https://img.shields.io/badge/Android-8.0%2B-005DD1)](https://github.com/xis575/openorigin-android)
[![License](https://img.shields.io/badge/License-MIT-2A67B5)](LICENSE)
[![Source checks](https://github.com/xis575/openorigin-android/actions/workflows/check.yml/badge.svg)](https://github.com/xis575/openorigin-android/actions/workflows/check.yml)

[下载与版本记录](https://github.com/xis575/openorigin-android/releases) · [报告问题](https://github.com/xis575/openorigin-android/issues) · [论坛](https://openorigin.link/)

**最新正式版 1.5.17 · 构建 35 · 2026-12-15**　[下载 Android APK](https://github.com/xis575/openorigin-android/releases/download/v1.5.17/openorigin-1.5.17-release.apk) · [更新说明与校验文件](https://github.com/xis575/openorigin-android/releases/tag/v1.5.17) · [论坛原帖](https://openorigin.link/msg?id=1067)

已安装正式版可直接覆盖安装。进入「我的 → 设置 → 关于 App → 检查更新」可立即检查，无需逐版安装。开启自动检查后，应用启动或回到前台时会定期检查新版本。

## 功能

- **社区浏览**：自动读取论坛全部板块（当前 13 个），展示介绍、帖子数与最近更新时间；最新、回复、24 小时新帖、24 小时热门、累计热度和精选排序。
- **搜索与阅读**：关键词、作者、板块、等级、附件与评论范围筛选；帖子正文、图片、附件、评论和引用回复。
- **社区互动**：点赞、收藏、评分，活动、排行、意见箱、签到成长及服务端当前开放的表单操作。
- **O币钱包**：应用内查看可用余额、累计获得与消耗、创作分成、收支明细和获取规则；帖子投币支持数量确认，ZIP 附件显示费用后确认解锁，重复下载免费。
- **前台活跃**：按论坛规则同步实际在线与正文阅读进度；离开前台或授权页覆盖时暂停，收益以服务器结算为准，O币与成长经验分别展示。
- **编辑器**：Markdown 工具、服务器预览、手动保存草稿、图片与文本附件、大附件分片上传、取消及同文件重试。
- **账号与消息**：应用内账号登录、GitHub 授权、注册与申请状态查询、通知和私信；操作按论坛权限开放。
- **外观**：浅色、深色与跟随系统；日间主色 `#005DD1`，夜间主色 `#2A67B5`，自绘个人中心和导航图标。
- **关于 App**：当前版本、开源许可与 GitHub 仓库；检查正式 Release，下载后由安卓系统确认安装。

论坛功能使用 App 界面承接。系统文件选择、分享和 APK 安装使用 Android 自带界面；帖子中的站外引用提供复制链接操作。

## 1.5.17 · 界面、弹层与转场优化

- 首页、板块、搜索和消息列表采用更紧凑的布局。个人中心常用入口集中，页面操作优先显示对应功能。
- 修复底层保存按钮盖住菜单的问题，打开菜单时背景不可交互。个人设置可直接定位资料与账号安全。
- 底栏、二级页面和底部面板分别处理动效，支持下拉关闭、短拖回弹和减少动画。可从 1.5.16 直接覆盖升级。[验收记录](docs/VERIFICATION.md)

## 1.5.16 · 私信自动已读与草稿保护

- 打开私信优先定位第一条未读。正在阅读的来信自动同步已读，发送不等待已读回执。删除重复的手动已读和“其他可用操作”入口。网络恢复后不会自动代发消息。
- 个人案件提醒没有专属链接时仅展开原提醒，不再跳转站务公告。指定的站务详情需核对编号，避免误读无关内容。
- 支持草稿的新帖可以保存后再离开。回复时返回先收起编辑区，继续编辑恢复引用和光标。高级搜索支持单独清空关键词或作者。
- 可从 1.5.14 正式版或 1.5.15 测试包直接覆盖升级。[验收记录](docs/VERIFICATION.md)

## 1.5.14 · 站务提醒、版本通知与移动端体验

- 「我的 → 版本与更新」可单独开启新版本通知，默认关闭。开启后系统约每 12 小时联网检查，可能延迟；同一正式版不重复通知，下载安装需要本人确认。
- 消息首页和分类列表可直达站务详情。仅附处置列表的提醒曾提供站务通知入口，已于 1.5.16 移除该错误跳转。
- 补充本机已读记录管理、页面异常恢复，改进小屏筛选与回复、个人中心和发帖编辑体验。[验收记录](docs/VERIFICATION.md)

## 1.5.10 · 回复时自动隐藏底部互动栏

- 点「说说你的看法」或回复某一楼时，底部整排互动入口都会隐藏，为输入和发表留出空间。收起编辑区或发表成功后，底栏恢复。
- 写到一半收起，可点「继续编辑」恢复草稿。只收起键盘或取消引用时，底栏保持隐藏。
- 1.5.9 可直接升级到 1.5.10。[查看本版验收记录](docs/VERIFICATION.md)。

## 1.5.9 · 楼中楼、毛玻璃导航与消息分类

- 同一楼的回复先展示两条，点「查看全部」原地展开。点引用直达对应回复，可切换「只看楼主」，分享和举报都在对应楼层。
- 首页、板块、个人中心和多处工具栏采用毛玻璃背景。切换页面、收起回复或打开筛选有过渡动画，支持减少动态效果、减少透明度和增强对比度。
- 消息分类滚动时固定在顶部。已读判断扣除被顶栏、分类栏和底部导航挡住的部分。
- 1.5.6 可直接升级到 1.5.9。[查看本版验收记录](docs/VERIFICATION.md)。

## 1.5.6 · 图片和全屏视频独立缩放

- 双指张开不再放大整个页面。浏览帖子、回复评论或编辑内容时，单指滑动和下拉刷新照常使用。
- 点开正文或评论里的图片后可双指放大至 4 倍，拖动查看细节。切换图片自动还原，关闭预览回到原来的阅读位置。
- 全屏视频可单独放大、拖动和还原。头像裁剪只调整选中的头像。
- 1.5.5 是内部验证版，正式版 1.5.4 可以直接升到 1.5.6。详见[验收记录](docs/VERIFICATION.md)。

## 1.5.4 · 手机端旧帖编辑与附件上传

- 带图帖子现在可以直接改文字，不用重新上传原图。修改说明放在保存按钮上方，移除已发布的附件需再次确认。
- 新附件上传后自动插入一次，不覆盖所选文字。修复上传成功却提示失败、调整图片对齐时误改其他引用、列表显示附件标记的问题。
- 发生版本冲突时，先读取服务器最新内容，再选择「恢复我的输入」，核对后保存。详见[验证记录](docs/VERIFICATION.md)。

## 1.5.3 · 手机个人设置与逐条评论操作

- 个人设置：点头像选择图片，可拖动、双指缩放、旋转或重置。点「完成」只预览，点「上传头像」才提交。账号卡可以复制 UID、另存文本；昵称和简介显示字数与上限，邮箱、密码、GitHub 分开管理。
- 讨论：点评论下方的「举报」只针对该条留言，提交前可核对作者、楼层和正文摘要。编辑、删除或置顶等操作按实际权限从该条评论进入。「更多帖子操作」不再列出全页评论的表单。
- 自动续页只合并引用目标，不再因新页面分配不同的图片草稿编号而弹出警告。通知偏好改为开关，更新板块公告、版主入口与空状态页面。详见[验证记录](docs/VERIFICATION.md)。

## 1.5.2 · 修复通知反复显示未读

消息中心与分类页不再把“帖子已打开”当作“通知已读”。喜欢、收到 O 币、讨论被回复、关注作者发帖等提醒在可见或点开时按各自的通知编号向论坛同步。收到确认后去掉未读标记，失败保留未读并可重试。私信不随通知列表一并清空。详见[验证记录](docs/VERIFICATION.md)。

## 1.5.1 · 已读标记、连续讨论和自动检查更新

**1.5.1 / versionCode 19** · [下载通用 APK](https://github.com/xis575/openorigin-android/releases/download/v1.5.1/openorigin-1.5.1-release.apk) · [发布说明](https://github.com/xis575/openorigin-android/releases/tag/v1.5.1) · [论坛原帖](https://openorigin.link/msg?id=1067)

- 成功打开正文后立即标记已读，按账号或访客分别保留最近 600 篇。讨论和消息接近底部时自动续页；停在普通帖子列表顶部或讨论末尾时，前台定时检查新内容。
- 增加长文目录、折叠、图片缩放、楼层分享与只看楼主。优化首页、活动、风云榜、反馈、衣橱、成员列表、足迹、AI 新闻和编辑器交互。
- 1.5.0 等旧正式版可从「我的 → 设置 → 关于 App → 检查更新」升级。**从 1.5.1 起**，正式包启动或回前台时默认定期检查正式发布，发现新版在首页提示，可在关于页关闭。只自动检查，不自动下载或静默安装。
- 预览版为独立应用，不能直接切换到正式通道。公开页面与登录后页面的验证边界见[预览核对表](docs/UI_AUDIT_19.md)。

## 1.5.0 · 从连续刷帖到个人设置（历史）

**1.5.0 / versionCode 18**，使用与 1.4.3 相同的正式签名。[下载通用 APK](https://github.com/xis575/openorigin-android/releases/download/v1.5.0/openorigin-1.5.0-release.apk) · [更新说明](https://github.com/xis575/openorigin-android/releases/tag/v1.5.0)

- 首页、板块、搜索结果接近底部时自动续页。刷新保留已有列表，读帖后返回原来的阅读位置，翻页失败可以就地重试。
- 消息中心改为通知、私信、站务分区和提醒卡片。分类切换不再逐个压入返回历史，修复多页刷新可能漏消息的问题。
- 发帖、搜索筛选、签到日历、成长记录和足迹使用可操作的选项和卡片；个人设置的返回、头像预览及 UID 复制改为应用内操作。
- 正式版可在「我的 → 设置 → 关于 App → 检查更新」获取安装包，由系统确认安装。预览包使用独立包名，不会自动转换成正式版。

<table><tr>
  <td align="center"><img src="docs/screenshots/v1.5.0/01-messages.png" width="210" alt="消息中心"><br>消息中心</td>
  <td align="center"><img src="docs/screenshots/v1.5.0/02-checkin.png" width="210" alt="签到日历"><br>签到日历</td>
  <td align="center"><img src="docs/screenshots/v1.5.0/03-editor.png" width="210" alt="发布选项"><br>发布选项</td>
  <td align="center"><img src="docs/screenshots/v1.5.0/04-settings.png" width="210" alt="个人设置"><br>个人设置</td>
</tr></table>

截图来自本版前端的离线浏览器验证，使用合成示例，并非真机实拍。覆盖范围与尚未实测的场景见[验收记录](docs/VERIFICATION.md)。

## 1.4.3 界面与功能更新（历史）

个人主页统计明确标注获投 O币、浏览、点赞、回复；阅读、标签、回复与分页提供清楚的控件。新增页面更多菜单、AI 新闻分类/搜索/分页/跳页/详情、秘籍热门附件排行与本地筛选、12 种固定界面语言。关于页显示安装构建号，便于核对版本。

本版为 **1.4.3 / versionCode 10**，同正式签名。619 项回归、320 项主要离线界面检查及签名包资源校验通过；最终设备安装、真实账号写入和现代 Android 真机尚未实测，完整边界见[验收记录](docs/VERIFICATION.md)。

<table><tr>
  <td align="center"><img src="docs/screenshots/v1.4.3/01-profile-labeled-statistics.png" width="210" alt="获投O币、浏览、点赞、回复均有名称"><br>有名统计卡</td>
  <td align="center"><img src="docs/screenshots/v1.4.3/02-profile-dark-buttons.png" width="210" alt="深色个人主页与明确入口"><br>深色个人主页</td>
  <td align="center"><img src="docs/screenshots/v1.4.3/03-ai-news-categories-search.png" width="210" alt="AI新闻分类与搜索"><br>AI 新闻</td>
  <td align="center"><img src="docs/screenshots/v1.4.3/04-ai-news-reader-dark.png" width="210" alt="新闻深色阅读与原文切换"><br>新闻阅读</td>
</tr></table>

以上为 1.4.3 界面预览，使用论坛公开内容快照在本地浏览器生成，并非手机实拍；内容与计数以论坛实时数据为准。

## 1.4.1 维护更新（历史）

本轮修复“更多讨论”加载、跨页引用回复、高级搜索条件及系统返回，并完善换账号后的草稿隔离、重复提交与迟到响应处理。消息页保留有效刷新入口，减少重复按钮。同账号临时重新登录仍保留未发表输入。

维护源码已通过 518 项回归及 Android 9 模拟器核心流程烟测；正式包和在线升级的实时验收状态见 [更新验收记录](docs/VERIFICATION.md)，维护过程见 [迭代记录](docs/ITERATION_LOG.md)。

## 界面预览

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/home.jpg" width="210" alt="首页与帖子列表"><br>首页</td>
    <td align="center"><img src="docs/screenshots/categories.jpg" width="210" alt="全部板块与快捷入口"><br>板块</td>
    <td align="center"><img src="docs/screenshots/profile.jpg" width="210" alt="个人中心与自绘图标"><br>个人中心</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/profile-dark.jpg" width="210" alt="夜间蓝色主题"><br>夜间模式</td>
    <td align="center"><img src="docs/screenshots/settings.jpg" width="210" alt="应用设置"><br>设置</td>
    <td align="center"><img src="docs/screenshots/about.jpg" width="210" alt="应用版本与更新检查"><br>关于 App</td>
  </tr>
</table>

截图展示客户端的基础访客界面；新版新增入口、帖子数、时间和内容以实际安装版本与论坛为准。

## 安装与更新

安装包通过 [GitHub Releases](https://github.com/xis575/openorigin-android/releases) 发布。应用内打开“设置 → 关于 App → 检查更新”读取最新正式版本和更新记录。

1.3.0 是首个提供应用内更新的版本。1.2.1 及更早版本需要先手动安装本版；后续可直接在 App 内下载更新。实际下载与覆盖安装的验证结果见 [更新验收记录](docs/VERIFICATION.md)。

更新只在用户操作后下载，下载完成后使用 Android 系统安装。手动检查不受自动检查开关影响。APK 必须与已安装应用同签名；完整说明见 [发布指南](docs/RELEASING.md)。

运行要求：Android 8.0 或更新版本、Android System WebView 111 或更新版本。

## 本地开发

需要 Node.js 22.12+、JDK 17、Android SDK 35 / build-tools 35.0.0。Gradle Wrapper 使用 8.10.2。

```sh
npm ci
npm run dev
```

预览地址为 `http://127.0.0.1:5173`。开发服务的 `/forum` 路径代理至真实论坛，请使用公开读取或测试账号进行联调。

```sh
npm test
npx tsc --noEmit
npm run build
npm run sync:android
cd android
./gradlew assembleDebug
```

Windows 可使用 `scripts/build-android.ps1`。Linux / macOS 首次检出后若 Wrapper 没有执行权限，可运行 `chmod +x android/gradlew`，或在 `android` 目录用 `sh gradlew assembleDebug`。构建资源嵌入 APK，不依赖电脑上的开发服务。

## 项目结构

```text
src/components/       App 页面与自绘 SVG 图标
src/lib/              论坛解析、提交协议与版本更新检查
android/app/src/main/ Android 容器、附件保存和更新安装
release.config.json   GitHub 更新仓库配置
licenses/             第三方许可证原文
docs/                 截图、发布流程与隐私说明
```

## 当前边界

消息暂未提供后台推送；客户端在页面内读取或刷新消息。部分功能依赖论坛 HTML 和公开脚本提供的表单结构，站点改版可能需要同步适配。上传、发帖、账号操作、O币消费及系统安装仍需要对应账号权限；具体测试范围见验收记录。

本项目不包含论坛服务端，也不将论坛帖子、附件或参考应用的代码和素材打包进应用。仓库中的界面截图仅用于展示客户端。

## 贡献与许可

欢迎 [提交 Issue](https://github.com/xis575/openorigin-android/issues) 或 Pull Request。开发约定见 [CONTRIBUTING.md](CONTRIBUTING.md)。

主项目使用 [MIT License](LICENSE)；依赖许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和 `licenses/`。数据说明见 [隐私说明](docs/PRIVACY.md)。
