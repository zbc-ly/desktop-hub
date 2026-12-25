"""Minimal zero-Gradle builder for the Redmi 9A fullscreen USB WebView APK."""
import os
import secrets
import shutil
import subprocess
import zipfile
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)

sdk = ROOT / '.sdk'
tools = sdk / 'android-15'
jar = sdk / 'android-35' / 'android.jar'
jdk = Path(os.environ.get('HUB_JDK', r'D:\APPS\IntelliJ IDEA 2025.1\jbr'))
os.environ['JAVA_HOME'] = str(jdk)


def run(*args):
    subprocess.run(list(map(str, args)), check=True)


drawable = ROOT / 'android' / 'res' / 'drawable'
drawable.mkdir(parents=True, exist_ok=True)
icon = Image.new('RGB', (192, 192), '#07090c')
draw = ImageDraw.Draw(icon)
for x in (10, 32, 54):
    draw.polygon(
        [(round(a * 192 / 100), round(b * 192 / 100)) for a, b in [(x, 70), (x + 24, 30), (x + 38, 30), (x + 14, 70)]],
        fill='#4afa99',
    )
icon.save(drawable / 'hub.png')

classes = sdk / 'classes'
if classes.exists():
    shutil.rmtree(classes)
classes.mkdir(parents=True, exist_ok=True)

run(jdk / 'bin/javac.exe', '-encoding', 'UTF-8', '--release', '8', '-classpath', jar, '-d', classes, 'android/Hub.java')
run(tools / 'd8.bat', '--lib', jar, '--min-api', '26', '--output', sdk, *classes.rglob('*.class'))

raw = sdk / 'raw.apk'
run(tools / 'aapt.exe', 'package', '-f', '-M', 'android/AndroidManifest.xml', '-S', 'android/res', '-I', jar, '-F', raw)
with zipfile.ZipFile(raw, 'a', zipfile.ZIP_DEFLATED) as zf:
    zf.write(sdk / 'classes.dex', 'classes.dex')

aligned = sdk / 'aligned.apk'
run(tools / 'zipalign.exe', '-f', '4', raw, aligned)

folder = Path(os.environ['LOCALAPPDATA']) / 'DesktopHub'
folder.mkdir(exist_ok=True)
key = folder / 'office.p12'
pw = folder / 'office_signing.txt'
if not key.exists() and not pw.exists():
    pw.write_text(secrets.token_urlsafe(32), encoding='utf-8')
os.environ['HUB_PASS'] = pw.read_text(encoding='utf-8').strip()
if not key.exists():
    run(
        jdk / 'bin/keytool.exe', '-genkeypair', '-keystore', key,
        '-storepass:env', 'HUB_PASS', '-alias', 'hub',
        '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
        '-dname', 'CN=Desktop Hub Office',
    )

out = ROOT / 'web' / 'desktop-hub-office.apk'
run(tools / 'apksigner.bat', 'sign', '--ks', key, '--ks-pass', 'env:HUB_PASS', '--v4-signing-enabled', 'false', '--out', out, aligned)
run(tools / 'apksigner.bat', 'verify', '--verbose', out)
print('Built:', out)
