# B645: render the iOS 6 Home tab art (ios6.css --tab-home-art*) in Chromium at 80x78 and diff it against Cydia 1.1.6 home@2x.png /
# home-Selected@2x.png (see diff step below). usage: tabhome_diff.py WORKDIR (WORKDIR holds old6.css and new6.css)
import re,sys,urllib.parse,subprocess,os
S=sys.argv[1]
for tag in ['old','new']:
    css=open(f'{S}/{tag}6.css').read()
    for tok in ['--tab-home-art','--tab-home-art-active']:
        m=re.search(re.escape(tok)+r':\s*url\("data:image/svg\+xml,([^"]*)"\)',css)
        if not m: print('missing',tag,tok); continue
        svg=urllib.parse.unquote(m.group(1))
        name=f'{tag}{tok[2:]}'
        open(f'{S}/{name}.svg','w').write(svg)
        open(f'{S}/{name}.html','w').write(f'<html><body style="margin:0;background:transparent"><img src="{name}.svg" width=80 height=78 style="display:block"></body></html>')
        subprocess.run(['chromium','--headless','--no-sandbox','--disable-gpu','--default-background-color=00000000','--hide-scrollbars','--window-size=80,78','--force-device-scale-factor=1',f'--screenshot={S}/{name}.png',f'file://{S}/{name}.html'],capture_output=True)
        print(name,os.path.exists(f'{S}/{name}.png'))

# Diff step (run after the renders above): alpha and premultiplied-colour error against the stock art.
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from themecmp import load
D = os.path.expanduser('~/iphone4-dump/theme-src/Applications/Cydia.app/')
for kind, src in [('tab-home-art', 'home@2x.png'), ('tab-home-art-active', 'home-Selected@2x.png')]:
    s = np.asarray(load(D + src)).astype(float)
    for tag in ['old', 'new']:
        from PIL import Image
        r = np.asarray(Image.open(f'{S}/{tag}{kind}.png').convert('RGBA')).astype(float)
        da = np.abs(r[..., 3] - s[..., 3])
        dc = np.abs(r[..., :3] * r[..., 3:] / 255 - s[..., :3] * s[..., 3:] / 255).max(-1)
        print(f'{kind} {tag}: alpha mean {da.mean():.2f} max {da.max():.0f} px>32 {(da > 32).sum()}; colour mean {dc.mean():.2f} px>32 {(dc > 32).sum()}')
