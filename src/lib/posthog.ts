import type { PostHog } from 'posthog-js';

let instance: PostHog | undefined;
let loading: Promise<void> | undefined;
let waiting: Array<(posthog: PostHog) => void> = [];

/** Runs the callback now if PostHog is ready, otherwise once it is. */
export function whenPostHogReady(callback: (posthog: PostHog) => void) {
  if (instance) callback(instance);
  else waiting.push(callback);
}

/** PostHog if it has already loaded. */
export function getPostHog() {
  return instance;
}

export function loadPostHog() {
  loading ??= import('posthog-js').then(
    ({ default: posthog }) => {
      posthog.init(process.env.NEXT_PUBLIC_POSTHOG_KEY!, {
        api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
        person_profiles: 'identified_only', // Only create profiles for logged-in users
        capture_pageview: true,
        capture_pageleave: true,
        // Console capture (rrweb console-record) buffers every console.* call and
        // is NOT flushed while a tab is backgrounded - on a long streaming chat it
        // grows unbounded and crashes the renderer ("Aw, Snap! Error code: 5").
        // Keep it off; DOM session replay still works.
        enable_recording_console_log: false,
        session_recording: {
          maskAllInputs: true, // Mask sensitive inputs
          maskTextSelector: '.sensitive', // Mask elements with this class
          recordCrossOriginIframes: false,
        },
        autocapture: false, // Disable to save quota - only track what we need
      });
      // init() sends the first pageview from a 1 ms timer. Let that go first so
      // identify and reset calls keep their place after it.
      setTimeout(() => {
        instance = posthog;
        const callbacks = waiting;
        waiting = [];
        callbacks.forEach((callback) => callback(posthog));
      }, 10);
    },
    () => {
      loading = undefined;
    }
  );
}
