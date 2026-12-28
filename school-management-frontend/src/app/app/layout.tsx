import { AppShell } from "@/components/layout/app-shell";
import { SessionProvider } from "@/lib/session";

export default function SignedInLayout({ children }: LayoutProps<"/app">) {
  return <SessionProvider><AppShell>{children}</AppShell></SessionProvider>;
}
