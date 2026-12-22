import { Redirect } from 'expo-router';

/**
 * Centralized safe fallback for retired or unknown deep links
 * (e.g. legacy /crew/*, /staff-pos/*, /spending, /notifications).
 * Routes back to /loading where unified auth/offline authority decides the valid workspace.
 */
export default function NotFoundRedirect() {
  return <Redirect href="/loading" />;
}
