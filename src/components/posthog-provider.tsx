'use client';

import { useEffect } from 'react';
import { useAuthStore } from '@/lib/stores/use-auth-store';
import { getPostHog, whenPostHogReady } from '@/lib/posthog';

export function PostHogProvider({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    let current = true;
    whenPostHogReady((posthog) => {
      if (!current) return; // The user changed before PostHog was ready
      if (user) {
        // Identify user when logged in
        posthog.identify(user.id, {
          email: user.email,
        });
      } else {
        // Reset when logged out
        posthog.reset();
      }
    });
    return () => {
      current = false;
    };
  }, [user]);

  // Pause session replay while the tab is hidden. rrweb keeps buffering DOM
  // mutations when backgrounded but cannot flush them (Chrome throttles timers),
  // so a long streaming response in a backgrounded tab grows the buffer until
  // the renderer is OOM-killed ("Aw, Snap! Error code: 5"). Stop on hide,
  // resume on show.
  useEffect(() => {
    const onVisibilityChange = () => {
      try {
        if (document.hidden) {
          getPostHog()?.stopSessionRecording();
        } else {
          getPostHog()?.startSessionRecording();
        }
      } catch {
        // ignore
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  return <>{children}</>;
}
