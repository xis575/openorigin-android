import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export const UI_LANGUAGES = [
  { id: 'chinese_simplified', label: '简体中文', badge: '简中', edgeTo: 'zh-CHS', lang: 'zh-Hans', rtl: false },
  { id: 'chinese_traditional', label: '繁體中文', badge: '繁中', edgeTo: 'zh-CHT', lang: 'zh-Hant', rtl: false },
  { id: 'english', label: 'English', badge: 'EN', edgeTo: 'en', lang: 'en', rtl: false },
  { id: 'japanese', label: '日本語', badge: 'JA', edgeTo: 'ja', lang: 'ja', rtl: false },
  { id: 'korean', label: '한국어', badge: 'KO', edgeTo: 'ko', lang: 'ko', rtl: false },
  { id: 'russian', label: 'Русский', badge: 'RU', edgeTo: 'ru', lang: 'ru', rtl: false },
  { id: 'spanish', label: 'Español', badge: 'ES', edgeTo: 'es', lang: 'es', rtl: false },
  { id: 'french', label: 'Français', badge: 'FR', edgeTo: 'fr', lang: 'fr', rtl: false },
  { id: 'deutsch', label: 'Deutsch', badge: 'DE', edgeTo: 'de', lang: 'de', rtl: false },
  { id: 'portuguese', label: 'Português', badge: 'PT', edgeTo: 'pt', lang: 'pt', rtl: false },
  { id: 'vietnamese', label: 'Tiếng Việt', badge: 'VI', edgeTo: 'vi', lang: 'vi', rtl: false },
  { id: 'arabic', label: 'العربية', badge: 'AR', edgeTo: 'ar', lang: 'ar', rtl: true },
] as const;
export type UiLanguageId = typeof UI_LANGUAGES[number]['id'];

