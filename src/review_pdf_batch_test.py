"""Focused coordination checks for independently published PDF targets."""
import contextlib
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch

import review_pdf


class BatchPDF(unittest.TestCase):
    def test_only_focused_review_prepares_siblings_and_keeps_the_snapshot_and_other_choices(self):
        root = Path(tempfile.mkdtemp(prefix='pdf-pair-', dir=os.environ['LOCAL_LATEX_TEST_ROOT']))
        document = root / 'paper.tex'
        document.write_text('example', encoding='utf-8')
        jobs = [{'document':str(document), 'id':'34', 'version':'v1', 'source_only':source} for source in (False,True)]
        choices = {'34':{'version':'v1','option':'B'},'9':{'version':'v2','option':'C'}}
        running = threading.Barrier(3)
        shared, seen = [], []
        def build(repo,state,doc,item,version,git,latexdiff,latexmk,**kwargs):
            files = kwargs['frozen_files']()
            shared.append(files)
            if 'warm' in kwargs:
                selected = kwargs['choices']
                seen.append(selected)
                running.wait()
                if selected['34']['option']=='C':
                    raise ValueError('isolated error')
                return {'output':'cached','reused_pdf':False}
            if kwargs['source_only']:
                self.assertIsNone(kwargs['prepare'])
            else:
                kwargs['prepare'].start([{'label':key} for key in 'ABC'],'B',choices,repo,state,doc,item,
                                         version,git,latexdiff,latexmk,None,None,files,kwargs['publish_lock'])
                running.wait()
            return {'pdf':str(doc)}
        with contextlib.ExitStack() as stack, patch.object(review_pdf,'preview',build):
            preparation=review_pdf.ParallelOptions('34',stack,threading.Event())
            rows=review_pdf.preview_batch(root,'state',jobs,'git','latexdiff','latexmk',choices=choices,overlay=True,prepare=preparation)
            self.assertTrue(all('result' in row for row in rows))
            variants=preparation.finish()
        self.assertEqual({row['34']['option'] for row in seen},{'A','C'})
        self.assertTrue(all(row['9']==choices['9'] for row in seen))
        self.assertTrue(all(row is shared[0] for row in shared))
        self.assertEqual(choices['34']['option'],'B')
        self.assertEqual(variants[0]['output'],'cached')
        self.assertEqual(variants[1]['error'],'isolated error')

    def test_one_batch_shares_one_frozen_asset_snapshot(self):
        root = Path(tempfile.mkdtemp(prefix='pdf-snapshot-', dir=os.environ['LOCAL_LATEX_TEST_ROOT']))
        for name in ('paper.tex','reply.tex'):
            (root/name).write_text('fictional '+name, encoding='utf-8')
        jobs = [{'document':str(root/name), 'source_only':source} for name in ('paper.tex','reply.tex') for source in (False,True)]
        gate, snapshots, reads = threading.Barrier(4), [], []
        original = review_pdf.read_snapshot_bytes
        def read(file):
            if file.parent == root and file.suffix == '.tex': reads.append(file.name)
            return original(file)
        def preview(_repo, _state, document, *args, **kwargs):
            provider=kwargs.get('frozen_files')
            snapshots.append(provider() if provider else None)
            gate.wait()
            return {'pdf':document, 'source_only':kwargs['source_only']}
        with patch.object(review_pdf, 'read_snapshot_bytes', read), patch.object(review_pdf, 'preview', preview), \
                patch.object(review_pdf, 'prune_build_cache', lambda *args: []):
            result=review_pdf.preview_batch(root, 'state', jobs, 'git', 'latexdiff', 'latexmk')
        self.assertTrue(all('result' in row for row in result))
        self.assertEqual(sorted(reads), ['paper.tex','reply.tex'])
        self.assertTrue(all(value is snapshots[0] for value in snapshots))
        with self.assertRaises(TypeError): snapshots[0][Path('paper.tex')] = b'changed'

    def test_snapshot_error_is_reported_for_each_target(self):
        root = Path(tempfile.mkdtemp(prefix='pdf-snapshot-error-', dir=os.environ['LOCAL_LATEX_TEST_ROOT']))
        (root/'paper.tex').write_text('fictional',encoding='utf-8')
        jobs=[{'document':str(root/'paper.tex'),'source_only':source} for source in (False,True)]
        calls=[]
        def capture(_repo):
            calls.append(1)
            raise ValueError('fixture asset path rejected')
        def preview(*args, **kwargs):
            kwargs['frozen_files']()
        with patch.object(review_pdf,'snapshot_assets',capture), patch.object(review_pdf,'preview',preview):
            rows=review_pdf.preview_batch(root,'state',jobs,'git','latexdiff','latexmk')
        self.assertEqual(calls,[1])
        self.assertTrue(all('fixture asset path rejected' in row.get('error','') for row in rows))

    def test_one_locked_document_does_not_block_the_other(self):
        root = Path(tempfile.mkdtemp(prefix='pdf-batch-', dir=os.environ['LOCAL_LATEX_TEST_ROOT']))
        for folder in ('one', 'two'):
            (root / folder).mkdir()
            (root / folder / 'main.tex').write_text('fixture', encoding='utf-8')
        jobs = [{'document':str(root / folder / 'main.tex'), 'source_only':source}
                for folder in ('one', 'two') for source in (False, True)]

        @contextlib.contextmanager
        def lock(parent):
            if parent.is_relative_to(root / 'one'):
                raise ValueError('fixture lock held')
            yield

        def preview(_repo, _state, document, *args, **kwargs):
            return {'pdf':document, 'source_only':kwargs['source_only']}

        with patch.object(review_pdf, 'writer_lock_at', lock), patch.object(review_pdf, 'preview', preview), \
                patch.object(review_pdf, 'prune_build_cache', lambda *args: []):
            result = review_pdf.preview_batch(root, 'state', jobs, 'git', 'latexdiff', 'latexmk')
        self.assertEqual([bool(row.get('error')) for row in result], [True, True, False, False])
        self.assertTrue(all('fixture lock held' in row['error'] for row in result[:2]))
        self.assertEqual([row['result']['source_only'] for row in result[2:]], [False, True])


if __name__ == '__main__':
    unittest.main()
