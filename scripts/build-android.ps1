param([switch]$SkipFrontend)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$androidRoot = Join-Path $projectRoot 'android'
$workspaceRoot = Split-Path -Parent (Split-Path -Parent $projectRoot)
if (-not $env:GRADLE_USER_HOME) { $env:GRADLE_USER_HOME = Join-Path $projectRoot '.gradle-user-home' }
if (-not $env:JAVA_HOME -or -not (Test-Path -LiteralPath (Join-Path $env:JAVA_HOME 'bin/java.exe'))) {
    $portableJdks = Join-Path $workspaceRoot 'work/toolchain'
    $portableJdk = if (Test-Path -LiteralPath $portableJdks) { Get-ChildItem -LiteralPath $portableJdks -Directory -Filter 'jdk-*' | Sort-Object Name -Descending | Select-Object -First 1 }
    if ($portableJdk) { $env:JAVA_HOME = $portableJdk.FullName }
    else { throw 'Set JAVA_HOME to a Java 17 JDK before building.' }
}
if (-not $env:ANDROID_HOME) {
    if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_HOME = $env:ANDROID_SDK_ROOT }
    elseif (Test-Path -LiteralPath 'C:\android-sdk') { $env:ANDROID_HOME = 'C:\android-sdk' }
    elseif (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Android/Sdk')) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
    else { throw 'Set ANDROID_HOME to the Android SDK containing platform android-35 and build-tools 35.0.0.' }
}
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
Push-Location $projectRoot
try {
    if (-not $SkipFrontend) {
        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
        & npm.cmd run sync:android
        if ($LASTEXITCODE -ne 0) { throw 'Frontend asset sync failed.' }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $androidRoot 'app/src/main/assets/app/index.html'))) { throw 'Compiled frontend missing. Run npm run build and npm run sync:android first.' }
    Push-Location $androidRoot
    try {
        if (Test-Path -LiteralPath '.\gradlew.bat') { & .\gradlew.bat --no-daemon assembleDebug }
        elseif (Test-Path -LiteralPath 'C:\gradle\gradle-8.10.2\bin\gradle.bat') { & 'C:\gradle\gradle-8.10.2\bin\gradle.bat' --no-daemon assembleDebug }
        else { throw 'Gradle wrapper missing. Install Gradle 8.10.2 or restore the checked-in wrapper.' }
        if ($LASTEXITCODE -ne 0) { throw 'Android APK build failed.' }
    } finally { Pop-Location }
    $apk = Join-Path $androidRoot 'app/build/outputs/apk/debug/app-debug.apk'
    $packageVersion = (Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json).version
    $deliverable = Join-Path $projectRoot ('openorigin-' + $packageVersion + '-debug.apk')
    Copy-Item -LiteralPath $apk -Destination $deliverable -Force
    Write-Output "APK: $deliverable"
} finally { Pop-Location }