// Only these source literals may leave the device. t() never queues arbitrary strings.
export const UI_SOURCE_TEXTS: readonly string[] = Object.freeze(Array.from(new Set([
  '首页', '返回', '已读', '风云榜', '月度热帖与 24 小时热议', '排序方式', '时间', '投币', '活动', '评分', '点赞', '回复', '榜单', '发现', '消息', '我的', '个人中心', '个人中心工具', '设置', 'App设置', '刷新', '重试', '加载中', '加载中…', '更多', '关闭', '取消', '确认', '完成', '搜索', '清空搜索', '搜索帖子', '搜索社区帖子', '搜索帖子、技术与灵感', '搜索结果', '筛选', '调整筛选', '打开完整筛选',
  '返回全部板块', '刷新社区内容', '松开刷新', '下拉刷新', '社区帖子', '社区动态', '正在刷新', '刷新帖子', '全部板块', '发现板块', '选择感兴趣的话题，与同行者交流。', '发现更多交流与分享', '在这里交流经验、分享发现。', '暂未取得板块信息', '连接社区后，这里会显示网站的全部板块。', '重新读取板块', '还没有找到相关帖子', '暂时没有载入帖子', '这里还没有帖子', '可以换个关键词，或调整筛选条件。', '刷新后重新读取社区内容。', '保持好奇，继续分享。', '网络已断开，连接后会自动刷新',
  '社区功能', '外观', '浅色', '深色', '跟随系统', '账号', '账号设置', '登录账号', '使用论坛原有账号或 GitHub', '关于 App', '应用版本、检查更新与开源仓库', '关于社区', '社区说明与使用规则', '社区介绍与规则', 'O币钱包', '余额、收支明细与获取规则', '发布帖子', '编辑内容、选择板块与附件', '通知', '论坛回复和互动通知', '私信', '联系人与会话', '签到与成长', '签到记录与账号成长', '社区活动', '活动介绍、投稿与榜单', '风云榜', '月度热帖与 24 小时热议', '意见箱', '反馈、讨论和处理进展', '邀请管理', '查看并管理论坛邀请', '衣橱', '管理头像框与称号', '账号申诉', '查看申诉要求与案件状态',
  '我的关注', '我的收藏', '我的足迹', '日间模式', '夜间模式', '我的帖子', '我的回复', '我的衣橱', '查看主页', '等级', '点击登录', '登录注册解锁更多精彩内容', '登录 openorigin', '登录', '注册',
  '页面操作', '关闭页面操作', '复制页面链接', '系统分享', '回到顶部', '内容链接', '关闭链接', '帖子中引用的站外内容', '链接地址', '复制链接', '复制地址', '操作暂未完成，请稍后重试。',
  '自动检查更新', '查看更新', '关闭本次提醒', '启动或返回前台时检查 GitHub，成功后 12 小时内不再自动检查。下载与安装需确认。',
  '复制版本信息', '版本', '构建', '应用更新', '检查中', '检查更新', '手动从 GitHub Releases 检查新版本。下载与安装都需要你确认。', '暂无已发布版本', '仓库目前没有可用的正式 Release，请稍后再检查。', '当前已是最新版本', '更新操作状态', '正在下载更新', '下载进度', '等待下载进度…', '可以离开此页，下载会继续。下载完成后需要手动安装。', '取消下载', '安装包已准备好', '点击安装后，由安卓系统显示确认界面。', '需要允许安装更新', '安卓需要你允许此 App 安装应用。此权限只用于安装你手动下载的更新；设置完成返回后，再次点击安装。', '正在处理安装请求', '请按下方状态提示继续。安卓显示安装界面后，需要你确认安装。', '下载已取消', '可以重新检查版本，或再次手动下载。', '更新操作未完成', '请重新读取状态，或检查网络后重试。', '打开安装权限设置', '安装更新', '安装更新需要在支持在线更新的安卓 App 中运行。', '重新读取状态', '重新下载更新', '下载更新', '当前环境可检查版本；下载安装更新需在安卓 App 中运行。', '版本更新记录', '该版本未填写更新说明。', '开源仓库', '当前环境不支持系统分享，可以复制仓库地址。', '开源许可', 'App · MIT 许可证', '第三方开源许可', '以下文本随 App 保存在本地。开发和构建工具不作为独立服务运行。', '应用图标由本项目绘制；论坛内容与账号权限由 openorigin 社区提供。',
  'AI新闻', 'AI 新闻', 'AI 新闻日报', '秘籍', '全部', '最新', '热门', '推荐', '读取中', '重新加载', '重新读取', '打开原文', '查看原文', '查看帖子', '查看详情', '来源', '暂无内容', '暂无可用内容',
  '刷新新闻', '正在读取新闻', '新闻暂未能加载', '登录社区账号', '新闻分类', '搜索 AI 新闻', '搜索历史新闻', '没有找到相关新闻', '换个关键词，或选择其他分类。', '清除关键词', '新闻分页', '上一页', '下一页', '资讯标签', '原文', '译文', '查看译文', '讨论与互动', '分享资讯', '浏览', '评论', '阅读全文', '阅读：', '全部资讯', '大模型', 'Agent 与工具', 'AI 编程', '多模态', '开源生态', '前沿研究', '应用与行业',
  '秘籍热门附件', '刷新秘籍排行', '热门附件排行', '查看论坛当前提供的热门附件', '进入对应帖子查看附件，下载条件与费用以帖子中的实际说明为准。', '已保留上次取得的排行内容。', '筛选热门附件', '搜索附件或帖子', '搜索文件名或帖子', '清空附件搜索', '附件格式', '全部格式', '正在读取秘籍排行', '暂未取得秘籍排行', '正在获取热门附件…', '暂时无法显示热门附件，可以重新读取。', '排名未提供', '附件', '来自帖子：', '下载次数', '未提供', '下载说明', '没有匹配的附件', '暂时没有可展示的附件', '换个关键词或格式试试。', '稍后刷新，看看有没有感兴趣的文件。', '清除筛选', '刷新排行', '排名第', '找到', '项，共', '项热门附件', '共', '项',
  '板块', '主导航', '发布新帖子', '登录与个人中心', '搜索 openorigin', '消息中心', '帖子频道', '回复', '24h新帖', '24h热门', '累计热度', '精选', '打开全部板块',
  '个赞', '帖子图片', '来自', '板块快捷入口', '板块速览', '查看回复', '次阅读', '活动', '热议', '社区板块', '确认评分',
  "登录后参与讨论", "作者头像", "回复", "帖子阅读页", "返回", "帖子详情", "分享帖子", "更多帖子操作", "关闭更多操作", "刷新帖子", "重试", "正在加载帖子", "登录后继续阅读", "此内容需要使用社区账号查看。", "登录账号", "查看主楼正文", "查看权限说明", "帖子附件", "附件", "帖子讨论", "讨论", "讨论与正文使用相同的访问权限。", "还没有讨论，写下第一条回复吧。", "参与讨论", "登录后继续加载", "正在加载", "重试加载讨论", "帖子暂未加载", "在应用内继续阅读", "可以重新读取帖子内容与当前账号可用的操作。", "关闭互动提示", "刷新核对", "重新加载互动", "可用操作", "撰写回复", "帖子评分", "回复对象待核对", "回复帖子", "为帖子评分", "收起编辑区", "原回复暂未加载，请刷新或重新选择回复对象。", "取消引用", "回复内容", "分享你的想法…", "回复图片", "已上传", "上传中…", "上传未确认", "等待上传", "重试上传", "移除图片", "请核对最新讨论中是否已有这条回复。", "服务器已提供新图片草稿，可以清除上一组本地待发列表后重新选择。", "当前图片仍需由原草稿确认或移除，清空界面不会取消服务器上的待发图片。", "清除本地待发图片", "添加图片", "发表中", "发表", "选择你的评分", "评分星级", "撤销评分", "未评分", "帖子互动", "继续编辑", "点赞帖子", "点赞", "收藏帖子", "已收藏", "收藏", "评分帖子", "评分", "帖子投币入口", "投币", "清除本地图片列表？", "回复文字会保留。此操作只清除本地待发列表，不删除服务器上的图片或已经发表的留言。", "保留图片", "清除并重新核对", "离开回复编辑", "离开当前帖子？", "尚未发表的回复会丢失。已经上传的图片仍以服务器草稿状态为准。", "放弃回复并离开", "帖子投币", "投币支持", "让有用的分享得到更多支持", "正在读取投币信息…", "投币分布", "登录后投币", "再投 1 枚", "你已投满 2 枚，感谢支持", "当前帖子暂不可投币", "重新核对投币信息", "确认投币", "关闭投币确认", "每篇帖子最多投 2 枚 O币。投币后不能撤回，请确认本次扣币。", "选择累计投币数量", "当前余额", "待核对", "本次扣除", "投币后余额", "O币余额不足，请到钱包查看余额与明细。", "请先核对最新投币记录和余额，避免重复扣币。", "正在等待投币结果，请稍候…", "取消", "重新登录", "查看钱包", "解锁并下载附件", "下载附件", "关闭下载确认", "压缩包附件", "本次费用", "当前可用", "确认后扣除本次费用。同一附件解锁后重复下载免费。", "当前附件无需支付 O币。", "O币余额不足，可到钱包查看获取规则。", "余额未能确认，请刷新附件信息后继续。", "登录后继续", "确认下载", "确认中", "高级搜索", "搜索筛选", "重置筛选", "关键词", "搜索帖子或讨论", "作者", "作者昵称或 UID", "板块", "全部板块", "可见等级", "全部等级", "公开帖子", "等级受限", "不限", "有附件", "无附件", "搜索范围", "帖子正文", "正文与评论", "搜索",
  "。请关闭后重新打开 App，并核对安装包版本。", "上次检查：", "刷新页面数据", "刷新验证码", "包名", "发现新版本", "安装版本", "安装版本与界面版本不一致：界面为", "帖子标签", "帖子统计", "当前内容暂未能读取", "成员资料", "换一张验证码", "放弃输入并离开", "新闻归档、分类、搜索与讨论", "服务器返回的结果", "查看主题", "正在读取社区数据…", "此内容仅在当前页面显示，请按需保存。", "此功能需要使用社区账号。", "界面版本", "登录后继续填写。同一账号重新登录会保留未提交的输入。", "确认执行", "确认操作", "离开后，当前输入不会提交到社区。", "离开未保存表单", "篇帖子", "表单上下文已变化，请刷新后重试。", "近7天热门附件与本地筛选", "还有未提交的内容", "阅读帖子",
  '签到日历', '签到奖励规则', '连续签到', '累计经验', '每日签到', '已签到', '今日已签到', '天', '今天', '当前等级', '每日登录',
  '清空全部足迹', '暂停记录足迹', '开启记录足迹', '移除', '浏览足迹记录', '已开启', '已暂停', '我的足迹',
  '切换失败，仍显示上次的内容。', '主页与帖子', '暂未读取到账号信息，请刷新后重试。', '分享', '获投O币', '社区动态', '当前筛选', '移除筛选', '高级搜索', '搜索筛选', '重置筛选', '关键词', '搜索帖子或讨论', '作者', '作者昵称或 UID',
  '可见等级', '全部等级', '公开帖子', '等级受限', '不限', '有附件', '无附件', '搜索范围', '帖子正文', '正文与评论',
  '复制 UID', '图片预览', '重新选择', '选择图片', '选择文件', '清除选择',
  '楼主', '置顶', '只看楼主', '全部讨论', '仅筛选已加载的讨论', '分享评论', '复制评论链接', '带摘要复制', '复制帖子链接', '正文目录', '收起正文', '展开正文', '查看讨论', '关闭分享', '查看大图', '关闭图片', '上一张', '下一张', '放大图片', '缩小图片', '图片加载失败', '试戴', '正在试戴', '恢复预览', '预览不会改变当前佩戴', '当前佩戴', '装扮类别', '装扮预览', '登录查看权益', '社区速览', '最新帖子', '最新回复', '社区公告', '跳转页码', '搜索结果排序', '搜索语言', '没有匹配的语言', '缩进两格', '分段', '编辑链接', '通过 GitHub 找回账号',
  '搜索本页足迹', '本页没有匹配的足迹', '字色', '字号', '清除样式', '对照预览',
  '登录后支持', '站主已回复', '成员资料', '新闻跳页', '跳至页码', '前往',
  '界面语言', '语言', '选择界面语言', '仅翻译 App 固定界面文字，帖子、私信、昵称和输入内容保持原样。', '正在加载界面翻译…', '界面语言已更新', '使用简体中文原文，无需联网。', '界面翻译暂不可用，当前显示简体中文。', '重试翻译', '恢复简体中文', '其他语言需要联网加载，失败时保留原文。', '界面语言与翻译状态',
  '保存账号卡', '更换头像', '重选', '头像图片', '选择头像', '头像已裁剪，上传后生效',
  '撤销', '管理', '昵称', '个人资料', '个人简介', '清除',
  '显示密码', '隐藏密码', '网页专属操作', '此操作需在论坛网页中完成。', '本版版主', '本版公告 / 版规',
  '展开完整公告', '收起长公告', '将站务通知标为已读', '将私信标为已读', '将全部通知标为已读', '标为已读',
  '裁剪头像', '头像预览，可拖动或用方向键调整位置', '正在读取图片…', '缩小', '缩放头像', '放大',
  '旋转', '重置', '拖动调整位置，双指缩放。完成后请再点击上传头像。', '上传头像',
  '举报评论', '举报说明', '请说明这条评论的问题', '放弃已填写的举报说明？', '继续填写', '放弃', '确认举报', '提交举报', '已举报', '举报', '评论管理', '举报已提交',
  '查找板块', '按板块名或简介查找', '没有匹配的板块', '可搜索板块名称或简介中的关键词。', '查看评论',
  '欢迎回到 openorigin', '登录后继续讨论、查看消息和管理收藏。', '邮箱或 UID', '邮箱 / UID', '输入你的密码',
  '刷新验证码', '右图字符', '验证码，点击刷新', '验证码加载失败，请点击图片重试。', '不区分大小写，点图片可换一张。',
  '点击重试', '注册账号', '使用 GitHub 登录', '继续 GitHub 授权', '继续完成账号验证',
  '检查登录状态', '重新加载登录页', '正在读取登录信息…', '正在处理…', ' 秒后重试',
  '使用论坛原有账号，登录状态与社区保持同步。', '请在官方授权页完成验证，并按照社区提示找回账号。', '完成 GitHub 授权后返回，登录状态会自动更新。', '完成账号步骤后返回，点击检查登录状态。', '先检查当前登录状态，避免重复提交。',
  '刷新讨论', '取消回复对象', '回复对象已不可用，请取消或重新选择', '提出者', '收起讨论',
  '说说你的看法', '跳到评论区', '点赞未确认，请刷新后再试。', '跳至正文',
  '数据与隐私', '帖子已读记录与数据使用说明', '账号与社区互动',
  '登录和互动请求会发往 openorigin.link。登录后，论坛会收到前台活跃状态和正在阅读的帖子编号，用于在线和阅读进度结算。', '通知和站务消息在前台可见或被点开后，会向论坛同步已读状态。私信在会话中手动标记已读。', '头像在本机裁剪，点击上传后才发送。复制 UID 会使用系统剪贴板，保存账号卡会在你选择的位置生成文件。',
  '外观和语言', '外观和语言偏好保存在本机。选择需要翻译的界面语言时，应用会将固定界面文案发送到 Microsoft 翻译服务，不会附上帖子、私信或输入内容。',
  '点击下载后，安装包会暂存到应用私有缓存，安装由 Android 系统确认。', '当前访客', '当前账号',
  '本机帖子已读记录', '每个账号与访客分别保存最近 600 个已读帖子编号，不含标题和正文。', '部分记录无法读取，可清除后重新记录。',
  '本机存储受限，数量仅反映当前可读取的记录。', '清除帖子已读记录', '清除本机的访客已读记录？',
  '清除当前账号在本机的已读记录？', '仅移除本机的帖子已读标记，无法撤销。不会更改其他身份的记录、论坛足迹或消息已读状态。', '确认清除',
  '未能确认清除，请检查本机存储后重试。', '已清除本机帖子已读记录。', '暂未确认当前身份，无法管理已读记录。',
  '数据使用说明', '访客模式', '登录后可查看收藏、回复与消息',
  '编辑资料', '社区反馈', '版本与更新',
  '可在「设置 → 关于 App」分别开关前台自动检查和「新版本通知」。新版本通知默认关闭。',
  '开启通知后，Android 会在联网时约每 12 小时检查一次 GitHub 正式发布信息，实际时间可能延后。',
  '系统通知仅作提醒。点击会打开「关于 App」，不会自动下载或安装。',
  '预览版不自动检查正式版本，也不发送新版本通知。',
  '检查版本会访问 GitHub 的公开发布信息，不需要论坛或 GitHub 账号，也不会携带论坛登录凭据。',
  '这条提醒没有附上案件说明，可按时间查找站务通知。',
  '查看站务通知',
  '收到案件更新提醒？',
  '论坛当前没有返回处置或申诉记录。可到站务通知中按时间查看相关说明。',
  '处置与申诉',
  '新版本通知',
  '开启后约每 12 小时在后台联网检查一次，系统可能延迟。仅发通知，不自动安装。',
  '系统未允许通知。请在系统设置中开启，或关闭新版本通知。',
  '打开系统设置',
  '通知服务暂不可用，请重试。',
  '启动或返回前台时不自动检查。',
  '发现新版本。请先完成当前操作，再到「我的 → 版本与更新」查看。',
  '上次成功检查：', '安装包信息',
  '下载大小', '页面恢复', '这个页面暂时无法显示',
  '可以重新打开页面。如果刚才提交过内容，请先检查结果，避免重复提交。', '重新打开', '回到首页',
  '返回上一页', '暂时没有网络', '重新联网后会自动获取帖子，搜索内容和筛选条件不会丢失。',
  '重新联网后会自动获取板块。',
])));

