"""Read-only loopback preview, restricted to this task's generated design files."""
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlsplit
import argparse

ROOT=Path(__file__).parent.resolve()

class DesignFiles(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(ROOT),**kwargs)
    def send_head(self):
        relative=unquote(urlsplit(self.path).path).lstrip('/') or 'index.html'
        candidate=(ROOT/relative).resolve()
        permitted=(relative=='index.html' or relative=='manifest.json' or relative.startswith('screens/') or relative.startswith('assets/'))
        if not candidate.is_relative_to(ROOT) or not permitted or candidate.suffix.lower() not in {'.html','.png','.jpg','.svg','.woff2','.json','.css'} or not candidate.is_file():
            self.send_error(403,'Only generated design screens and assets are available')
            return None
        return super().send_head()
    def end_headers(self):
        self.send_header('Content-Security-Policy',"default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; frame-src 'self'; connect-src 'none'")
        self.send_header('X-Content-Type-Options','nosniff')
        super().end_headers()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=8878)
    args=parser.parse_args()
    print(f'Generated design canvas preview: http://127.0.0.1:{args.port}/',flush=True)
    ThreadingHTTPServer(('127.0.0.1',args.port),DesignFiles).serve_forever()
