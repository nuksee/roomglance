import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

type Page = 'use' | 'fix' | 'privacy' | 'about';

const TITLES: Record<Page, string> = {
  use: 'How to use the app',
  fix: 'Fix a problem',
  privacy: 'Privacy',
  about: `About ${__APP_NAME__}`,
};
const PAGES = Object.keys(TITLES) as Page[];

function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const TEXT: Record<Page, ReactNode> = {
  use: (
    <>
      <Topic title="Sign in">
        <p>Use the email and password of your Blink account. Blink then sends you a verification code to type in.</p>
      </Topic>
      <Topic title="Try the demo">
        <p>
          “Try the demo” on the sign-in page shows made-up cameras with generated pictures, so you can look around
          without a Blink account. Nothing in it is real or live.
        </p>
      </Topic>
      <Topic title="Watch a camera">
        <p>Choose a camera in the list. It can take several seconds to connect.</p>
        <p>
          The green “Live” sign appears only while live video is really playing. Until then you see the camera’s
          last photo, dimmed and marked “not live”, with the time it was taken.
        </p>
      </Topic>
      <Topic title="Watch all cameras">
        <p>
          “Watch all cameras live” shows them together. Click a picture to enlarge it; the others keep playing, and
          Esc or “All cameras” brings them back. “Layout” changes the size and order of the pictures, and the app
          remembers it.
        </p>
      </Topic>
      <Topic title="Look closer">
        <p>
          On a large picture, zoom with the mouse wheel, by pinching on the touchpad, or with a double-click. Drag to
          move around. F11 or “Fullscreen” fills the screen; the controls show when you move the mouse.
        </p>
      </Topic>
      <Topic title="Sound and talk">
        <p>A camera opens with its sound off. Turn it on with the speaker button. One camera is heard at a time.</p>
        <p>
          Hold “Hold to talk”, wait until it turns red, and speak: the camera plays your voice. Its own sound is off
          while you talk.
        </p>
      </Topic>
      <Topic title="Photos and motion">
        <p>
          “New photo” in the camera list takes a fresh photo. The switch beside it turns that camera’s motion
          detection on or off, as in the official Blink app. “Recent motion” lists what was recorded in the last 30
          days.
        </p>
      </Topic>
      <Topic title="Stop">
        <p>
          Blink ends a live view after about five minutes. Choose “Watch again” to carry on. Choose “Stop watching”
          when you are done: live view uses the batteries of cameras that have them.
        </p>
      </Topic>
    </>
  ),
  fix: (
    <>
      <Topic title="I can’t sign in">
        <p>
          Check that the same email and password work in the official Blink app. If Blink says there were too many
          attempts, wait a while before trying again: trying more often makes the wait longer.
        </p>
      </Topic>
      <Topic title="The code doesn’t arrive">
        <p>Blink sends the code, not this app. Look for a text message or an email from Blink, including in spam.</p>
      </Topic>
      <Topic title="A camera won’t go live">
        <p>
          Close live view of that camera in other apps and try again. If the list says the camera is offline, check
          its power and Wi-Fi. If the official Blink app can’t show it either, the problem is with the camera or
          with Blink.
        </p>
      </Topic>
      <Topic title="The photo in the list is old">
        <p>It is the last photo the camera took, and its time is shown beside it. “New photo” takes a fresh one.</p>
      </Topic>
      <Topic title="Talk doesn’t work">
        <p>
          In Windows, open Settings, Privacy &amp; security, Microphone, and allow desktop apps to use it. Then check that
          the right microphone is chosen in Settings, System, Sound, and isn’t muted.
        </p>
      </Topic>
      <Topic title="Everything worked before and now nothing does">
        <p>
          Check the internet connection, then sign out and sign in again. This app is not made by Blink, so a change
          on Blink’s side can stop it working until the app is updated.
        </p>
      </Topic>
    </>
  ),
  privacy: (
    <>
      <p>
        This app connects your PC directly to Blink. Its makers have no server in between, receive nothing about you
        or your cameras, and use no ads or tracking.
      </p>
      <Topic title="What is sent">
        <p>
          Your email, password and verification code go to Blink when you sign in. After that the app sends Blink
          the sign-in keys it was given, and asks for your cameras, photos, motion history and live video. It takes a
          photo or changes motion detection only when you ask. Blink’s own privacy notice covers what Blink does with
          this.
        </p>
        <p>
          The microphone is on only while you hold the talk button. Your voice goes to that camera through Blink and is
          not recorded.
        </p>
      </Topic>
      <Topic title="What is kept on this PC">
        <p>
          The sign-in keys, your email, your Blink account number and region, and a device id, in one file encrypted
          for your Windows account, and how you arranged the camera grid. Your password is never saved. Photos and live video are shown and not recorded.
        </p>
      </Topic>
      <Topic title="How to delete it">
        <p>Sign out. That deletes all of it.</p>
      </Topic>
      <Topic title="The demo">
        <p>The demo sends and saves nothing.</p>
      </Topic>
    </>
  ),
  about: (
    <>
      <p>Version {__APP_VERSION__}</p>
      <p>
        An independent app. It is not made, approved or supported by Blink or Amazon. Blink is a trademark of its
        owner, named here only to say which cameras the app works with.
      </p>
      <p>You need a Blink account and at least one Blink camera. The demo works without them.</p>
      <details>
        <summary>Open-source licences</summary>
        <pre>{__LICENSES__}</pre>
      </details>
    </>
  ),
};

/** The Help menu. F1 opens the first page from anywhere in the window. */
export default function HelpMenu() {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      // Not on top of another dialog, such as "Sign out?".
      if (e.key !== 'F1' || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      show('use');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointer);
    return () => window.removeEventListener('pointerdown', onPointer);
  }, [open]);

  useEffect(() => {
    if (page) dialogRef.current?.showModal();
  }, [page]);

  function show(next: Page) {
    setOpen(false);
    setPage(next);
  }

  function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1 + items.length, Home: 0, End: items.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      items[to % items.length].focus();
    } else if (e.key === 'Escape') {
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div className="help" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="link"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Help
      </button>
      {open ? (
        <div className="help-items" role="menu" aria-label="Help" onKeyDown={onMenuKey}>
          {PAGES.map((p) => (
            <button key={p} type="button" role="menuitem" tabIndex={-1} onClick={() => show(p)}>
              {TITLES[p]}
              {p === 'use' ? <kbd>F1</kbd> : null}
            </button>
          ))}
        </div>
      ) : null}

      <dialog
        ref={dialogRef}
        className="help-page"
        aria-labelledby="help-title"
        onClose={() => {
          setPage(null);
          buttonRef.current?.focus();
        }}
      >
        <h2 id="help-title">{page ? TITLES[page] : ''}</h2>
        {/* Focused when the page opens, so the arrow keys scroll it. */}
        <div className="help-text" tabIndex={0} role="region" aria-labelledby="help-title">
          {page ? TEXT[page] : null}
        </div>
        <div className="row">
          <button onClick={() => dialogRef.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </div>
  );
}