const catalogHash = UI_SOURCE_TEXTS.join('\0').split('').reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16777619) >>> 0, 2166136261);
export const UI_CATALOG_VERSION = `fixed-ui-v1-${catalogHash.toString(16)}`;
export const UI_LANGUAGE_PREF_KEY = 'oo_android_ui_language';
export const UI_LANGUAGE_CACHE_KEY = 'oo_android_ui_catalog';
const ORIGINAL: UiLanguageId = 'chinese_simplified';
const ERROR_TEXT = '界面翻译暂不可用，当前显示简体中文。';
const sourceIndex = new Map(UI_SOURCE_TEXTS.map((source, index) => [source, index]));
const isLanguage = (value: unknown): value is UiLanguageId => UI_LANGUAGES.some(language => language.id === value);
const validValues = (value: unknown): value is string[] => Array.isArray(value) && value.length === UI_SOURCE_TEXTS.length && value.every(text => typeof text === 'string' && text.trim().length > 0 && text.length <= 2000);
function preference(): UiLanguageId { try { const stored = localStorage.getItem(UI_LANGUAGE_PREF_KEY); return isLanguage(stored) ? stored : ORIGINAL; } catch { return ORIGINAL; } }
function cachedCatalogs(): Partial<Record<UiLanguageId, string[]>> {
  try {
    const raw = localStorage.getItem(UI_LANGUAGE_CACHE_KEY);
    if (!raw || raw.length > 1000000) return {};
    const cache = JSON.parse(raw);
    if (cache?.revision !== UI_CATALOG_VERSION || !cache.translations || typeof cache.translations !== 'object') return {};
    return Object.fromEntries(UI_LANGUAGES.filter(language => language.id !== ORIGINAL && validValues(cache.translations[language.id])).map(language => [language.id, cache.translations[language.id]]));
  } catch { return {}; }
}
function cacheCatalog(language: UiLanguageId, values: string[]) { try { localStorage.setItem(UI_LANGUAGE_CACHE_KEY, JSON.stringify({ revision: UI_CATALOG_VERSION, translations: { ...cachedCatalogs(), [language]: values } })); } catch { /* An unavailable cache must not block an otherwise usable UI. */ } }

