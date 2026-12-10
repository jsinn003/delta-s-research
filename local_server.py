"""Loopback-only repository simulator. Published changes live in server memory."""
from datetime import date, datetime
from base64 import b64decode
from html import unescape
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path, PurePosixPath
from unicodedata import normalize
from threading import Lock
from subprocess import run
from urllib.parse import parse_qs, unquote, urlsplit
import json
import mimetypes
import re
import sys

ROOT = Path(__file__).resolve().parent
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
TEST_MODE = "--test" in sys.argv[2:]
ORIGIN = f"http://127.0.0.1:{PORT}"
mimetypes.add_type("text/javascript", ".mjs")
LOCK = Lock()
FILES = {}
HISTORY = []

def permitted(path):
    return (isinstance(path, str) and
            not any(part.startswith('.') for part in PurePosixPath(path).parts) and
            bool(re.fullmatch(r'(?:index|research|market-insights|education|options-guide)\.html|'
                              r'(?:research|insights|lessons|announcements)/[\w-]+\.html|'
                              r'content/(?:catalog|organization)\.json|images/[^/]+\.(?:png|jpe?g|webp|gif|avif)', path, re.I)))

def image_path(path):
    return path.startswith('images/') and permitted(path) and '\\' not in path

def mentions_image(content, path):
    if not content:
        return False
    if isinstance(content, bytes):
        content = content.decode('utf-8', errors='replace')
    for _ in range(2):
        content = unquote(unescape(content))
    content = re.sub(r'\\([0-9a-fA-F]{1,6})\s?', lambda m: chr(int(m[1], 16))
                     if int(m[1], 16) <= 0x10ffff else '', content)
    content = normalize('NFC', content).lower()
    name = normalize('NFC', PurePosixPath(path).name).lower()
    # A conservative filename check also covers srcset, CSS and legacy script literals.
    return bool(re.search(r'(?<![\w.%+\-])' + re.escape(name) + r'(?![\w.%+\-])', content))

def scan_media(path, changes=None):
    effective = {**FILES, **(changes or {})}
    sources = {}
    for folder in (ROOT, ROOT / 'research', ROOT / 'insights', ROOT / 'lessons', ROOT / 'announcements'):
        for file in folder.glob('*.html'):
            key = file.relative_to(ROOT).as_posix()
            baseline = file.read_bytes()
            current = effective.get(key, baseline)
            if mentions_image(current, path):
                sources[(key, 'current')] = None
            elif mentions_image(baseline, path):
                sources[(key, 'baseline')] = None
    for key, content in effective.items():
        if key.endswith('.html') and mentions_image(content, path):
            sources[(key, 'current')] = None
    for item in HISTORY:
        if mentions_image(item.get('html'), path) or mentions_image((item.get('previous') or {}).get('html'), path):
            sources[(item['path'], 'history')] = None
    return [{'path': key, 'kind': kind} for key, kind in sorted(sources)]

def deleted_assets():
    return [key for key, value in FILES.items() if value is None and image_path(key)]

def asset_available(key):
    return FILES[key] is not None if key in FILES else (ROOT / key).is_file()


def content_data(path, changes):
    data = changes.get(path, FILES.get(path))
    if data is None:
        if path in changes:
            raise ValueError('Required content metadata cannot be deleted.')
        data = (ROOT / path).read_bytes()
    return json.loads(data)

