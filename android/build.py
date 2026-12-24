import os, subprocess, secrets, zipfile
from pathlib import Path
from PIL import Image,ImageDraw
os.chdir(Path(__file__).resolve().parents[1])
sdk=Path('.sdk')
tools=sdk/'android-15'
jar=sdk/'android-35/android.jar'
jdk=Path(os.environ.get('HUB_JDK',r'D:\APPS\IntelliJ IDEA 2025.1\jbr'))
os.environ['JAVA_HOME']=str(jdk)
def run(*args):
    subprocess.run(list(map(str,args)),check=True)
for size in (192,512):
    im=Image.new('RGB',(size,size),'#101215')
    for x in (10,32,54):
        ImageDraw.Draw(im).polygon([(round(a*size/100),round(b*size/100)) for a,b in [(x,70),(x+24,30),(x+38,30),(x+14,70)]],fill='#48fa9b')
    im.save(f'web/public/hub-{size}.png')
im.save('android/res/drawable/hub.png')
im.save('server/hub.ico')
classes=sdk/'classes'
classes.mkdir(exist_ok=True)
run(jdk/'bin/javac.exe','-encoding','UTF-8','--release','8','-classpath',jar,'-d',classes,'android/Hub.java')
run(tools/'d8.bat','--lib',jar,'--min-api','26','--output',sdk,*classes.rglob('*.class'))
raw=sdk/'raw.apk'
run(tools/'aapt.exe','package','-f','-M','android/AndroidManifest.xml','-S','android/res','-I',jar,'-F',raw)
with zipfile.ZipFile(raw,'a',zipfile.ZIP_DEFLATED) as z:z.write(sdk/'classes.dex','classes.dex')
run(tools/'zipalign.exe','-f','4',raw,sdk/'aligned.apk')
folder=Path(os.environ['LOCALAPPDATA'])/'DesktopHub'
folder.mkdir(exist_ok=True)
key=folder/'pad.p12'
pw=folder/'signing.txt'
if not key.exists() and not pw.exists():pw.write_text(secrets.token_urlsafe(32))
os.environ['HUB_PASS']=pw.read_text().strip()
if not key.exists():
    run(jdk/'bin/keytool.exe','-genkeypair','-keystore',key,'-storepass:env','HUB_PASS','-alias','hub','-keyalg','RSA','-keysize','3072','-validity','10000','-dname','CN=Desktop Hub')
out=Path('web/public/desktop-hub.apk')
run(tools/'apksigner.bat','sign','--ks',key,'--ks-pass','env:HUB_PASS','--v4-signing-enabled','false','--out',out,sdk/'aligned.apk')
run(tools/'apksigner.bat','verify','--verbose',out)
