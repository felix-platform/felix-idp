import { useEffect, useEffectEvent, useRef } from "react";

// Signal only that a refresh is needed. Each tab reads its own authorized state.
export function useInvitationUpdates(refresh: () => void) {
  const channel = useRef<BroadcastChannel | null>(null);
  const onUpdate = useEffectEvent(refresh);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const updates = new BroadcastChannel("aiquis:invitations");
    channel.current = updates;
    updates.onmessage = () => onUpdate();
    return () => {
      channel.current = null;
      updates.close();
    };
  }, []);
  return () => channel.current?.postMessage("refresh");
}
