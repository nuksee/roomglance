import { useEffect } from 'react';
import { StatusBar } from 'react-native';
import * as NavigationBar from 'expo-navigation-bar';
import * as ScreenOrientation from 'expo-screen-orientation';

/**
 * Fullscreen video mode: landscape, status bar and navigation bar hidden
 * (swipe from the edge shows them briefly). On exit, locks portrait again,
 * or (`restore: 'unlocked'`) lets the screen follow the phone's rotation.
 */
export function useImmersive(active: boolean, restore: 'portrait' | 'unlocked' = 'portrait') {
  useEffect(() => {
    if (!active) return;
    StatusBar.setHidden(true, 'fade');
    void NavigationBar.setBehaviorAsync('overlay-swipe').catch(() => undefined);
    void NavigationBar.setVisibilityAsync('hidden').catch(() => undefined);
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
    return () => {
      StatusBar.setHidden(false, 'fade');
      void NavigationBar.setVisibilityAsync('visible').catch(() => undefined);
      const done =
        restore === 'unlocked'
          ? ScreenOrientation.unlockAsync()
          : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
      void done.catch(() => undefined);
    };
  }, [active, restore]);
}