export async function loadUiCatalog(language: UiLanguageId, signal?: AbortSignal): Promise<string[]> {
  const option = UI_LANGUAGES.find(option => option.id === language);
  if (!option) throw new Error('Unknown UI language');
  if (language === ORIGINAL) return [...UI_SOURCE_TEXTS];
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 15000);
  try {
    const response = await fetch(`https://edge.microsoft.com/translate/translatetext?from=&to=${encodeURIComponent(option.edgeTo)}&isEnterpriseClient=false`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(UI_SOURCE_TEXTS), mode: 'cors', credentials: 'omit', redirect: 'error', signal: controller.signal });
    if (!response.ok) throw new Error(`UI translation HTTP ${response.status}`);
    const body = await response.text();
    if (body.length > 500000) throw new Error('UI translation response too large');
    const result: unknown = JSON.parse(body);
    const targets = [option.edgeTo.toLowerCase(), option.lang.toLowerCase()];
    if (!Array.isArray(result) || result.length !== UI_SOURCE_TEXTS.length) throw new Error('UI translation response length mismatch');
    const values: unknown[] = result.map(entry => {
      const item = entry?.translations?.[0];
      if (!item || typeof item.to !== 'string' || !targets.includes(item.to.toLowerCase())) throw new Error('UI translation target mismatch');
      return item.text;
    });
    if (!validValues(values)) throw new Error('UI translation response contains invalid text');
    if (controller.signal.aborted) throw new DOMException('UI translation cancelled', 'AbortError');
    return values;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

