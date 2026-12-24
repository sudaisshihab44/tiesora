import { useRef } from 'react';

/**
 * Runs one action at a time and ignores calls made while it is still running.
 * A disabled button only takes effect on the next render, so a very fast second
 * click could otherwise save the same thing twice.
 */
export function useOneAtATime(): (action: () => Promise<void>) => void {
  const running = useRef(false);
  return (action) => {
    if (running.current) return;
    running.current = true;
    void action().finally(() => {
      running.current = false;
    });
  };
}
