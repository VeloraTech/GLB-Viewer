import { Info } from "lucide-react";

type ValidationNotesProps = {
  compatibility: string;
  hintCount: number;
};

/**
 * Supplemental validator context. Kept separate from the dialog so the notes
 * can be removed or adjusted without changing the validation result UI.
 */
export function ValidationNotes({ compatibility, hintCount }: ValidationNotesProps) {
  if (!compatibility && hintCount === 0) return null;

  return (
    <section aria-label="Validation notes" className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs">
      {compatibility && (
        <div className="space-y-1">
          <h3 className="font-medium text-foreground">Compression compatibility</h3>
          <p className="leading-relaxed text-muted-foreground">{compatibility}</p>
        </div>
      )}
      {hintCount > 0 && (
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 space-y-1">
            <h3 className="font-medium text-foreground">
              About {hintCount} validation {hintCount === 1 ? "hint" : "hints"}
            </h3>
            <p className="leading-relaxed text-muted-foreground">
              Hints are advisory recommendations. They are separate from errors and warnings and do not, by themselves, mean the model is invalid.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
