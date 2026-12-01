import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { deviceTimeZone } from '@/features/itinerary/api-format';

/** Reads OS device timezone and refreshes when app returns to foreground (no polling timer). */
export function useDeviceTimeZone() {
  const [timeZone, setTimeZone] = useState(deviceTimeZone);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        const next = deviceTimeZone();
        setTimeZone(current => (current === next ? current : next));
      }
    });
    return () => subscription.remove();
  }, []);

  return timeZone;
}