def validate_organization(changes):
    config_key = 'content/organization.json'
    catalog_key = 'content/catalog.json'
    if not {config_key, catalog_key}.intersection(changes):
        return
    config = content_data(config_key, changes)
    catalog = content_data(catalog_key, changes)
    rows = {row['path']: row for row in catalog}
    if any(not permitted(path) or not path.endswith('.html') for path in rows):
        raise ValueError('Invalid catalog article path.')
    if len(rows) != len(catalog):
        raise ValueError('Duplicate catalog path.')
    highlights = config['highlights']
    if not isinstance(highlights, list) or len(highlights) > 3 or len(set(highlights)) != len(highlights):
        raise ValueError('Highlights must contain at most three distinct Research articles.')
    if any(rows.get(path, {}).get('category') != 'research' or rows[path]['status'] != 'published' for path in highlights):
        raise ValueError('Highlights require published Research.')
    months, groups = set(), set()
    for group in config['groups']:
        month, group_id, name = group['month'], group['id'], group['name']
        if (not re.fullmatch(r'[0-9]{4}-(?:0[1-9]|1[0-2])', month) or month in months or
                not re.fullmatch(r'[a-z0-9-]{1,60}', group_id) or group_id in groups or not name.strip()):
            raise ValueError('Groups need a unique ID, a unique month, and a name.')
        months.add(month)
        groups.add(group_id)
    if any(row.get('groupId') and (row['category'] != 'insights' or row['groupId'] not in groups) for row in catalog):
        raise ValueError('Reassign the articles before removing their group.')
    ledger = config['announcementNumbers']
    assigned = content_data(config_key, {})['announcementNumbers']
    if any(ledger.get(path) != number for path, number in assigned.items()):
        raise ValueError('Previously assigned announcement numbers are permanent.')
    if any(type(number) is not int or number < 1 or not path.startswith('announcements/') or not permitted(path)
           for path, number in ledger.items()):
        raise ValueError('Invalid announcement numbering.')
    if any(rows.get(path, {}).get('status') != 'published' for path in ledger.keys() - assigned.keys()):
        raise ValueError('Allocate announcement numbers only on publication.')
    if sorted(ledger.values()) != list(range(1,len(ledger)+1)):
        raise ValueError('Announcement numbers must be sequential and unique.')
    for row in catalog:
        if row['category'] != 'announcements':
            continue
        if row.get('number') != ledger.get(row['path']) or not row.get('number'):
            raise ValueError('A published announcement requires its permanent number.')
        timestamp, date_only = row.get('publishedAt'), row.get('publicationDate')
        if bool(timestamp) == bool(date_only):
            raise ValueError('Record either an announcement timestamp or a date only.')
        if timestamp and datetime.fromisoformat(timestamp).tzinfo is None:
            raise ValueError('Announcement timestamps need a timezone.')
        if date_only and date.fromisoformat(date_only).isoformat() != date_only:
            raise ValueError('Invalid announcement publication date.')


