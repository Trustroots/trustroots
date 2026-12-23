import { useLocation, useNavigate } from '@tanstack/react-router';
import { useLayoutEffect, useState, type MouseEvent } from 'react';
import {
  getProfileViewTab,
  type ProfileViewTab,
} from '../utils/profile-routes';

type Layout = 'mobile' | 'desktop';

function sectionTop(layout: Layout) {
  if (layout === 'mobile') {
    const bar = document.querySelector('.navbar-fixed-top-below');
    return (bar?.getBoundingClientRect().bottom ?? 0) + 16;
  }
  // The row may not be sticky yet when a link is first selected.
  const header = document.getElementById('tr-header');
  const links = document.querySelector('.profile-tabs');
  return (
    (header?.getBoundingClientRect().bottom ?? 0) +
    (links?.getBoundingClientRect().height ?? 0) +
    12
  );
}

function align(layout: Layout, key: ProfileViewTab, hash: string) {
  if (key === 'overview' || (layout === 'desktop' && key === 'about')) {
    if (layout === 'mobile' || window.scrollY) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    return;
  }
  // On phones both links target the same section at the end of the profile.
  const sectionKey =
    layout === 'mobile' && key === 'experiences' ? 'contacts' : key;
  const section = document.getElementById(`profile-section-${sectionKey}`);
  if (!section) return;
  const entry = key === 'experiences' && hash && document.getElementById(hash);
  const target = entry && section.contains(entry) ? entry : section;
  const top = target.getBoundingClientRect().top - sectionTop(layout);
  if (Math.abs(top) > 1) window.scrollBy({ top, behavior: 'instant' });
}

export default function useProfileSections(
  username: string,
  layout: Layout,
  enabled: boolean,
) {
  const navigate = useNavigate();
  const pathname = useLocation({ select: location => location.pathname });
  const hash = useLocation({ select: location => location.hash });
  const requested = getProfileViewTab(pathname, username);
  const [active, setActive] = useState(requested);

  useLayoutEffect(() => {
    setActive(requested);
    if (!enabled) return;
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>('[id^="profile-section-"]'),
    ).reverse();

    function track() {
      const top = sectionTop(layout) + 2;
      const current = sections.find(
        section =>
          section.isConnected && section.getBoundingClientRect().top <= top,
      );
      const fallback = layout === 'desktop' ? 'about' : 'overview';
      setActive(
        current
          ? (current.id.slice('profile-section-'.length) as ProfileViewTab)
          : fallback,
      );
    }

    function position() {
      align(layout, requested, hash);
    }
    position();
    window.addEventListener('scroll', track, { passive: true });

    // A delayed offer or experience can shift a deep link. Stop correcting
    // as soon as the reader takes control, including via the keyboard.
    const observer =
      ((layout === 'desktop' && requested !== 'about') ||
        requested === 'experiences' ||
        requested === 'contacts') &&
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(position)
        : null;
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    function release() {
      observer?.disconnect();
      for (const name of inputs) window.removeEventListener(name, release);
    }
    if (observer) {
      for (const section of sections) observer.observe(section);
      // The final section has a minimum height, so a single late card can
      // appear without resizing its section. Observe the content as well.
      const elements = document.querySelectorAll(
        '#tr-header, .profile-tabs, .navbar-fixed-top-below, [data-profile-experiences]',
      );
      for (const element of elements) observer.observe(element);
      for (const name of inputs) {
        window.addEventListener(name, release, { passive: true });
      }
    }
    return () => {
      release();
      window.removeEventListener('scroll', track);
    };
  }, [enabled, layout, requested, username, hash]);

  function select(event: MouseEvent<HTMLAnchorElement>, key: ProfileViewTab) {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    setActive(key);
    if (!enabled) return;
    event.preventDefault();
    const to = event.currentTarget.pathname;
    const nextHash = event.currentTarget.hash.slice(1);
    if (pathname === to && hash === nextHash) align(layout, key, nextHash);
    if (pathname !== to || hash !== nextHash) {
      void navigate({ to, hash: nextHash, replace: true, resetScroll: false });
    }
  }

  return { active, select };
}
