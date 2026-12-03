import * as Dialog from '@radix-ui/react-dialog';
import { Drawer } from 'vaul';
import { useIsMobile } from '@/lib/useMediaQuery';
import { Button } from './Button';

export interface ConfirmModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
}

export function ConfirmModal({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  loading = false,
  onConfirm,
}: ConfirmModalProps) {
  const isMobile = useIsMobile();

  const actions = (
    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 mt-5">
      <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>
        {cancelLabel}
      </Button>
      <Button
        variant={danger ? 'danger' : 'primary'}
        loading={loading}
        onClick={() => {
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
    </div>
  );

  if (isMobile) {
    return (
      <Drawer.Root open={open} onOpenChange={onOpenChange}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-border-subtle bg-elevated p-5 safe-bottom shadow-[var(--shadow-elevated)] outline-none">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border-strong" />
            <Drawer.Title className="text-base font-semibold text-ink-1">{title}</Drawer.Title>
            {description && (
              <Drawer.Description className="text-sm text-ink-2 mt-1.5">
                {description}
              </Drawer.Description>
            )}
            {actions}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(420px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border-subtle bg-elevated p-6 shadow-[var(--shadow-elevated)] outline-none">
          <Dialog.Title className="text-base font-semibold text-ink-1">{title}</Dialog.Title>
          {description && (
            <Dialog.Description className="text-sm text-ink-2 mt-2">
              {description}
            </Dialog.Description>
          )}
          {actions}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
