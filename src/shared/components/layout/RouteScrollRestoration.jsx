import { Component } from 'react';

const cancelEvents = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

export class RouteScrollRestoration extends Component {
  positions = new Map();
  pendingPosition = null;
  resizeObserver = null;

  componentDidMount() {
    this.previousScrollRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
  }

  getSnapshotBeforeUpdate(previousProps) {
    if (previousProps.location.key === this.props.location.key) return null;

    // Capture before the outgoing content is removed and the browser clamps its scroll.
    return this.pendingPosition ?? window.scrollY;
  }

  componentDidUpdate({ location: previousLocation }, _previousState, previousPosition) {
    if (previousPosition === null) return;

    window.history.scrollRestoration = 'manual';
    this.cancelRestoration();
    const { location, navigationType } = this.props;
    if (navigationType === 'REPLACE') {
      this.positions.delete(previousLocation.key);
    } else {
      this.positions.set(previousLocation.key, previousPosition);
    }

    const savedPosition = navigationType === 'POP' ? this.positions.get(location.key) : undefined;
    if (savedPosition !== undefined) {
      this.restore(savedPosition);
    } else if (previousLocation.pathname !== location.pathname) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }

  componentWillUnmount() {
    this.cancelRestoration();
    window.history.scrollRestoration = this.previousScrollRestoration;
  }

  cancelRestoration = () => {
    this.pendingPosition = null;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.retryRestoration);
    for (const event of cancelEvents) {
      window.removeEventListener(event, this.cancelRestoration, true);
    }
  };

  retryRestoration = () => {
    const scrollingElement = document.scrollingElement;
    const top = this.pendingPosition;
    if (top === null || scrollingElement.scrollHeight - scrollingElement.clientHeight < top - 1) return;

    this.cancelRestoration();
    window.scrollTo({ top, left: 0, behavior: 'instant' });
  };

  restore(top) {
    window.scrollTo({ top, left: 0, behavior: 'instant' });
    if (Math.abs(window.scrollY - top) < 1) return;

    // A loading screen may be shorter than the route it will replace.
    this.pendingPosition = top;
    this.resizeObserver = new ResizeObserver(this.retryRestoration);
    this.resizeObserver.observe(document.body);
    window.addEventListener('resize', this.retryRestoration);
    for (const event of cancelEvents) {
      window.addEventListener(event, this.cancelRestoration, { capture: true, passive: true });
    }
  }

  render() {
    return null;
  }
}
