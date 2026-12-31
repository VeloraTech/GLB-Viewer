import { Puzzle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

export function ExtensionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Plugins and extensions</DialogTitle>
          <DialogDescription>
            Keep the core viewer lightweight and add capabilities only when an extension is available.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-muted">
            <Puzzle className="size-6 text-muted-foreground" aria-hidden />
          </div>
          <p className="font-medium">No extensions installed</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            This browser viewer does not execute third-party extension code yet. The extension runtime,
            permission controls and compatibility adapters are part of the native V2 development track.
          </p>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="size-4" aria-hidden />
            External code is not downloaded or run by opening this panel.
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
