import { useRef, type ReactNode } from "react";
import {
  Box, Camera, Clapperboard, Clipboard, Command, Download, FileDown, FolderOpen, History, Keyboard, Monitor, Moon,
  PanelRight, Puzzle, RefreshCw, Sun, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { IconButton } from "@/components/controls";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import type { Theme } from "@/lib/viewer-types";
import { LAUNCHED } from "@/engine/settings.js";

export const MODEL_ACCEPT = ".glb,.gltf,.obj,.stl,.mtl,.bin,.png,.jpg,.jpeg,.webp,.ktx2";

/** Run an engine action and surface failures as a toast. */
export function attempt(action: () => unknown) {
  Promise.resolve()
    .then(action)
    .catch((error: Error) => toast.error(error.message));
}

/** A rail button that opens a menu: tooltip and menu both open towards the viewport. */
function RailMenu({ label, icon, disabled, onOpen, className, children }:
  { label: string; icon: ReactNode; disabled?: boolean; onOpen?: () => void; className?: string; children: ReactNode }) {
  return (
    <DropdownMenu onOpenChange={open => { if (open) onOpen?.(); }}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label={label} disabled={disabled}>{icon}</Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="left">{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="left" align="start" collisionPadding={8} className={className}>{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Rail({ sidebarOpen, onToggleSidebar, onCommands, onShortcuts, onExtensions, showExtensions, browseRef }:
  { sidebarOpen: boolean; onToggleSidebar: () => void; onCommands: () => void; onShortcuts: () => void; onExtensions: () => void; showExtensions: boolean; browseRef: React.RefObject<(() => void) | null> }) {
  const viewer = useViewer();
  const model = useViewerState(state => state.model);
  const hasClips = useViewerState(state => state.animation.clips.length > 0);
  const timeline = useViewerState(state => state.timeline);
  const recent = useViewerState(state => state.recent);
  const watch = useViewerState(state => state.watch);
  const theme = useViewerState(state => state.theme);
  const input = useRef<HTMLInputElement>(null);

  const open = () => attempt(async () => {
    // The desktop app uses the native dialog so the file gets a path (recents, reload, watch).
    if (!await viewer.openDialog()) input.current?.click();
  });
  browseRef.current = open;

  return (
    <nav aria-label="Application" className="order-last flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto border-l bg-card py-2 text-foreground [@media(max-height:520px)]:gap-0 [@media(max-height:520px)]:py-1">
      <div className="mb-1 flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Box className="size-4" aria-hidden />
        <span className="sr-only">GLB Viewer</span>
      </div>
      <IconButton side="left" className="shrink-0" label="Open" shortcut="Ctrl O" onClick={open}><FolderOpen /></IconButton>
      <input ref={input} type="file" className="hidden" multiple accept={MODEL_ACCEPT} aria-hidden tabIndex={-1}
        onChange={event => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          if (files.length) attempt(() => viewer.openFiles(files));
        }} />
      <RailMenu label="Recent files and more" icon={<History />} className="w-80" onOpen={() => { if (LAUNCHED) void viewer.refreshSession(); }}>
          <DropdownMenuLabel>Recent files</DropdownMenuLabel>
          {recent.map(file => (
            <DropdownMenuItem key={file.path} title={file.path}
              onSelect={() => attempt(async () => { if (await viewer.confirmDiscard()) await viewer.openPath(file.path); })}>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{file.name}</span>
                <span className="block truncate text-xs text-muted-foreground" dir="rtl">{file.path}</span>
              </span>
            </DropdownMenuItem>
          ))}
          {!recent.length && (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              {LAUNCHED
                ? "Files opened with Open, Open With or an agent appear here. Dropped files have no path, so they are not listed."
                : "Recent files are available in the desktop app."}
            </p>
          )}
          {recent.length > 0 && (
            <DropdownMenuItem onSelect={() => attempt(() => viewer.clearRecent())}><Trash2 />Clear recent files</DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => attempt(() => viewer.loadSample())}><Box />Open sample ring</DropdownMenuItem>
          {LAUNCHED && (
            <DropdownMenuCheckboxItem checked={watch} onCheckedChange={value => viewer.setViewOption("watch", value)}>
              Reload when the file changes
            </DropdownMenuCheckboxItem>
          )}
      </RailMenu>
      <IconButton side="left" className="shrink-0" label="Reload file" disabled={!model} onClick={() => attempt(() => viewer.reload())}><RefreshCw /></IconButton>

      <Separator className="my-1 !w-6" />

      <RailMenu label="Export" icon={<Download />} disabled={!model} className="w-56">
          <DropdownMenuLabel>Export a copy</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => attempt(() => viewer.exportModel("glb"))}><FileDown />GLB</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => attempt(async () => {
            const { compressionStats } = await viewer.exportModel("glb", "meshopt");
            if (!compressionStats?.compressedViews) toast.info("Exported. No geometry stream got smaller with Meshopt, so none was compressed.");
            else if (compressionStats.savedBytes <= 0) toast.info("Exported. The file did not shrink because uncompressed resources dominate it.");
            else toast.success(`Meshopt saved ${(100 * compressionStats.savedBytes / compressionStats.originalBytes).toFixed(1)}%.`);
          })}><FileDown />GLB with Meshopt compression</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => attempt(() => viewer.exportModel("obj"))}><FileDown />OBJ (geometry)</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => attempt(() => viewer.exportModel("stl"))}><FileDown />STL (geometry)</DropdownMenuItem>
      </RailMenu>
      <RailMenu label="Screenshot" icon={<Camera />}>
          <DropdownMenuItem onSelect={() => attempt(() => viewer.screenshot("file"))}><Download />Save PNG</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => attempt(async () => { await viewer.screenshot("clipboard"); toast.success("Screenshot copied."); })}>
            <Clipboard />Copy to clipboard
          </DropdownMenuItem>
      </RailMenu>
      {showExtensions && <IconButton side="left" className="shrink-0" label="Extensions" onClick={onExtensions}><Puzzle /></IconButton>}
      <IconButton side="left" className="shrink-0" label="Command search" shortcut="Ctrl K" onClick={onCommands}><Command /></IconButton>
      <RailMenu label="Appearance and help" icon={theme === "light" ? <Sun /> : theme === "system" ? <Monitor /> : <Moon />} className="w-48">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Theme</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={theme} onValueChange={value => viewer.setTheme(value as Theme)}>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={onShortcuts}><Keyboard />Keyboard shortcuts</DropdownMenuItem>
      </RailMenu>
      <IconButton side="left" className="shrink-0" label={sidebarOpen ? "Hide panel" : "Show panel"} shortcut="N" active={sidebarOpen} onClick={onToggleSidebar}><PanelRight /></IconButton>
      {hasClips && (
        <>
          <Separator className="my-1 !w-6" />
          <IconButton side="left" className="shrink-0" label={timeline ? "Hide animation bar" : "Show animation bar"} shortcut="T" active={timeline}
            onClick={() => viewer.setViewOption("timeline", !timeline)}><Clapperboard /></IconButton>
        </>
      )}
    </nav>
  );
}
