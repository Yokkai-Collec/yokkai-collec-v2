import { useEffect, useRef, type ReactNode } from "react";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import { Icon } from "./art";
import { me, players } from "./simulation";

export function Dialog({
  title,
  close,
  children
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("mysteryV2");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className="mv-dialog"
      ref={ref}
      aria-labelledby="mv-dialog-title"
      onCancel={close}
      onClick={e => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <header>
          <h2 id="mv-dialog-title">{title}</h2>
          <button className="mv-icon" onClick={close} aria-label={t("close")}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Avatar({ index }: { index: number }) {
  return (
    <Image
      alt=""
      width={40}
      height={40}
      className="mv-avatar"
      unoptimized
      src={
        "/assets/" +
        (index === me
          ? "premium-examples/bbdou-avatar.jpeg"
          : players[index][1])
      }
    />
  );
}
export function Gold({ amount }: { amount: number }) {
  return (
    <span className="mv-gold">
      <i className="yk-karas-gem" aria-hidden="true" />
      {useFormatter().number(amount)}
    </span>
  );
}
