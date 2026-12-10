import { getSupabaseAdmin } from "./supabase-admin"
import type { InstagramSender } from "./instagram-api"

export function unlockKey(senderId: string, ruleId: string): string {
  return senderId + "::" + ruleId
}

export async function bumpUnlockAttempt(key: string, sender: InstagramSender): Promise<number | null> {
  const { data, error } = await getSupabaseAdmin().rpc("bump_unlock_attempt", {
    p_key: key, p_owner_id: sender.ownerId, p_connection_id: sender.connectionId,
  })
  return !error && typeof data === "number" ? data : null
}

export async function clearUnlockAttempts(key: string, ownerId: string): Promise<void> {
  await getSupabaseAdmin().from("unlock_attempts").delete().eq("key", key).eq("user_id", ownerId)
}
