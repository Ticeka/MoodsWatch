import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/features/auth/contexts/AuthContext';

const PUBLIC_ROUTES = ['/', '/discover', '/battle', '/watchlist'];
const AUTHENTICATED_ROUTES = [...PUBLIC_ROUTES, '/profile'];

function acceptsSwipe(target, boundary) {
  if (!(target instanceof Element)) return false;
  if (target.closest('button, input, textarea, select, label, summary, [contenteditable], [role="slider"], [data-swipe-nav-ignore]')) {
    return false;
  }
  for (let node = target; node && node !== boundary; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 8 && /^(auto|scroll)$/.test(window.getComputedStyle(node).overflowX)) {
      return false;
    }
  }
  return true;
}

export function useMobileSwipeNavigation(mainRef) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const routes = user ? AUTHENTICATED_ROUTES : PUBLIC_ROUTES;

  useEffect(() => {
    const main = mainRef.current;
    const currentIndex = routes.indexOf(pathname);
    if (!main || currentIndex < 0) return undefined;

    const mobileViewport = window.matchMedia('(max-width: 767px)');
    let start = null;

    const reset = () => { start = null; };
    const handleTouchStart = (event) => {
      reset();
      if (!mobileViewport.matches || event.touches.length !== 1 || !acceptsSwipe(event.target, main)) return;
      const { clientX, clientY, identifier } = event.touches[0];
      start = { clientX, clientY, identifier, scrollY: window.scrollY };
    };
    const handleTouchEnd = (event) => {
      const origin = start;
      reset();
      if (!origin || !mobileViewport.matches || event.touches.length > 0) return;
      const touch = event.changedTouches[0];
      if (touch?.identifier !== origin.identifier || Math.abs(window.scrollY - origin.scrollY) > 12) return;

      const dx = touch.clientX - origin.clientX;
      const dy = touch.clientY - origin.clientY;
      const threshold = Math.min(window.innerWidth * 0.22, 100);
      if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
      const nextRoute = routes[currentIndex + (dx < 0 ? 1 : -1)];
      if (nextRoute) navigate(nextRoute);
    };

    main.addEventListener('touchstart', handleTouchStart, { passive: true });
    main.addEventListener('touchend', handleTouchEnd, { passive: true });
    main.addEventListener('touchcancel', reset, { passive: true });
    return () => {
      main.removeEventListener('touchstart', handleTouchStart);
      main.removeEventListener('touchend', handleTouchEnd);
      main.removeEventListener('touchcancel', reset);
    };
  }, [mainRef, navigate, pathname, routes]);
}
