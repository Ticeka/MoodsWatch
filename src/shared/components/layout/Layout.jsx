import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router-dom';
import { useLanguage } from '@/shared/contexts/LanguageContext';
import { Header, Footer } from '@/shared/components/layout/Header';
import { CoffeeSupportModal } from '@/shared/components/layout/CoffeeSupportModal';
import { RouteScrollRestoration } from '@/shared/components/layout/RouteScrollRestoration';
import { useMobileSwipeNavigation } from '@/shared/components/layout/useMobileSwipeNavigation';
import {
  SUPPORT_MODAL_OPEN_EVENT,
  SUPPORT_STRIPE_COFFEE_URL,
  isSuppressedToday,
  suppressToday,
} from '@/shared/config/support';
import { useDonateConfig } from '@/shared/hooks/useDonateConfig';
import { useSupportConfig } from '@/shared/hooks/useSupportConfig';
import './Layout.css';

const CommandPaletteLauncher = lazy(() => import('@/shared/components/ui/CommandPaletteLauncher').then((module) => ({
  default: module.CommandPaletteLauncher,
})));
const DonateModal = lazy(() => import('@/features/donate/components/DonateModal').then((module) => ({
  default: module.DonateModal,
})));

export function Layout() {
  const { pick } = useLanguage();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
  const [dismissToday, setDismissToday] = useState(false);
  const location = useLocation();
  const navigationType = useNavigationType();
  const mainRef = useRef(null);
  const supportConfig = useSupportConfig();
  const donateConfig = useDonateConfig();
  useMobileSwipeNavigation(mainRef);

  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const openDonate = useCallback(() => {
    if (donateConfig.enabled) {
      setDonateOpen(true);
    }
  }, [donateConfig.enabled]);
  const closeDonate = useCallback(() => setDonateOpen(false), []);

  // Bind Cmd/Ctrl+K globally
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        const tag = document.activeElement?.tagName?.toLowerCase();
        // Don't hijack if focus is on an input/textarea (let browser handle)
        if (tag === 'textarea') return;
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  const shouldSuppressSupportPrompt = useMemo(() => {
    const pathname = location.pathname || '';
    return pathname.startsWith('/admin');
  }, [location.pathname]);

  useEffect(() => {
    if (typeof window === 'undefined' || shouldSuppressSupportPrompt || supportModalOpen || !supportConfig.enabled || isSuppressedToday()) {
      return undefined;
    }

    const timerId = window.setTimeout(() => {
      setSupportModalOpen(true);
    }, supportConfig.modalDelayMs);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [shouldSuppressSupportPrompt, supportConfig.enabled, supportConfig.modalDelayMs, supportModalOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const handleOpenRequest = () => {
      setSupportModalOpen(true);
    };

    window.addEventListener(SUPPORT_MODAL_OPEN_EVENT, handleOpenRequest);
    return () => {
      window.removeEventListener(SUPPORT_MODAL_OPEN_EVENT, handleOpenRequest);
    };
  }, []);

  const closeSupportModal = useCallback(() => {
    if (dismissToday) {
      suppressToday();
      setDismissToday(false);
    }
    setSupportModalOpen(false);
  }, [dismissToday]);

  const handleSupportCoffee = useCallback(() => {
    if (!SUPPORT_STRIPE_COFFEE_URL) {
      return;
    }

    window.open(SUPPORT_STRIPE_COFFEE_URL, '_blank', 'noopener,noreferrer');
    setSupportModalOpen(false);
  }, []);

  const handleOpenPromptPay = useCallback(() => {
    setSupportModalOpen(false);
    setDonateOpen(true);
  }, []);

  return (
    <div className="app-wrapper">
      <RouteScrollRestoration location={location} navigationType={navigationType} />
      <Header
        onOpenCommandPalette={openPalette}
        onOpenDonate={donateConfig.enabled ? openDonate : undefined}
      />
      <main ref={mainRef} className="main-content">
        <Outlet />
      </main>
      <Footer onOpenDonate={donateConfig.enabled ? openDonate : undefined} />
      {paletteOpen ? (
        <Suspense fallback={null}>
          <CommandPaletteLauncher isOpen={paletteOpen} onClose={closePalette} />
        </Suspense>
      ) : null}
      <CoffeeSupportModal
        pick={pick}
        open={supportModalOpen}
        onClose={closeSupportModal}
        onSupport={handleSupportCoffee}
        onPromptPay={handleOpenPromptPay}
        config={supportConfig}
        donateEnabled={donateConfig.enabled}
        dismissToday={dismissToday}
        onDismissTodayChange={setDismissToday}
      />
      {donateConfig.enabled && donateOpen ? (
        <Suspense fallback={null}>
          <DonateModal open onClose={closeDonate} config={donateConfig} />
        </Suspense>
      ) : null}
    </div>
  );
}
