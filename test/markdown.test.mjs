import test from 'node:test';
import assert from 'node:assert/strict';

import { demoteHeadings } from '../lib/markdown.mjs';

test('demoteHeadings raises headings and preserves fenced code', () => {
  const source = '# one\n## two\n```md\n# keep inside fence\n## keep too\n```\n### three';
  assert.equal(
    demoteHeadings(source),
    '## one\n### two\n```md\n# keep inside fence\n## keep too\n```\n#### three'
  );
});
