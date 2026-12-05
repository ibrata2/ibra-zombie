# Builds IBRA-ZOMBIE-v<ver>.zip: the installer + Arabic welcome/about and install-instructions text files.
# The bare Setup .exe is still published next to it because the in-game updater downloads that file.
import sys, zipfile, os
ver, exe, out = sys.argv[1], sys.argv[2], sys.argv[3]
base = os.path.dirname(os.path.abspath(__file__))
def txt(name):
    s = open(os.path.join(base, 'zip', name), encoding='utf-8').read().replace('{VER}', ver).replace('{EXE}', os.path.basename(exe))
    return '﻿' + s.replace('\r\n', '\n').replace('\n', '\r\n')  # BOM + CRLF so Notepad shows Arabic correctly
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    z.writestr('اقرأني - ترحيب ومعلومات المطور.txt', txt('welcome.txt').encode('utf-8'))
    z.writestr('تعليمات التنصيب.txt', txt('install.txt').encode('utf-8'))
    z.write(exe, os.path.basename(exe))
print(out, os.path.getsize(out))
