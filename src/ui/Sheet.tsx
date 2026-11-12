import { useDialogHistory } from './dialogHistory';
import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Native modal semantics, focus containment, Escape and focus restoration. */
export function Sheet({
  title,
  open = true,
  close,
  children,
  full = false,
  drawer = false,
  className = '',
}: {
  title: string;
  open?: boolean;
  close: () => void;
  children: ReactNode;
  full?: boolean;
  drawer?: boolean;
  className?: string;
}) {
  useDialogHistory(open, close);
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<number | undefined>(undefined);
  useEffect(() => {
    const dialog = ref.current!;
    if (!open) {
      dialog.close();
      return;
    }
    const trigger = document.activeElement as HTMLElement | null;
    dialog.showModal();
    return () => {
      dialog.close();
      trigger?.focus();
    };
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`sheet ${className} ${full ? 'full-sheet' : ''} ${drawer ? 'navigation-drawer' : ''}`}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        if (
          e.target === e.currentTarget &&
          (e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom)
        )
          close();
      }}
    >
      <header
        className="sheet-heading"
        onPointerDown={(e) => {
          if (
            e.pointerType === 'touch' &&
            !full &&
            !drawer &&
            !className.includes('quick-settings')
          ) {
            drag.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerUp={(e) => {
          if (drag.current !== undefined && e.clientY - drag.current > 60)
            close();
          drag.current = undefined;
        }}
        onPointerCancel={() => {
          drag.current = undefined;
        }}
      >
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label={`Закрыть: ${title}`}
          onClick={close}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <div className="sheet-content">{children}</div>
    </dialog>
  );
}
