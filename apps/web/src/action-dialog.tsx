import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { useEffect, useEffectEvent, useRef, type ReactNode, type RefObject } from "react";

type FocusTarget = RefObject<HTMLElement | null> | (() => HTMLElement | false | null);
function element(target?: FocusTarget) {
  return typeof target === "function" ? target() : target?.current;
}

export function ActionDialog({
  open,
  title,
  description,
  children,
  width,
  onClose,
  showClose = true,
  padding,
  className = "",
  firstField,
  returnTo,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  width: number;
  onClose: () => void;
  showClose?: boolean;
  padding?: 4 | 6;
  className?: string;
  firstField?: FocusTarget;
  returnTo?: FocusTarget;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const focusFirst = useEffectEvent(() => {
    const target = firstField ? element(firstField) : dialog.current?.querySelector<HTMLElement>(
      "input:not(:disabled, [readonly], [type=hidden], [type=checkbox], [type=radio]), textarea:not(:disabled, [readonly]), input[type=radio]:checked:not(:disabled), button[role=combobox]:not(:disabled)",
    );
    if (target) target.focus();
  });
  const focusTrigger = useEffectEvent(() => {
    const target = element(returnTo);
    if (target) target.focus();
  });
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => focusFirst());
    return () => {
      cancelAnimationFrame(frame);
      requestAnimationFrame(() => focusTrigger());
    };
  }, [open]);
  return (
    <Dialog
      ref={dialog}
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      width={`min(${width}px, calc(100vw - 2rem))`}
      maxHeight="calc(100dvh - 2rem)"
      purpose="form"
      padding={padding}
      className={`idp-action-dialog ${className}`}
    >
      <DialogHeader className="idp-dialog-header" title={title} subtitle={description} onOpenChange={showClose ? onClose : undefined} />
      {children}
    </Dialog>
  );
}
