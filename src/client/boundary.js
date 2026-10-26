// The page came up blank once: the component threw during render, the host's error
// boundary caught it, and nothing said why. This boundary shows the failure in the
// panel and reports it to the host, so the next one is visible without DevTools.

import { Component, createElement as h } from 'react';
import { reportClient } from './api.js';

export class PageBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    this.setState({ info });
    try {
      reportClient({
        ok: false,
        mounted: [],
        failed: [
          {
            slot: 'page-render',
            kind: 'render',
            message: String(error?.message ?? error),
            stack: String(error?.stack ?? '').slice(0, 400)
          }
        ],
        context: Object.keys(this.props.ctx ?? {})
      });
    } catch {
      // A failing beacon must not fail the boundary.
    }
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return h(
      'div',
      { className: 'da-page da-page--error', role: 'alert' },
      h('h2', { className: 'da-title' }, 'dsh-assistants: page failed'),
      // The message first: a stack alone leaves the reader guessing at the cause.
      h('p', { className: 'da-error' }, String(this.state.error?.message ?? this.state.error)),
      h('pre', { className: 'da-trace' }, String(this.state.error?.stack ?? this.state.error)),
      this.state.info?.componentStack
        ? h('pre', { className: 'da-trace da-trace--component' }, String(this.state.info.componentStack).slice(0, 2000))
        : null
    );
  }
}
