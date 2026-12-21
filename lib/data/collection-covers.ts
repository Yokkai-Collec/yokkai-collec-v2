import { createClient } from "@/utils/supabase/client";
import { readRequest } from "@/lib/data/read-request";
import type { CollectionCoverFrame } from "@/lib/ui/collection-cover-frame";

export async function withCollectionCovers<
  T extends { image?: string | null; coverFrame?: CollectionCoverFrame | null }
>(items: T[], key: (item: T) => string, ownerId?: string): Promise<T[]> {
  if (!items.length) return items;
  try {
    const keys = [...new Set(items.map(key))].slice(0, 200);
    const client = createClient();
    const args = {p_owner_id:ownerId??null,p_target_keys:keys};
    const read=(name:string)=>readRequest(signal=>client.rpc(name,args).abortSignal(signal));
    const result=await read("get_collection_cover_assets");
    let assets=result.data;
    if(result.error?.code==="PGRST202"){
      const [covers,frames]=await Promise.all([read("get_collection_covers"),read("get_collection_cover_frames")]);
      assets={images:covers.data,frames:frames.data};
    }else if(result.error) return items;
    const images:Record<string,string>=assets?.images??{};
    const coverFrames:Record<string,CollectionCoverFrame>=assets?.frames??{};
    return items.map(item => {
      const itemKey = key(item);
      const image = images[itemKey];
      const frame = coverFrames[itemKey];
      return image || frame
        ? {
            ...item,
            ...(image ? { image, fallbackImage: item.image } : {}),
            ...(frame ? { coverFrame: frame } : {})
          }
        : item;
    });
  } catch {
    // Cosmetic enrichment never prevents access to a collection during an outage.
    return items;
  }
}
export async function setCollectionCover(
  targetKey: string,
  url: string | null,
  frame?: CollectionCoverFrame | null
) {
  const { error } = await createClient().rpc("set_collection_cover_framed", {
    p_target_key: targetKey,
    p_media_url: url,
    p_frame: frame ?? null
  });
  if (error) throw error;
  window.dispatchEvent(new Event("yokkai:collection-cover-updated"));
}
