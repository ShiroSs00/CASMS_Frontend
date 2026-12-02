import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Separates user-initiated POS pull-to-refresh from background polling/revalidation.
 * Awaits the full refresh promise chain and prevents overlapping manual refreshes.
 */
export function usePosRefresh(task: () => Promise<unknown> | void) {
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const taskRef = useRef(task);

  useEffect(() => {
    taskRef.current = task;
  }, [task]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const onRefresh = useCallback(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    void Promise.resolve()
      .then(() => taskRef.current())
      .catch(() => {})
      .finally(() => {
        inFlight.current = false;
        if (mounted.current) setRefreshing(false);
      });
  }, []);

  return { refreshing, onRefresh };
}
