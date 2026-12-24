import { Toaster as Sonner } from "sonner";
import { useViewerState } from "@/lib/viewer-context";

export function Toaster() {
  const dark = useViewerState(state => state.dark);
  return (
    <Sonner
      theme={dark ? "dark" : "light"}
      position="top-center"
      offset={12}
      toastOptions={{ style: { background: "var(--popover)", color: "var(--popover-foreground)", borderColor: "var(--border)" } }}
    />
  );
}
