"""Arma dist/ para Firebase Hosting: el shell del SGX Studio + los tres estudios como módulos.

    python3 tools/build.py            # usa los repos hermanos ../sgx360studioapp y ../sgxcontentstudio

- 360:     sgx360studioapp/studio (build_standalone.py en una copia temporal: no toca ese repo)
- Content: sgxcontentstudio/dist (tal cual)
- FOOH:    vendor/fooh (la página del artifact FOOH Lab) + packs compartidos con el 360

A cada módulo se le inyecta /runtime.js como primer script: le da window.claude.use(...) servido por Firebase.
Los módulos no se editan. Variables: SGX360_APP, SGX_CONTENT_STUDIO para otras rutas.
"""
import os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.dirname(ROOT)
APP360 = os.environ.get('SGX360_APP', os.path.join(WS, 'sgx360studioapp'))
CONTENT = os.environ.get('SGX_CONTENT_STUDIO', os.path.join(WS, 'sgxcontentstudio'))
DIST = os.path.join(ROOT, 'dist')
MOD = os.path.join(DIST, 'modules')


def inject(html_path, module):
    html = open(html_path, encoding='utf-8').read()
    tag = f'<script src="/runtime.js" data-module="{module}"></script>'
    if tag in html:
        return
    m = re.search(r'<head[^>]*>', html, re.I)
    if not m:
        sys.exit(f'{html_path}: no tiene <head>')
    html = html[:m.end()] + tag + html[m.end():]
    open(html_path, 'w', encoding='utf-8').write(html)


def build_360(tmp):
    src = os.path.join(APP360, 'studio')
    if not os.path.isdir(src):
        sys.exit(f'No encuentro {src}: clona sgx360studioapp al lado de este repo o define SGX360_APP')
    work = os.path.join(tmp, 'studio')
    shutil.copytree(src, work, ignore=shutil.ignore_patterns('.git', 'node_modules', '__pycache__'))
    subprocess.check_call([sys.executable, os.path.join(work, 'tools', 'build_standalone.py')], cwd=work)
    out = os.path.join(MOD, 'sgx360')
    shutil.copytree(os.path.join(work, 'docs'), out, ignore=shutil.ignore_patterns('SPEC.md', '.nojekyll'))
    inject(os.path.join(out, 'index.html'), 'sgx360')
    return os.path.join(out, 'packs')


def build_content():
    src = os.path.join(CONTENT, 'dist')
    if not os.path.isfile(os.path.join(src, 'index.html')):
        sys.exit(f'No encuentro {src}/index.html: clona sgxcontentstudio al lado de este repo o define SGX_CONTENT_STUDIO')
    out = os.path.join(MOD, 'content')
    shutil.copytree(src, out)
    inject(os.path.join(out, 'index.html'), 'content')


def build_fooh(packs360):
    src = os.path.join(ROOT, 'vendor', 'fooh')
    out = os.path.join(MOD, 'fooh')
    shutil.copytree(src, out)
    # el FOOH usa los mismos modelos de personas y los mismos GLB de marca que el 360 (verificado por sha256)
    shutil.copytree(os.path.join(packs360, 'ml', 'people'), os.path.join(out, 'packs', 'ml', 'people'))
    shutil.copytree(os.path.join(packs360, 'sgx'), os.path.join(out, 'packs', 'sgx'))
    inject(os.path.join(out, 'index.html'), 'fooh')


def main():
    shutil.rmtree(DIST, ignore_errors=True)
    shutil.copytree(os.path.join(ROOT, 'app'), DIST)
    os.makedirs(MOD, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        packs360 = build_360(tmp)
        build_content()
        build_fooh(packs360)
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(DIST) for f in fs)
    print(f'dist/ listo · {size / 1e6:.1f} MB')


if __name__ == '__main__':
    main()
