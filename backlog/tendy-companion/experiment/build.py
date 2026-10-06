from pathlib import Path
import base64

root = Path(__file__).resolve().parent
font = 'data:font/woff2;base64,' + base64.b64encode((root / 'assets/geist-latin.woff2').read_bytes()).decode()
mascot = 'data:image/png;base64,' + base64.b64encode((root / 'assets/tendy.png').read_bytes()).decode()
css = (root / 'styles.css').read_text().replace('__GEIST_DATA__', font)
script = (root / 'app.js').read_text()
assert '</script' not in script.lower()
html = (root / 'template.html').read_text().replace('__STYLE__', css).replace('__SCRIPT__', script).replace('__MASCOT__', mascot)
assert not any(token in html for token in ['__STYLE__', '__SCRIPT__', '__MASCOT__', '__GEIST_DATA__'])
(root / 'index.html').write_text(html)
print('Built self-contained index.html; no network resources or runtime dependencies.')
