"""Build the same portable VSIX/source archive without installing dependencies."""
from pathlib import Path
import argparse
import hashlib
import io
import json
import re
import sys
import zipfile
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / 'src'))
from test_paths import check_path, run_directory
RUNTIME = ('main.js', 'extension.js', 'core.js', 'backup.js', 'navigation.js', 'menu_commands.js', 'quick_actions.js',
           'library_review.js', 'writing_panel.js', 'writing_panel_client.js', 'editor_actions.json',
           'writing_tasks.py', 'writing_store.py', 'draft_engine.py',
           'library_transfer.py', 'project_transfer.py', 'writing_transfer.js',
           'pdf_viewer.js', 'pdf_viewer_client.js', 'pdf_marks.js', 'pdf_text_marks.js',
           'chktex_actions.js', 'chktex_messages.js', 'chktex_filter.py', 'inline_review.js', 'review_list_view.js', 'review_positions.js', 'review_pdf.py', 'review_translate.py', 'review_translation.js', 'tools.js',
           'setup.js', 'questions.js', 'writing.js', 'ai_setup.js', 'review_style.js', 'pdf_navigation.js', 'writing-guide.md', 'question-linking-guide.md', 'writing-presets.json',
           'paper.code-snippets', 'document_roles.py', 'document_roles.js', 'project_reset.py', 'plugin_control.js', 'terminology.py', 'terminology.js', 'source_review.py', 'review_facts.py', 'review_checkpoint.py', 'review_archive.py', 'auto_backup.py',
           'review_blocks.py', 'review_color_marks.py', 'review_excerpts.py', 'texscholar-excerpt.sty', 'review_host_client.py', 'review_host_bridge.js', 'review_host_registry.js',
           'review_host_lifetime.js', 'review_host_transaction.js', 'review_host_edit.js',
           'review.svg', 'review_math.js', 'bounded_select.js', 'agent_handoff.js', 'review_workbench.js', 'review_workbench_client.js', 'review_toolbar.js', 'review_workbench.css', 'review_atom.css', 'collaboration-guide.md', 'mcp_server.py', 'mcp_catalog.py', 'mcp_config.py', 'mcp_setup.js', 'preferences_ui.js',
           'mcp_launcher.py', 'mcp_session.py', 'mcp_runtime.py', 'mcp_clients.py', 'mcp_version.js', 'updates.js', 'update_check.py', 'ai_context.py', 'chapter_index.py', 'review_state_io.py', 'reference_context.py', 'paper_background.py', 'final_review.py', 'final_review_requirements.js')


if (ROOT / 'src' / 'writing.sqlite').is_file():
    RUNTIME += ('writing.sqlite',)


def archive_bytes(files):
    stream = io.BytesIO()
    # Store the small text resources without compressor-version differences
    # between local Python runtimes.
    with zipfile.ZipFile(stream, 'w', zipfile.ZIP_STORED) as archive:
        for name, raw in sorted(files.items()):
            # Normalize text to Git's canonical line endings; preserve binary
            # tutorial screenshots and bundled font resources byte for byte.
            if not name.endswith(('.png', '.woff2', '.sqlite')):
                raw = raw.replace(b'\r\n', b'\n')
            entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_STORED
            archive.writestr(entry, raw)
    return stream.getvalue()


def write_product(path, raw):
    if path.is_symlink() or path.is_junction():
        raise ValueError(f'Redirected artifact: {path}')
    if path.exists() and path.read_bytes() != raw:
        raise SystemExit('An artifact with different content exists; use a new version or output directory.')
    if not path.exists():
        with path.open('xb') as stream:
            stream.write(raw)
    print(path)
    print('SHA256', hashlib.sha256(raw).hexdigest())


