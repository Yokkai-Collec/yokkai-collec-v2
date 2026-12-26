"use client";

import { useState, type ComponentProps } from "react";
import { CollectionView } from "@/components/collection";
import { CollectionPreviewClient } from "@/components/collection-preview";
import { Modal } from "@/components/ui";
import fr from "../fr.json";
import en from "../en.json";

type Props = Pick<
  ComponentProps<typeof CollectionView>,
  | "cards"
  | "categories"
  | "pageHeading"
  | "renderPreviewCard"
  | "renderPreviewCertificate"
> & { visitor: boolean; english: boolean; initialSelectedId?: string };

// Keep both production detail layouts. Local actions stay in the preview inventory.
export function PreviewCollection({
  visitor,
  english,
  renderPreviewCard,
  renderPreviewCertificate,
  ...collection
}: Props) {
  const [notice, setNotice] = useState(false);
  const t = (english ? en : fr).certificate;
  const details = {
    renderPreviewCard,
    renderPreviewCertificate,
    onPreviewAction: () => setNotice(true)
  };
  return (
    <>
      {visitor ? (
        <CollectionView
          {...collection}
          {...details}
          previewOnly
          readOnly
          tradeHref={() => "#akira"}
        />
      ) : (
        <CollectionPreviewClient {...collection} detailPreview={details} />
      )}
      <Modal open={notice} onClose={() => setNotice(false)} title={t.preview}>
        <p>{t.offline}</p>
      </Modal>
    </>
  );
}
