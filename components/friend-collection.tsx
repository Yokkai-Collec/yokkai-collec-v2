"use client";
import { useMemo, useEffect, useState, type ComponentProps } from "react";
import { CollectionView } from "@/components/collection";
import { friendPages } from "@/lib/data/friend-collection-pages";
import type { CollectedCard } from "@/lib/data/cards";

const empty: CollectedCard[] = [];
export default function FriendCollection({
  owner,
  ...albums
}: { owner: string } & Pick<
  ComponentProps<typeof CollectionView>,
  "loadPaniniAlbums" | "loadPaniniAlbumCards"
>) {
  const [version, retry] = useState(0);
  const source = useMemo(() => friendPages(owner), [owner]);
  useEffect(() => source.dispose, [source]);
  return (
    <CollectionView
      key={owner}
      cards={empty}
      categories={[]}
      readOnly
      pages={{ adapter: source.adapter, version }}
      onRetryLoad={() => retry(v => v + 1)}
      {...albums}
    />
  );
}
