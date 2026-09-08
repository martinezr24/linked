import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "@/api/queryKeys";
import {
  fetchGameNotificationPrefs,
  setGameNotificationPref,
  type GameNotificationPrefs,
} from "@/api/fetchers";
import { useRelationship } from "@/context/RelationshipContext";

/**
 * Whether this game pushes an "it's your turn" alert. Server-side default is
 * on, so an unloaded pref reads as enabled rather than flickering off.
 */
export function useGameNotificationPref(gameType: string) {
  const { deviceId } = useRelationship();
  const queryClient = useQueryClient();
  const key = queryKeys.gameNotifications;

  const { data: prefs } = useQuery({
    queryKey: key,
    queryFn: () => fetchGameNotificationPrefs(deviceId!),
    enabled: Boolean(deviceId),
  });

  const enabled = prefs?.[gameType] ?? true;

  const mutation = useMutation({
    mutationFn: (next: boolean) =>
      setGameNotificationPref(deviceId!, gameType, next),
    onMutate: async (next) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<GameNotificationPrefs>(key);
      queryClient.setQueryData<GameNotificationPrefs>(key, {
        ...(previous ?? {}),
        [gameType]: next,
      });
      return { previous };
    },
    onError: (_err, _next, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  });

  const toggle = useCallback(() => {
    if (!deviceId) return;
    mutation.mutate(!enabled);
  }, [deviceId, enabled, mutation]);

  return { enabled, toggle };
}
