import { createClient } from "@/utils/supabase/client";
import { readRequest } from "@/lib/data/read-request";
import { withCollectionCovers } from "@/lib/data/collection-covers";
import type { ProfileFavoriteAlbum } from "@/components/profile-favorite-binders";

export type FeaturedSelection = { items: (ProfileFavoriteAlbum & { id: string; kind: "binder" | "folder" })[]; binderKeys: string[]; folderIds: string[] };
export async function getProfileFeaturedItems(ownerId: string): Promise<FeaturedSelection> {
  const { data, error } = await readRequest(signal => createClient().rpc("get_profile_featured_items", { p_owner_id: ownerId }).abortSignal(signal));
  if (error) throw error;
  const result = data as FeaturedSelection;
  return { ...result, items: await withCollectionCovers(result.items, item => item.kind === "folder" ? `folder:${item.id}` : item.binderKey ?? item.id, ownerId) };
}
export type FeaturedItem = Pick<FeaturedSelection["items"][number], "id" | "kind" | "license">;
export async function setProfileFeaturedSelection(items: FeaturedItem[]): Promise<void> {
  const { error } = await createClient().rpc("set_profile_featured_selection", {
    p_binder_keys: items.filter(item => item.kind === "binder").map(item => item.id),
    p_folder_ids: items.filter(item => item.kind === "folder").map(item => item.id),
    p_item_order: items.map(item => item.kind)
  });
  if (error) throw error;
}
