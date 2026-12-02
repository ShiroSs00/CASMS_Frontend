import { useLocalSearchParams } from 'expo-router';

import { CrewTourGroupDetailScreen } from '@/features/crew/CrewTourGroupDetailScreen';

export default function CrewTourGroupDetailRoute() {
  const params = useLocalSearchParams<{ groupId?: string | string[] }>();
  const raw = Array.isArray(params.groupId) ? params.groupId[0] : params.groupId;
  return <CrewTourGroupDetailScreen groupId={raw ?? ''} />;
}