export interface UiTextContextValue {
  t: (source: string) => string;
  language: UiLanguageId;
  status: 'original' | 'loading' | 'ready' | 'error';
  error: string;
  setLanguage: (language: UiLanguageId) => void;
  retry: () => void;
  resetLanguage: () => void;
}
const UiTextContext = createContext<UiTextContextValue>({ t: source => source, language: ORIGINAL, status: 'original', error: '', setLanguage: () => {}, retry: () => {}, resetLanguage: () => {} });
export function useUiText(): UiTextContextValue { return useContext(UiTextContext); }

export function UiLanguageProvider({ children }: { children: ReactNode }) {
  const [language, chooseLanguage] = useState<UiLanguageId>(preference);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ language: UiLanguageId; status: UiTextContextValue['status']; values?: string[] }>({ language: ORIGINAL, status: 'original' });
  const generation = useRef(0), controller = useRef<AbortController | null>(null), selected = useRef(language);
  const setLanguage = useCallback((next: UiLanguageId) => {
    if (!isLanguage(next) || selected.current === next) return;
    selected.current = next; generation.current++; controller.current?.abort();
    try { localStorage.setItem(UI_LANGUAGE_PREF_KEY, next); } catch { /* Language selection also works without persistent storage. */ }
    chooseLanguage(next);
  }, []);
  const resetLanguage = useCallback(() => setLanguage(ORIGINAL), [setLanguage]);
  const retry = useCallback(() => { if (selected.current !== ORIGINAL) { generation.current++; controller.current?.abort(); setAttempt(value => value + 1); } }, []);
  useEffect(() => {
    const request = ++generation.current;
    controller.current?.abort();
    if (language === ORIGINAL) { setState({ language, status: 'original' }); return; }
    const cached = cachedCatalogs()[language];
    if (cached) { setState({ language, status: 'ready', values: cached }); return; }
    const current = new AbortController(); controller.current = current;
    setState({ language, status: 'loading' });
    void Promise.resolve().then(() => current.signal.aborted ? undefined : loadUiCatalog(language, current.signal)).then(values => {
      if (current.signal.aborted || request !== generation.current) return;
      if (!values) return;
      cacheCatalog(language, values); setState({ language, status: 'ready', values });
    }).catch(() => { if (!current.signal.aborted && request === generation.current) setState({ language, status: 'error' }); });
    return () => current.abort();
  }, [language, attempt]);
  const status = state.language === language ? state.status : language === ORIGINAL ? 'original' : 'loading';
  const values = state.language === language && status === 'ready' ? state.values : undefined;
  const t = useCallback((source: string) => { const index = sourceIndex.get(source); return index !== undefined && values ? values[index] : source; }, [values]);
  const value = useMemo<UiTextContextValue>(() => ({ t, language, status, error: status === 'error' ? ERROR_TEXT : '', setLanguage, retry, resetLanguage }), [t, language, status, setLanguage, retry, resetLanguage]);
  return <UiTextContext.Provider value={value}>{children}</UiTextContext.Provider>;
}
