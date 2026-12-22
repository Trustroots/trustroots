import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import useProfileSections from '@/modules/users/client/hooks/use-profile-sections';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);

function Desktop() {
  const { active, select } = useProfileSections('alex', 'desktop', true);
  return (
    <>
      <header id="tr-header" />
      <nav className="profile-tabs">
        <a
          href="/profile/alex"
          aria-current={active === 'about' ? 'location' : undefined}
          onClick={event => select(event, 'about')}
        >
          About
        </a>
        <a
          href="/profile/alex/experiences"
          aria-current={active === 'experiences' ? 'location' : undefined}
          onClick={event => select(event, 'experiences')}
        >
          Experiences
        </a>
      </nav>
      <section id="profile-section-about" />
      <section id="profile-section-experiences">
        <div data-profile-experiences="" />
      </section>
    </>
  );
}

describe('desktop profile section positions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    window.history.replaceState({}, '', '/');
  });

  it('aligns a late entry until the reader takes over', () => {
    const scroll = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const reset = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const disconnect = vi.fn();
    const observe = vi.fn();
    let resize!: () => void;
    class Observer {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = observe;
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', Observer);
    let offset = 0;
    const position = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    position.mockImplementation(function (this: HTMLElement) {
      if (this.id === 'tr-header') return new DOMRect(0, 0, 900, 50);
      if (this.id === 'entry') return new DOMRect(0, 275, 900, 100);
      if (this.className === 'profile-tabs') {
        return new DOMRect(0, 50, 900, 38);
      }
      const top = this.id === 'profile-section-about' ? 200 : 900;
      return new DOMRect(0, top - offset, 900, 300);
    });
    window.history.replaceState({}, '', '/profile/alex/experiences#entry');
    const { container } = render(<Desktop />);
    const content = container.querySelector('[data-profile-experiences]')!;
    expect(observe).toHaveBeenCalledWith(content);
    expect(scroll).toHaveBeenCalledWith({ top: 800, behavior: 'instant' });
    const entry = document.createElement('article');
    entry.id = 'entry';
    content.append(entry);
    act(() => resize());
    expect(scroll).toHaveBeenLastCalledWith({ top: 175, behavior: 'instant' });

    const about = screen.getByRole('link', { name: 'About' });
    const last = screen.getByRole('link', { name: 'Experiences' });
    fireEvent.wheel(window);
    expect(disconnect).toHaveBeenCalled();
    fireEvent.scroll(window);
    expect(about).toHaveAttribute('aria-current', 'location');
    expect(window.location.hash).toBe('#entry');
    fireEvent.click(last);
    expect(window.location.hash).toBe('');
    expect(last).toHaveAttribute('aria-current', 'location');
    offset = 800;
    fireEvent.scroll(window);
    scroll.mockClear();
    fireEvent.click(last);
    expect(scroll).not.toHaveBeenCalled();
    vi.stubGlobal('scrollY', offset);
    fireEvent.click(about);
    expect(reset).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
  });
});
