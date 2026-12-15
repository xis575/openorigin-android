"""Verify a signed local candidate against the last public APK and the synced web build."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "android/app"
PACKAGE = "link.openorigin.app"
# Public certificate, not a key. A signing lineage change requires review.
CERT = "405462516ce390b8721b68e0401616d84ee7185f65c9584d7e035d8b778e7c6c"


def require(condition, reason):
    if not condition:
        raise SystemExit("Release check failed: " + reason)


def inspect(apk, tools):
    require(apk.is_file(), f"missing {apk.name}")
    aapt = tools / ("aapt.exe" if os.name == "nt" else "aapt")
    info = subprocess.check_output([aapt, "dump", "badging", apk]).decode("utf-8")
    meta = re.search(r"^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", info, re.M)
    require(meta and meta[1] == PACKAGE, f"{apk.name}: expected {PACKAGE}, not a preview or other package")
    require("application-debuggable" not in info and "application-testOnly" not in info,
            f"{apk.name}: not a production build")
    java = Path(os.environ["JAVA_HOME"]) / "bin/java" if os.getenv("JAVA_HOME") else "java"
    signatures = subprocess.check_output([
        java, "-jar", tools / "lib/apksigner.jar", "verify", "--verbose", "--print-certs", apk
    ]).decode("utf-8", errors="replace")
    require(re.search(r"Verified using v2 scheme.*: true", signatures), "v2 signature missing")
    signers = re.findall(r"Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})", signatures)
    require([x.lower() for x in signers] == [CERT], "unexpected release signer")
    return int(meta[2]), meta[3]


def assets(directory):
    return {f.relative_to(directory).as_posix(): f.read_bytes()
            for f in directory.rglob("*") if f.is_file()}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--apk", type=Path, default=APP / "build/outputs/apk/release/app-release.apk")
    cli.add_argument("--previous", type=Path, required=True, help="Last public release APK")
    args = cli.parse_args()
    sdk = os.getenv("ANDROID_HOME") or os.getenv("ANDROID_SDK_ROOT")
    require(sdk, "set ANDROID_HOME")
    tools = Path(sdk) / "build-tools/35.0.0"
    code, name = inspect(args.apk, tools)
    last_code, last_name = inspect(args.previous, tools)
    gradle = (APP / "build.gradle").read_text(encoding="utf-8")
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    require(name == version and re.findall(r"^\s*versionName '([^']+)'", gradle, re.M) == [name],
            "versionName mismatch")
    require(re.findall(r"^\s*versionCode (\d+)", gradle, re.M) == [str(code)], "versionCode mismatch")
    require(all(re.fullmatch(r"\d+\.\d+\.\d+", v) for v in (name, last_name)), "expected stable X.Y.Z versions")
    require(code > last_code and tuple(map(int, name.split("."))) > tuple(map(int, last_name.split("."))),
            "versionCode and versionName must both increase")
    compiled = assets(ROOT / "dist")
    synced = assets(APP / "src/main/assets")
    require("index.html" in compiled and compiled == {
        k[4:]: v for k, v in synced.items() if k.startswith("app/")
    }, "dist and Android assets differ; run build and sync:android")
    require({k for k in synced if not k.startswith("app/")} == {"forum-material.css", "forum-mobile.js"},
            "unexpected native web assets")
    with zipfile.ZipFile(args.apk) as z:
        names = z.namelist()
        require(len(set(names)) == len(names) and z.testzip() is None, "corrupt or duplicate ZIP entries")
        packaged = {p[7:]: z.read(p) for p in names if p.startswith("assets/") and not p.endswith("/")}
        require(packaged == synced, "APK assets do not match the project")
    print(json.dumps(dict(package=PACKAGE, version=name, code=code, previous=last_name,
                          certificate=CERT, assets=len(synced), bytes=args.apk.stat().st_size,
                          sha256=hashlib.sha256(args.apk.read_bytes()).hexdigest()), indent=2))


if __name__ == "__main__":
    main()
