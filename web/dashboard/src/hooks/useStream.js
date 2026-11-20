/**
 * useStream hook.
 * Manages SSE stream lifecycle and dispatches events to handlers.
 * Owner: Person C (Command).
 */

import { useState, useEffect, useRef } from 'react';
import { connectStream } from '../api/stream.js';

export function useStream(onEvent) {
  const [status, setStatus] = useState('connecting');
  const [lastMessageAt, setLastMessageAt] = useState(null);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const close = connectStream({
      onStatus: (newStatus) => {
        setStatus(newStatus);
      },
      onEvent: (ev) => {
        setLastMessageAt(new Date().toISOString());
        if (onEventRef.current) {
          onEventRef.current(ev);
        }
      },
    });

    return () => {
      close();
    };
  }, []);

  return { status, lastMessageAt };
}
