// Sidebar icon: two overlapping persons (an assistant and the person it talks to).
// Drawn inline, no assets, no network.

import { createElement as h } from 'react';

export function AssistantsPanelIcon() {
  return h(
    'svg',
    { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
    h('circle', { cx: 9, cy: 8, r: 3.2 }),
    h('path', { d: 'M3.2 19.6c0-3 2.6-5.4 5.8-5.4s5.8 2.4 5.8 5.4' }),
    h('circle', { cx: 17.2, cy: 10.2, r: 2.4 }),
    h('path', { d: 'M15.4 15.2c2.6.2 4.6 2.2 4.6 4.4' })
  );
}

export default AssistantsPanelIcon;