def build(output):
    run = check_path(output)
    if not output.is_relative_to(run / 'build'):
        raise ValueError(f'Build output must be under {run / "build"}')
    metadata = json.loads((ROOT / 'package.json').read_text(encoding='utf-8'))
    identity = escape(metadata['name'])
    manifest = f'''<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
<Metadata><Identity Language="en-US" Id="{identity}" Version="{escape(metadata['version'])}" Publisher="{escape(metadata['publisher'])}"/>
<DisplayName>{escape(metadata['displayName'])}</DisplayName><Description xml:space="preserve">{escape(metadata['description'])}</Description>
<Tags>latex,paper,review</Tags><Categories>Formatters</Categories><Properties>
<Property Id="Microsoft.VisualStudio.Code.Engine" Value="{escape(metadata['engines']['vscode'])}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="{escape(','.join(metadata.get('extensionDependencies', [])))}"/>
<Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui"/>
</Properties></Metadata><Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation><Dependencies/>
<Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets></PackageManifest>'''
    content_types = '''<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="json" ContentType="application/json"/><Default Extension="js" ContentType="application/javascript"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="css" ContentType="text/css"/><Default Extension="woff2" ContentType="font/woff2"/>
<Default Extension="py" ContentType="text/x-python"/><Default Extension="md" ContentType="text/markdown"/><Default Extension="sty" ContentType="text/x-tex"/>
<Default Extension="sqlite" ContentType="application/vnd.sqlite3"/>
<Default Extension="code-snippets" ContentType="application/json"/><Default Extension="vsixmanifest" ContentType="text/xml"/>
</Types>'''
    files = {'extension/package.json': (ROOT / 'package.json').read_bytes(),
             'extension/README.md': (ROOT / 'README.md').read_bytes(),
             'extension/LICENSE': (ROOT / 'LICENSE').read_bytes(),
             '[Content_Types].xml': content_types.encode('utf-8'),
             'extension.vsixmanifest': manifest.encode('utf-8')}
    files.update({'extension/src/' + name: (ROOT / 'src' / name).read_bytes() for name in RUNTIME})
    vendor_root = ROOT / 'src' / 'vendor' / 'katex'
    vendor_names = ['katex.min.js', 'katex.min.css', 'LICENSE', 'README.md']
    font_names = re.findall(r'url\((fonts/[^)]+\.woff2)\)', (vendor_root / 'katex.min.css').read_text(encoding='utf-8'))
    if not font_names or any('..' in Path(name).parts or Path(name).is_absolute() for name in font_names):
        raise ValueError('Invalid KaTeX font references')
    vendor = {'src/vendor/katex/' + name: (vendor_root / name).read_bytes() for name in [*vendor_names, *sorted(set(font_names))]}
    vendor.update({'src/vendor/diff/' + name: (ROOT / 'src/vendor/diff' / name).read_bytes()
                   for name in ('diff.min.js', 'LICENSE', 'README.md')})
    files.update({'extension/' + name: raw for name, raw in vendor.items()})
    images = {'docs/images/' + image.name: image.read_bytes() for image in (ROOT / 'docs' / 'images').glob('*.png')}
    files.update({'extension/' + name: raw for name, raw in images.items()})
    output.mkdir(parents=True, exist_ok=True)
    write_product(output / ('texscholar-' + metadata['version'] + '.vsix'), archive_bytes(files))
    sources = {name: (ROOT / name).read_bytes() for name in ('package.json', 'README.md', 'LICENSE', 'DEVELOPMENT.md', 'AGENTS.md', '.gitignore', '.gitattributes')}
    sources.update(images)
    sources.update(vendor)
    sources.update({'src/' + name: (ROOT / 'src' / name).read_bytes() for name in RUNTIME})
    for name in ('test_root.js', 'test_paths.py', 'terminology.test.js', 'terminology_test.py', 'review_host_test_support.py', 'review_host_edit.test.js', 'review_host_registry.test.js',
                 'library_review.test.js', 'writing_tasks_test.py', 'writing_store_test.py', 'draft_engine_test.py',
                 'library_transfer_test.py', 'project_transfer_test.py', 'writing_transfer.test.js', 'writing_transfer_host.test.js',
                 'review_host_transaction.test.js', 'native_review_test.py', 'source_review_test.py', 'review_color_marks_test.py', 'mcp_test.py', 'mcp_catalog_test.py', 'review_pdf_test.py', 'review_pdf_batch_test.py', 'review_translate_test.py',
                 'document_roles_test.py', 'review_facts_test.py', 'review_excerpts_test.py', 'document_roles.test.js', 'inline_review.test.js', 'agent_handoff.test.js', 'review_workbench.test.js', 'review_math.test.js', 'setup.test.js', 'questions.test.js', 'extension.test.js',
                 'core.test.js', 'backup.test.js', 'export_groups.test.js', 'preferences_ui.test.js', 'preferences_transfer.test.js', 'menu_commands.test.js', 'quick_actions.test.js', 'navigation.test.js', 'chktex_actions.test.js', 'writing.test.js', 'pdf_navigation.test.js', 'review_list_view.test.js', 'final_review_requirements.test.js', 'final_review_test.py'):
        sources['src/' + name] = (ROOT / 'src' / name).read_bytes()
    sources['scripts/build.py'] = Path(__file__).read_bytes()
    sources['scripts/check.py'] = (ROOT / 'scripts/check.py').read_bytes()
    sources['scripts/check_test.py'] = (ROOT / 'scripts/check_test.py').read_bytes()
    sources['scripts/test-support/sitecustomize.py'] = (ROOT / 'scripts/test-support/sitecustomize.py').read_bytes()
    sources['scripts/publish_release.py'] = (ROOT / 'scripts/publish_release.py').read_bytes()
    sources['scripts/publish_release_test.py'] = (ROOT / 'scripts/publish_release_test.py').read_bytes()
    sources['.github/workflows/release.yml'] = (ROOT / '.github/workflows/release.yml').read_bytes()
    write_product(output / ('texscholar-' + metadata['version'] + '-source.zip'), archive_bytes(sources))
    names = ['texscholar-' + metadata['version'] + suffix for suffix in ('.vsix', '-source.zip')]
    checksums = ''.join(hashlib.sha256((output / name).read_bytes()).hexdigest() + '  ' + name + '\n' for name in names)
    write_product(output / 'SHA256SUMS.txt', checksums.encode('utf-8'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    dest = parser.add_mutually_exclusive_group()
    dest.add_argument('--output', type=Path)
    dest.add_argument('--run-id')
    args = parser.parse_args()
    try:
        build(args.output or run_directory(args.run_id) / 'build')
    except ValueError as error:
        parser.error(str(error))
