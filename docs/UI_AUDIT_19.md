# OpenOrigin 1.5.1 预览版（19）｜论坛页面和交互核对表

2026-12-13 · 基线 1.5.0（18） · 包名 `link.openorigin.app.preview`

先检查[论坛首页](https://openorigin.link/)和[全部帖子](https://openorigin.link/?view=list)等页面返回的 HTML、页面脚本、样式、表单和链接，再逐项对照 App 的解析、组件、事件及 Android 桥接代码。覆盖 39 份 HTML、10 份 JS、5 份 CSS，以及 App 的 112 个生产文件（45 TSX、23 TS、34 CSS、7 XML、3 Java）。首页与站务反馈共用一份 HTML，计 40 个回放场景，包含 7 个登录拦截场景。**这不是服务器源码或已登录全站验收**。表中区分本次新增、保留功能和仍待验证的权限操作。

## 页面和控件

下表的组件位于 `src/components/`，解析和状态逻辑位于 `src/lib/`。沿用 Android WebView + React/Konsta 架构，改的是应用内移动界面和交互，不是把整个项目重写为 Android 原生控件。

| 网站页面或源码线索 | App 中的处理与核对结果 | 主要模块 |
| --- | --- | --- |
| 首页：最新主题、回复、公告、宝藏 | 增加频道切换、回复楼层直达和回到顶部；样本识别 8 篇新帖、12 条新回复、1 条公告、8 条宝藏。 | DiscoverUpdates、App、CommunityHighlights |
| 板块、全部帖子、搜索：`.o-page-jump` | 与站点分页链接对应，手动跳页入口放在顶部，搜索保留 4 种排序；列表尾部自动预取。 | ForumTopicCard、FeedPostCard、FeedTail、forum |
| 帖子已读：`community.js` 中的 `o_visited_topics_v1` | 正文成功显示后，返回列表立刻变淡并显示已读标识。按账号或访客分开保留最近 600 个帖子 ID；仅打开讨论、正文被拦截或读取失败不计。记录在本机，不同步网站足迹。 | visited、PostReader、ForumTopicCard、FeedPostCard |
| 正文、长文、图片和附件 | 有标题时显示章节目录，可定位、折叠和展开长文；支持看大图、缩放、切图。单独的图片跳转和原附件入口保留。 | PostReader、ReaderTools |
| 讨论区：`data-share-reply`、楼层锚点 | 有真实楼层链接才提供复制或分享，增加定位高亮、楼主与置顶标识、只看楼主。筛选仅针对已加载的评论；访客样本各 10 条，不突破网站限制。 | post、ReaderTools、PostReader |
| 讨论和消息列表分页 | 去掉常驻“加载更多”，距底部约 480 CSS 像素时自动取下一页。兼容缺少 IntersectionObserver 的环境。重复页停止，失败保留已加载内容和重试入口。 | FeedTail、PostReader、MessageCenter |
| 列表与讨论更新 | 前台普通帖子列表停在顶部时约 30 秒检查一次，读到讨论末页附近约 15 秒检查一次。页面隐藏或离线时暂停，失败可退避至 120 秒。不是服务端推送。 | App、PostReader、use-quiet-refresh |
| 风云榜：`.o-home-ranks` | 当前榜单地址返回首页布局，改为读取月度热度和 24 小时两组数据，以分段控件切换，样本共 16 条。兼容旧版排行布局。 | app-page、CompetitionCards |
| 活动：`/events` | 范围与排序改成可点选的切换控件，规则可展开。样本含 39 个作品，另有 3 张前三名展示卡。投稿和投币未实测。 | ForumPage、CompetitionCards |
| 站务反馈：`/#home-feedback` | 9 条反馈改成卡片和对应讨论，显示作者、站务标识及票数，提供定向回复、投票或登录入口，避免再次点“更多”才能看全。 | CommunityCards、ForumPage |
| 关于与申诉：`.o-about-section`、`/appeal` | 4 个可折叠说明区、3 个链接，含申诉入口。申诉样本解析出 2 张表单；未提交申请。 | CommunityCards、ForumPage、app-page |
| 衣橱：`data-try-item`、`data-wardrobe-form` | 增加分类、试戴和预览，覆盖 11 个头像框、12 个称号。只有站点给出相应表单才提供领取或佩戴，试戴不代表已保存。 | Wardrobe、wardrobe、ForumPage |
| 个人主页、回复、关注与粉丝：`.o-ui-follow-person` | 头像、昵称、徽章和时间改成可点击成员行，保留主页和分页；关注操作依赖站点表单。粉丝样本识别 15 行。 | MemberRow、ForumPage、app-page |
| 我的足迹 | 增加本页搜索、清除与匹配提示，只查已读取记录，不将未载入页计入结果。 | FootprintSearch、FootprintCard |
| AI 新闻：`/ai-news` | 8 个分类动作、16 篇列表样本；保留原文、译文、跳页和分享，详情增加展开与收起。 | AiNewsPage |
| 应用语言、无障碍和暗色 | 12 种语言提供搜索和清除；新增卡片和分段切换适配深浅主题、按钮按压反馈和减少动态效果设置。 | LanguagePage、CompetitionCards、各组件样式 |
| 登录、找回、注册与查询 | 分开处理登录和找回；仅在站点提供找回表单时显示对应 GitHub 找回入口。保留注册、查询和验证步骤，未用真实账号授权。 | AuthPanel、RegistrationPanel、auth |
| 发帖编辑器 | 补全缩进、段落、链接修改、颜色、字号、清理格式和手动对照预览。保留选择文本，不在输入过程中自动提交正文。编辑状态用测试样本核对。 | PostEditor、editor |
| 消息、私信、钱包、签到与设置 | 核对已有详情、对话、明细和操作入口；消息列表增加自动续页。不能由登录页推断真实私信发出、全部已读、签到、支付和资料保存是否成功。 | MessageCenter、MessageThread、WalletPage、CheckinCards、AccountControls |

## 公开列表逐页比对

计数来自本轮首屏 HTML 与 App 解析结果。同一帖子可能在不同页面重复出现，因此 203 是列表行数，不是独立帖子数，也不是所有历史分页数。

| 页面 | 网站行数 | App 行数 |
| --- | ---: | ---: |
| Agent | 15 | 15 |
| 逆向/安全 | 15 | 15 |
| 开源作品 | 15 | 15 |
| 服务器 | 10 | 10 |
| 账号/资源 | 15 | 15 |
| 闲聊区 | 15 | 15 |
| AI写文 | 15 | 15 |
| AI生视频 | 15 | 15 |
| 追杀令 | 3 | 3 |
| 破限 | 15 | 15 |
| 本地模型 | 15 | 15 |
| 求助区 | 15 | 15 |
| 新手指南 | 10 | 10 |
| 全部技术帖 | 15 | 15 |
| 搜索帖子 | 15 | 15 |
| 合计 | 203 | 203 |

## 尚未验证的入口

以下 7 个入口返回了登录页而非目标模板。对应 App 代码已检查，不能据此判断登录后所有按钮是否齐全。

| 入口 | 还缺的验证 |
| --- | --- |
| `/account` | 登录后账户设置、头像旋转裁剪、保存与成长权益 |
| `/account?view=invites` | 邀请记录和受限操作 |
| `/account?view=wallet` | 余额、明细分页及结算回执 |
| `/add` | 正式编辑器、附件、草稿、发帖及预览回执 |
| `/notice` | 已读同步和分类计数 |
| `/notice?view=letters` | 收件列表、发送与对方收件回执 |
| `/notice?view=staff` | 站务通知专属按钮及状态变化 |

登录后才有的评论表态、举报、编辑、删除、衣橱保存和关注变更，也需要对应角色的页面才能逐项核对。补齐核对所需材料是论坛模板和前端脚本，或去除个人数据、Cookie 和令牌的登录后 HTML 样本，不需要提供账号密码。

## 验证与安装

- 单元测试 52 个文件、775 项通过。TypeScript、Vite、Android Gradle release 构建通过；主 JS 体积仍触发 Vite 分包提醒。
- 使用与 APK 一致的资源做离线页面回放，320 / 390 CSS 像素 × 浅色 / 深色，188 项检查通过。覆盖渲染、布局和交互；并非每个网站按钮均已通过真实账号点击。
- APK 已核对包名、版本、签名和内置资源。与 1.5.0 正式版包名不同，可以并存；登录和已读数据隔离。真机验收、对线上论坛写入和公开发布均未执行。
- APK SHA-256：`2179b59d0a28067659cce5fca5597110ccfd2cef1df3b636a85c7dd9213aa8a5`
