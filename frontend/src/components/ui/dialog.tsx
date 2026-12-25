import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { useLocale } from "../../locale";
import { Button } from "./button";

export function Dialog({
  title,
  description,
  busy = false,
  trigger,
  className,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  busy?: boolean;
  trigger?: ReactElement;
  className?: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <DialogPrimitive.Root
      open={trigger ? undefined : true}
      onOpenChange={(open) => {
        if (!open && !busy) onClose?.();
      }}
    >
      {trigger && (
        <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      )}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          className={
            className ? `dialog-content ${className}` : "dialog-content"
          }
          {...(!description && { "aria-describedby": undefined })}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <div className="dialog-heading">
            <DialogPrimitive.Title>{title}</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("Close dialog", "Закрити вікно")}
                disabled={busy}
              >
                <X />
              </Button>
            </DialogPrimitive.Close>
          </div>
          {description && (
            <DialogPrimitive.Description className="dialog-description">
              {description}
            </DialogPrimitive.Description>
          )}
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
