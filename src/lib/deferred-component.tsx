'use client';

import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

/**
 * Wraps a component whose code is fetched on demand. Until it arrives (or if the
 * request fails) the fallback is rendered. Once loaded, later mounts render the
 * real component straight away.
 */
export function deferredComponent<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: (props: P) => ReactNode = () => null
) {
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<void> | undefined;

  const preload = (): Promise<void> => {
    pending ??= load().then(
      (component) => {
        loaded = component;
      },
      () => {
        // Let the next mount or preload try again.
        pending = undefined;
      }
    );
    return pending;
  };

  function DeferredComponent(props: P) {
    const [Component, setComponent] = useState<ComponentType<P> | undefined>(() => loaded);

    useEffect(() => {
      if (Component) return;
      let active = true;
      preload().then(() => {
        if (active && loaded) setComponent(() => loaded);
      });
      return () => {
        active = false;
      };
    }, [Component]);

    return Component ? <Component {...props} /> : <>{fallback(props)}</>;
  }

  DeferredComponent.preload = preload;
  return DeferredComponent;
}
