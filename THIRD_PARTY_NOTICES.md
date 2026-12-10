# 第三方依赖

应用源码使用以下开源依赖；完整依赖树和精确版本见 `package-lock.json`。

| 项目 | 许可证 | 来源 |
|---|---|---|
| Konsta UI | MIT | https://github.com/konstaui/konsta |
| React / React DOM | MIT | https://github.com/facebook/react |
| Tailwind CSS | MIT | https://github.com/tailwindlabs/tailwindcss |
| Lucide | ISC | https://github.com/lucide-icons/lucide |
| DOMPurify | Apache-2.0 / MPL-2.0 | https://github.com/cure53/DOMPurify |
| Vite | MIT | https://github.com/vitejs/vite |
| TypeScript | Apache-2.0 | https://github.com/microsoft/TypeScript |
| Vitest | MIT | https://github.com/vitest-dev/vitest |
| Android apksig | Apache-2.0 | https://android.googlesource.com/platform/tools/apksig/ |
| Gradle Wrapper | Apache-2.0 | https://github.com/gradle/gradle |

JavaScript 开发与构建依赖不会作为独立服务随 App 运行，其版权声明与许可证文本保存于 `licenses/`。Android apksig 用于验证 APK 签名并随客户端构建；Gradle Wrapper 用于构建，二者遵循上游 [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)。

个人中心、底部导航与板块快捷入口使用项目自行绘制的 SVG 图标，源文件为 `src/components/OriginIcon.tsx`；未使用参考应用提取的图标素材。其他通用界面图标继续采用上表列明的 Lucide 开源图标。

论坛内容、商标、头像及附件由 https://openorigin.link 实时提供，遵循原站的权限和使用规则。本项目不将帖子或附件打包到 APK。
