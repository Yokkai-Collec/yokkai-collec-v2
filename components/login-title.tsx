import type { ReactNode } from "react";

export const loginTitles = {
  login_30: { day: 30, color: "#9bddff" },
  login_90: { day: 90, color: "#80f4d0" },
  login_180: { day: 180, color: "#d7b4ff" },
  login_365: { day: 365, color: "#ffdb85" }
} as const;

export function isLoginTitle(
  id?: string | null
): id is keyof typeof loginTitles {
  return !!id && Object.hasOwn(loginTitles, id);
}

export function LoginInsignia({ id }: { id: keyof typeof loginTitles }) {
  return (
    <span
      className="yk-login-insignia"
      aria-hidden="true"
      style={{
        backgroundImage: `url("/assets/legacy/titles/${loginTitles[id].day}.svg")`
      }}
    />
  );
}

export function LoginTitle({
  id,
  children
}: {
  id: string;
  children: ReactNode;
}) {
  if (!isLoginTitle(id)) return <>{children}</>;
  return (
    <span
      className="yk-login-title"
      data-login-title={id}
      style={{ color: loginTitles[id].color }}
    >
      <LoginInsignia id={id} />
      {children}
    </span>
  );
}
