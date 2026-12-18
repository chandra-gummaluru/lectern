"""HTML pages: the splash screen and the app share one page, at /. And what the page needs to know."""
import os
import re

from flask import Blueprint, jsonify, render_template, send_from_directory

from . import mailer
from .auth import pages_base
from .core import app_url
from .paths import BASE_PATH, STATIC_DIR

pages_bp = Blueprint('pages', __name__)


_IMPORT = re.compile(r"""(?:^|\n)\s*import\s[^;]*?from\s*["']\./([\w.-]+\.js)["']|(?:^|\n)\s*import\s*["']\./([\w.-]+\.js)["']""")
_modules = {}


def app_modules(entry='lectern.js'):
    """Every script lectern.js imports, directly or not. The page asks for them all at once
    (<link rel="modulepreload">) instead of finding them one level of imports at a time, which took
    several round trips before anything could draw. Worked out again whenever a script changes."""
    js = os.path.join(STATIC_DIR, 'js')
    try:
        stamp = max(e.stat().st_mtime_ns for e in os.scandir(js) if e.name.endswith('.js'))
    except (OSError, ValueError):
        return []
    if _modules.get('stamp') == stamp:
        return _modules['list']
    seen, todo = [], [entry]
    while todo:
        name = todo.pop()
        if name in seen:
            continue
        seen.append(name)
        try:
            with open(os.path.join(js, name), encoding='utf-8') as f:
                src = f.read()
        except OSError:
            continue
        todo.extend(a or b for a, b in _IMPORT.findall(src))
    _modules.update(stamp=stamp, list=sorted(seen[1:]))
    return _modules['list']


@pages_bp.route('/')
def index():
    # Institution label under the wordmark, and the splash's "Learn more" link.
    # Override per deployment with environment variables.
    return render_template(
        'index.html',
        institution=os.environ.get('LECTERN_INSTITUTION', 'University of Toronto'),
        learn_more=os.environ.get('LECTERN_LEARN_MORE', ''),
        modules=app_modules(),
    )


@pages_bp.get('/api/config')
def config():
    """Public settings: where the app and the published pages live, and whether email goes out."""
    return jsonify(app_url=app_url(), pages=pages_base(), email=mailer.configured(),
                   institution=os.environ.get('LECTERN_INSTITUTION', 'University of Toronto'))


@pages_bp.route('/manifest.json')
def manifest():
    return send_from_directory(BASE_PATH, 'manifest.json', mimetype='application/manifest+json')
