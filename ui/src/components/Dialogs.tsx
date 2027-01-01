import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ValidationNotes } from "@/components/ValidationNotes";
import { useViewer, useViewerState } from "@/lib/viewer-context";
import type { ValidationResult } from "@/lib/viewer-types";

export function ConfirmDialog() {
  const viewer = useViewer();
  const request = useViewerState(state => state.confirm);
  return (
    <AlertDialog open={Boolean(request)} onOpenChange={open => { if (!open && request) viewer.resolveConfirm(request.id, false); }}>
      {request && (
        // Focus starts on Cancel, so a stray Enter never approves.
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{request.title}</AlertDialogTitle>
            <AlertDialogDescription>{request.body}</AlertDialogDescription>
          </AlertDialogHeader>
          {request.detail && <pre className="max-h-48 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">{request.detail}</pre>}
          <AlertDialogFooter>
            <AlertDialogCancel>{request.approval ? "Deny" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction variant={request.destructive ? "destructive" : "default"} onClick={() => viewer.resolveConfirm(request.id, true)}>
              {request.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}

type Result = { status: "loading" } | { status: "failed"; message: string } | ({ status: "done" } & ValidationResult);
const SEVERITY = [["Error", "text-destructive"], ["Warning", "text-amber-600 dark:text-amber-400"], ["Info", "text-primary"], ["Hint", "text-muted-foreground"]] as const;

export function ValidationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const viewer = useViewer();
  const [result, setResult] = useState<Result>({ status: "loading" });
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setResult({ status: "loading" });
    viewer.validate().then(
      value => !stale && setResult({ status: "done", ...value }),
      (error: Error) => !stale && setResult({ status: "failed", message: error.message }),
    );
    return () => { stale = true; };
  }, [open, viewer]);

  const issues = (result.status === "done" && result.report.issues) || {};
  const messages = issues.messages ?? [];
  const summary = result.status === "loading" ? "Running the official Khronos validator…"
    : result.status === "failed" ? "Validation could not complete."
      : `${result.report.validatorVersion ?? "Khronos Validator"} · ${issues.numErrors ?? 0} errors · ${issues.numWarnings ?? 0} warnings · ${issues.numInfos ?? 0} infos · ${issues.numHints ?? 0} hints`;

  const download = () => {
    const report = result.status === "done" ? result.report : { validator: "Khronos glTF Validator", status: "failed", error: result.status === "failed" ? result.message : undefined };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = (result.status === "done" ? result.name : "model") + ".validation.report.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>glTF validation</DialogTitle>
          <DialogDescription aria-live="polite">{summary}</DialogDescription>
        </DialogHeader>
        {result.status === "done" && (
          <ValidationNotes compatibility={result.compatibility} hintCount={issues.numHints ?? 0} />
        )}
        {result.status === "failed" && <p className="text-destructive">{result.message}</p>}
        {result.status === "done" && (
          <ol className="max-h-[45vh] overflow-auto">
            {!messages.length && <li>No issues reported.</li>}
            {messages.map((issue, index) => {
              const [label, tone] = SEVERITY[issue.severity] ?? SEVERITY[3];
              return (
                <li key={index} className="border-t py-1.5 first:border-t-0">
                  <strong className={tone}>{label} {issue.code}: </strong>
                  {issue.message}{issue.pointer ? ` · ${issue.pointer}` : ""}
                </li>
              );
            })}
          </ol>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={result.status === "loading"} onClick={download}><Download />Download JSON report</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SHORTCUTS = [
  ["Ctrl K or F3", "Command search"], ["Ctrl O", "Open a model"], ["Space", "Play or pause animation"],
  ["F", "Frame selection or whole model"], ["Home", "Reset view"], ["1 / 3 / 7", "Front, right, top view"],
  ["5", "Perspective or orthographic"], ["W / E / R", "Move, rotate, scale gizmo"], ["T", "Show or hide the animation bar"], ["G", "Toggle grid"],
  ["Z", "Cycle shading"], ["N", "Show or hide the side panel"], ["Delete", "Delete selection"],
  ["Ctrl Z / Ctrl Y", "Undo, redo"], ["Esc", "Clear selection"],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>Mouse: drag to orbit, right drag to pan, wheel to zoom. Drag an animated part to pose it.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
          {SHORTCUTS.map(([keys, action]) => (
            <div key={keys} className="contents">
              <dt><kbd className="font-sans font-medium">{keys}</kbd></dt>
              <dd className="text-muted-foreground">{action}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