class Site(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def address_ok(self):
        if self.headers.get('Host') == f'127.0.0.1:{PORT}':
            return True
        self.send_error(403)
        return False

    def end_headers(self):
        try:
            path = urlsplit(getattr(self, "path", "")).path
        except ValueError:
            path = ""
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy', 'no-referrer')
        if TEST_MODE and not path.startswith('/admin/'):
            self.send_header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                             "script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; "
                             "frame-ancestors 'self'; font-src 'self'")
        if path.startswith('/admin/'):

            ancestors = "'self'" if TEST_MODE else "'none'"
            self.send_header('Content-Security-Policy',
                             "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                             "img-src 'self' blob: data:; frame-src 'self' blob:; "
                             f"object-src 'none'; base-uri 'none'; frame-ancestors {ancestors}; form-action 'none'")
        super().end_headers()

    def reply(self, data, kind='application/json; charset=utf-8', status=200, head=False):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if not head:
            self.wfile.write(data)

    def json(self, data, status=200):
        self.reply(json.dumps(data, ensure_ascii=False).encode(), status=status)

    def serve(self, head=False):
        if not self.address_ok():
            return
        try:
            url = urlsplit(self.path)
        except ValueError:
            self.send_error(400)
            return
        key = unquote(url.path).lstrip('/')
        if TEST_MODE and key in ('tests/browser.html', 'tests/editor-browser.html', 'tests/organization-browser.html', 'tests/phase22-browser.html', 'tests/media-picker-browser.html', 'tests/production-browser.html'):
            self.reply((ROOT / key).read_bytes(), 'text/html; charset=utf-8', head=head)
            return
        if TEST_MODE and url.query == 'baseline=1' and permitted(key) and key.endswith('.html'):
            base = run(['git', 'show', f'b5f044c:{key}'], cwd=ROOT, capture_output=True)
            if base.returncode == 0:
                self.reply(base.stdout, 'text/html; charset=utf-8', head=head)
                return
        if any(p.startswith(('.', '_')) for p in key.split('/')) or key.startswith('tests/'):

            self.send_error(404)
            return
        if key in ('local-cms/git-history', 'local-cms/git-version'):
            params = parse_qs(url.query)
            path = params.get('path', [''])[0]
            if not permitted(path) or not path.endswith('.html'):
                self.send_error(400)
                return
            if key.endswith('git-history'):
                log = run(['git', 'log', '-30', '--format=%H%x09%aI%x09%s', 'b5f044c', '--', path],
                          cwd=ROOT, capture_output=True, text=True, check=True)
                versions = [{ 'sha': sha, 'date': date, 'label': label }
                            for sha, date, label in (line.split('\t', 2) for line in log.stdout.splitlines())]
                self.json(versions)
                return
            sha = params.get('sha', [''])[0]
            if not re.fullmatch(r'[a-f0-9]{40}', sha):
                self.send_error(400)
                return
            version = run(['git', 'show', f'{sha}:{path}'], cwd=ROOT, capture_output=True)
            if version.returncode:
                self.send_error(404)
                return
            self.reply(version.stdout, 'text/plain; charset=utf-8', head=head)
            return
        if key == 'local-cms/baseline-education':

            self.reply((ROOT / 'education.html').read_bytes(), 'text/html; charset=utf-8', head=head)
            return
        if key == 'local-cms/media':
            path = parse_qs(url.query).get('path', [''])[0]
            if not image_path(path):
                self.json({'error': 'Select a valid image path.'}, 400)
                return
            with LOCK:
                self.json({'available': asset_available(path), 'references': scan_media(path)})
            return
        if key == 'local-cms/state':
            with LOCK:
                self.json({'revision': len(HISTORY), 'history': HISTORY, 'deletedMedia': deleted_assets()})
            return
        if key == 'local-cms':
            self.send_error(404)
            return
        if not key or key.endswith('/'):
            key += 'index.html'
        with LOCK:
            changed = key in FILES
            content = FILES.get(key)
        if changed:
            if content is None:
                self.send_error(404)
            else:
                self.reply(content, self.guess_type(key), head=head)
            return
        if not (ROOT / key).resolve().is_relative_to(ROOT) or not (ROOT / key).is_file():
            if not (ROOT / key).resolve().is_relative_to(ROOT) or not (ROOT / key).is_dir():
                self.send_error(404)
                return
        (super().do_HEAD if head else super().do_GET)()

    def list_directory(self, path):
        self.send_error(404)

    def do_GET(self):
        self.serve()

    def do_HEAD(self):
        self.serve(True)

    def do_POST(self):
        if not self.address_ok():
            return
        if self.path != '/local-cms/commit' or self.headers.get('Origin') != ORIGIN or self.headers.get_content_type() != 'application/json':
            self.send_error(403)
            return
        try:
            length = int(self.headers['Content-Length'])
            if not 0 < length <= 25_000_000:
                raise ValueError('Invalid request size')
            request = json.loads(self.rfile.read(length))
            files = request['files']
            if not isinstance(files, dict) or not files or not all(permitted(p) for p in files):
                raise ValueError('Invalid file paths')
            decoded = {p: (None if v is None else
                           b64decode(v['base64'], validate=True) if isinstance(v, dict) else v.encode())
                       for p, v in files.items()}
            entry = request['entry']
            if not isinstance(entry, dict) or not permitted(entry['path']):
                raise ValueError('Invalid revision')
            if any(value is not None and isinstance(value, dict) != image_path(path) for path, value in files.items()):
                raise ValueError('Image writes require binary data. Document writes require text.')
            if not all(isinstance(entry.get(key,''), str) for key in ('html',)):
                raise ValueError('Invalid article version')
            previous = entry.get('previous')
            if previous is not None and (not isinstance(previous, dict) or not isinstance(previous.get('html'), str)):
                raise ValueError('Invalid previous article version')
        except (KeyError, TypeError, ValueError, AttributeError) as error:
            self.json({'error': str(error)}, 400)
            return
        with LOCK:
            if request.get('revision') != len(HISTORY):
                self.json({'error': 'Conflict: reload the current version before publishing.'}, 409)
                return
            try:
                validate_organization(decoded)
            except (ValueError, KeyError, AttributeError, TypeError) as error:
                self.json({'error': str(error)}, 400)
                return
            rejected = []
            unavailable = set(deleted_assets())
            for path, content in decoded.items():
                if not image_path(path):
                    continue
                if content is None:
                    unavailable.add(path)
                    if not asset_available(path):
                        self.json({'error': 'This local image is already absent.'}, 409)
                        return
                    rejected.extend(scan_media(path, decoded))
                else:
                    unavailable.discard(path)
            if rejected:
                self.json({'error': 'Image is referenced and cannot be deleted.', 'references': rejected}, 409)
                return
            documents = [value for path, value in decoded.items() if path.endswith('.html')]
            documents.extend([entry.get('html'), (entry.get('previous') or {}).get('html')])
            if any(mentions_image(doc, asset) for asset in unavailable for doc in documents):
                self.json({'error': 'An article references a deleted local image. Replace or re-upload it first.'}, 409)
                return
            FILES.update(decoded)
            HISTORY.append({**entry, 'revision': len(HISTORY) + 1})
            self.json({'revision': len(HISTORY)})

if __name__ == '__main__':
    print(f'Local simulation only · {ORIGIN}/admin/', flush=True)
    ThreadingHTTPServer(('127.0.0.1', PORT), Site).serve_forever()
