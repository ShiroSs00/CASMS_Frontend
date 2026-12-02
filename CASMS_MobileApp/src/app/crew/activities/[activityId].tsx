import { useLocalSearchParams } from 'expo-router';

import { CrewActivityDetailScreen } from '@/features/crew/CrewActivityDetailScreen';

export default function CrewActivityDetailRoute() {
  const params = useLocalSearchParams<{ activityId?: string | string[] }>();
  const raw = Array.isArray(params.activityId) ? params.activityId[0] : params.activityId;
  return <CrewActivityDetailScreen activityId={raw ?? ''} />;
}
