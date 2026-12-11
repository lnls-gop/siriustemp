"""SiriusTemp identity and backward-compatible deployment contracts."""
from pathlib import Path
import ast
import base64
from html.parser import HTMLParser
import struct
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


def test_version_and_branding():
    version = (ROOT / 'VERSION').read_text().strip()
    assignments = {node.targets[0].id: node.value.value
                   for node in ast.parse((ROOT / 'server.py').read_text()).body
                   if isinstance(node, ast.Assign) and len(node.targets) == 1
                   and isinstance(node.targets[0], ast.Name) and isinstance(node.value, ast.Constant)}
    assert version == assignments['APP_VERSION'] == '1.1'
    assert assignments['APP_TITLE'] == 'SiriusTemp'
    assert f'__version__ = "{version}"' in (ROOT / 'temperature_dashboard/__init__.py').read_text()
    assert f'/{version}"' in (ROOT / 'temperature_dashboard/archiver_status.py').read_text()
    template = (ROOT / 'templates/index.html').read_text()
    assert '<title>{{ title }}</title>' in template
    assert 'content="SiriusTemp"' in template
    for name in ('siriustemp.svg', 'siriustemp-favicon.svg'):
        assert ET.parse(ROOT / 'static/img' / name).getroot().attrib['viewBox'] == '0 0 100 100'
    assert struct.unpack('<HHH', (ROOT / 'static/img/siriustemp-favicon.ico').read_bytes()[:6]) == (0, 1, 5)


def test_identity_keeps_runtime_and_storage_contracts():
    js = (ROOT / 'static/js/app.js').read_text()
    assert 'Sirius<span>Temp</span>' in js
    assert 'logo_lnls.png' not in js and 'OPA Group' in js
    assert 'siriustemp-lnls-logo' not in js
    assert (ROOT / 'static/img/logo_lnls.png').is_file()
    assert 'sirius.temperature_dashboard.screen_rotation' in js
    assert 'sirius.temperature_dashboard.view_state' in js
    compose = (ROOT / 'compose.yaml').read_text()
    for text in ('name: siriustemp', 'image: siriustemp:1.1', 'network_mode: host',
                 './runtime:/app/runtime', '/app/runtime/settings.json', '/app/runtime/temperature_events.csv',
                 '/app/runtime/alarm_audio', 'TEMP_DASH_PORT: "8050"'):
        assert text in compose


def test_favicon_inline_matches_original():
    class IconParser(HTMLParser):
        def __init__(self):
            super().__init__()
            self.icons = []
        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            if tag == 'link' and 'icon' in attrs.get('rel', '').lower().split():
                self.icons.append(attrs)

    parser = IconParser()
    parser.feed((ROOT / 'templates/index.html').read_text())
    assert len(parser.icons) == 1
    icon = parser.icons[0]
    assert icon['type'] == 'image/svg+xml'
    assert icon['sizes'] == 'any'
    prefix = 'data:image/svg+xml;base64,'
    assert icon['href'].startswith(prefix)
    assert base64.b64decode(icon['href'][len(prefix):], validate=True) == (ROOT / 'static/img/siriustemp-favicon.svg').read_bytes()
