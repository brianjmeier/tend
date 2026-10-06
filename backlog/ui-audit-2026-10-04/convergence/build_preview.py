from pathlib import Path
import base64
import hashlib
import json
import re
import subprocess

root = Path(__file__).resolve().parent
repo = root.parents[2]
source = root / 'preview-source'
dependency_target = Path('/Users/brianmeier/dev/tend/node_modules')
link = source / 'node_modules'
assert not link.exists() and not link.is_symlink()
link.symlink_to(dependency_target, target_is_directory=True)
try:
    result = subprocess.run([
        '/opt/homebrew/bin/bun', str(dependency_target / 'vite/bin/vite.js'),
        'build', str(source), '--config', str(source / 'vite.config.mjs'),
        '--configLoader', 'runner',
    ], cwd=repo, capture_output=True, text=True)
    (root / 'build.log').write_text(result.stdout + result.stderr)
    assert result.returncode == 0, (result.stdout + result.stderr)[-3000:]
finally:
    assert link.is_symlink() and link.readlink() == dependency_target
    link.unlink()

preview = root / 'preview'
index = preview / 'index.html'
page = index.read_text()
style = next((preview / 'assets').glob('*.css')).read_text()
for font in (preview / 'fonts').glob('*.woff2'):
    style = style.replace('/fonts/' + font.name, 'data:font/woff2;base64,' + base64.b64encode(font.read_bytes()).decode())
page = re.sub(r'<link[^>]+href="[^"]+\.css"[^>]*>', lambda _: '<style>' + style + '</style>', page, count=1)
script = next((preview / 'assets').glob('*.js')).read_bytes()
page = re.sub(r'<script[^>]+src="[^"]+\.js"[^>]*></script>', lambda _: '<script type="module" src="data:text/javascript;base64,' + base64.b64encode(script).decode() + '"></script>', page, count=1)
assert not re.search(r'(?:src|href)="/assets/', page)
index.write_text(page)
manifest_path = root / 'provenance.json'
manifest = json.loads(manifest_path.read_text())
manifest['portablePreview'].update(sha256=hashlib.sha256(index.read_bytes()).hexdigest(), bytes=index.stat().st_size)
manifest['ownedCopiedSourceHashes'] = {str(file.relative_to(source)): hashlib.sha256(file.read_bytes()).hexdigest() for file in source.rglob('*') if file.is_file() and 'node_modules' not in file.parts}
manifest['borrowedDependencyLinkRemoved'] = not link.is_symlink()
manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
print('Built portable preview; exact borrowed dependency link removed.')
