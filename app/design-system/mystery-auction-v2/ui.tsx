import Image from "next/image";
import { demoBidder } from "./simulation";
export { Dialog, Gold } from "@/components/mystery-v2/ui";
export function Avatar({ index }: { index: number }) {
  return (
    <Image
      alt=""
      width={40}
      height={40}
      className="mv-avatar"
      unoptimized
      src={demoBidder(index).avatarUrl}
    />
  );
}
