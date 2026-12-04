"""Focused coordination checks for independently published PDF targets."""
import contextlib
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import review_pdf


class BatchPDF(unittest.TestCase):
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
