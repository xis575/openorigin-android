# OpenOrigin Android 1.5.10 预览版（28）

本文用于构建独立测试包，非正式版安装说明。测试包对应 `link.openorigin.app.preview`，可与正式版并存。详见 [1.5.1 页面和交互核对表（历史）](docs/UI_AUDIT_19.md)。正式版和预览测试包均使用 1.5.10 / 28，包名与更新行为不同，直接在根目录运行生产流程不会生成独立预览包。

## 在 Windows 上重建预览版

先按 README 准备 Node.js、JDK 和 Android SDK，确保环境变量可供 Gradle 使用。目标文件夹必须不存在；重复构建请换一个新目录。在本文件所在目录用 PowerShell 运行：

```powershell
npm ci
npm test
npm run build
node scripts/prepare-preview.mjs ../preview-local
Set-Location ../preview-local/android
.\gradlew.bat :app:assembleDebug
```

调试包位于 `app/build/outputs/apk/debug/app-debug.apk`。本地调试签名不能覆盖不同签名的预览版。预览版关闭自动检查；预览核对表记录的是正式发布前的样本，不代表正式版 APK 文件摘要。正式签名构建使用项目既有的本地配置和 `:app:assembleRelease`，源代码包不包含签名材料。预览脚本只在新目录内生成独立工程，不改变正式包的应用 ID。
