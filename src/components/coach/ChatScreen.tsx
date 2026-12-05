import { useEffect, useState } from 'react';

interface Viewport {
  height: number | null;
  top: number;
  keyboardOpen: boolean;
}

/** The keyboard is up when the visible area is this much shorter than the window. */
const KEYBOARD_MIN_PX = 120;

function readViewport(): Viewport {
  const vv = window.visualViewport;
  if (!vv) return { height: null, top: 0, keyboardOpen: false };
  return {
    height: Math.round(vv.height),
    top: Math.round(vv.offsetTop),
    keyboardOpen: window.innerHeight - vv.height > KEYBOARD_MIN_PX,
  };
}

/**
 * Full-height chat layout that follows the *visible* viewport. On iOS the
 * on-screen keyboard doesn't shrink the layout viewport, it just covers the
 * bottom of the page and scrolls the window, which left the composer floating
 * well above the keys. Sizing the screen to `visualViewport` keeps the
 * composer sitting right on the keyboard, and drops the home-bar inset while
 * the keyboard covers it.
 */
function ChatScreen({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [viewport, setViewport] = useState<Viewport>(() => (typeof window === 'undefined' ? { height: null, top: 0, keyboardOpen: false } : readViewport()));

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setViewport(readViewport());
      // iOS scrolls the window to reveal the focused field; keep the page pinned.
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('focusin', update);
    window.addEventListener('focusout', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('focusin', update);
      window.removeEventListener('focusout', update);
    };
  }, []);

  const style = viewport.height ? { height: `${viewport.height}px`, top: `${viewport.top}px` } : undefined;
  return (
    <div className={`ob-screen${viewport.keyboardOpen ? ' ob-screen--keyboard' : ''}`} style={style}>
      {children}
    </div>
  );
}

export default ChatScreen;
