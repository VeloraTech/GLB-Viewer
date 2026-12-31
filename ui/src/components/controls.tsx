import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function IconButton({ label, shortcut, side = "bottom", active, className, ...props }:
  ComponentProps<typeof Button> & { label: string; shortcut?: string; side?: "top" | "bottom" | "left" | "right"; active?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          aria-pressed={active}
          className={cn("text-foreground", active && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary", className)}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <kbd className="ml-2 font-sans opacity-60">{shortcut}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-b px-3 py-3 last:border-b-0">
      <div className="mb-2.5 flex min-h-6 items-center justify-between gap-2">
        <h2 id={id} className="text-xs font-medium text-muted-foreground">{title}</h2>
        {action}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

export function SwitchRow({ label, checked, onChange, disabled }:
  { label: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="font-normal">{label}</Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}

/** A number box that commits on Enter or blur and follows external changes. */
export function NumberField({ value, onCommit, label, step = 0.1, min, max, className, disabled }:
  { value: number; onCommit: (value: number) => void; label: string; step?: number; min?: number; max?: number; className?: string; disabled?: boolean }) {
  const format = (n: number) => String(Math.round(n * 10000) / 10000);
  const [text, setText] = useState(format(value));
  useEffect(() => setText(format(value)), [value]);
  const commit = () => {
    const next = Number(text);
    if (text.trim() === "" || !Number.isFinite(next)) setText(format(value));
    else if (format(next) !== format(value)) onCommit(next);
  };
  return (
    <input
      type="number"
      aria-label={label}
      className={cn("h-7 w-full min-w-0 rounded-md border bg-transparent px-1.5 text-right tabular-nums outline-none focus-visible:ring-2 disabled:opacity-50", className)}
      value={text}
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      onChange={event => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={event => event.key === "Enter" && commit()}
    />
  );
}

export function SliderRow({ label, value, min, max, step, onChange, onCommit, disabled, suffix = "" }:
  { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; onCommit?: (value: number) => void; disabled?: boolean; suffix?: string }) {
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span id={id}>{label}{suffix && <span className="text-muted-foreground"> ({suffix})</span>}</span>
        <NumberField className="h-6 w-16" label={label + " value"} value={value} step={step} min={min} max={max} disabled={disabled}
          onCommit={next => { const clamped = Math.min(max, Math.max(min, next)); onChange(clamped); onCommit?.(clamped); }} />
      </div>
      <Slider aria-labelledby={id} thumbLabel={label} value={[value]} min={min} max={max} step={step} disabled={disabled}
        onValueChange={([next]) => onChange(next)} onValueCommit={([next]) => onCommit?.(next)} />
    </div>
  );
}

export function ColorRow({ label, value, onChange, onCommit, disabled }:
  { label: string; value: string; onChange: (value: string) => void; onCommit?: (value: string) => void; disabled?: boolean }) {
  const id = useId();
  const [node, setNode] = useState<HTMLInputElement | null>(null);
  // React's onChange fires on every drag step; the native change event marks the final pick.
  useEffect(() => {
    if (!node || !onCommit) return;
    const commit = () => onCommit(node.value);
    node.addEventListener("change", commit);
    return () => node.removeEventListener("change", commit);
  }, [node, onCommit]);
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="font-normal">{label}</Label>
      <input ref={setNode} id={id} type="color" value={value} disabled={disabled} onChange={event => onChange(event.target.value)} />
    </div>
  );
}
