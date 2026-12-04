import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import AppIcon from '../../shared/components/AppIcon.jsx';

// The draggable launcher is a real, lightweight app-shell component. Only the
// heavier conversation UI is downloaded after the user opens the assistant.
export default function GlobalAssistantLauncher(props) {
  const { screen, visible = false, onOpenChange = null } = props;
  const [AssistantDialog, setAssistantDialog] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogLoading, setDialogLoading] = useState(false);
  const launcherRef = useRef(null);
  const [launcherPosition, setLauncherPosition] = useState(null);
  const launcherDragRef = useRef(null);
  const suppressLauncherClickRef = useRef(false);
  const canMoveLauncher = screen !== 'bookReader';

  useEffect(() => {
    if (!canMoveLauncher) return;
    try {
      const saved = window.localStorage.getItem('path28-assistant-launcher-position-v1');
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y)) {
        setLauncherPosition({ x: parsed.x, y: parsed.y });
      }
    } catch {
      // Position persistence is optional; the launcher remains usable without storage.
    }
  }, [canMoveLauncher]);

  useEffect(() => {
    if (!canMoveLauncher || !launcherPosition) return;
    const button = launcherRef.current;
    if (!button) return;
    const maxX = Math.max(8, window.innerWidth - button.offsetWidth - 8);
    const maxY = Math.max(8, window.innerHeight - button.offsetHeight - 8);
    const clamped = {
      x: Math.min(maxX, Math.max(8, launcherPosition.x)),
      y: Math.min(maxY, Math.max(8, launcherPosition.y)),
    };
    if (clamped.x !== launcherPosition.x || clamped.y !== launcherPosition.y) {
      setLauncherPosition(clamped);
      try { window.localStorage.setItem('path28-assistant-launcher-position-v1', JSON.stringify(clamped)); } catch {}
    }
    const keepOnScreen = () => {
      const currentButton = launcherRef.current;
      if (!currentButton) return;
      const next = {
        x: Math.min(Math.max(8, window.innerWidth - currentButton.offsetWidth - 8), Math.max(8, clamped.x)),
        y: Math.min(Math.max(8, window.innerHeight - currentButton.offsetHeight - 8), Math.max(8, clamped.y)),
      };
      setLauncherPosition(next);
      try { window.localStorage.setItem('path28-assistant-launcher-position-v1', JSON.stringify(next)); } catch {}
    };
    window.addEventListener('resize', keepOnScreen);
    return () => window.removeEventListener('resize', keepOnScreen);
  }, [canMoveLauncher, launcherPosition?.x, launcherPosition?.y]);

  function beginLauncherDrag(pointerId, clientX, clientY) {
    if (!canMoveLauncher || dialogOpen || launcherDragRef.current) return;
    const rect = launcherRef.current?.getBoundingClientRect();
    if (!rect) return;
    launcherDragRef.current = {
      pointerId,
      startX: clientX,
      startY: clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
  }

  function startLauncherDrag(event) {
    // Touch input uses TouchEvents below. Do not mix touch pointer IDs with
    // the separate touch identifier; Android WebView may emit pointercancel.
    if (event.pointerType === 'touch' || event.button !== 0) return;
    beginLauncherDrag(event.pointerId, event.clientX, event.clientY);
    if (launcherDragRef.current?.pointerId === event.pointerId) {
      try { event.currentTarget.setPointerCapture?.(event.pointerId); } catch {}
    }
  }

  function startLauncherTouch(event) {
    const touch = event.changedTouches?.[0];
    if (touch) beginLauncherDrag('touch', touch.clientX, touch.clientY);
  }

  function updateLauncherDrag(pointerId, clientX, clientY) {
    const drag = launcherDragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    const deltaX = clientX - drag.startX;
    const deltaY = clientY - drag.startY;
    if (!drag.moved && Math.hypot(deltaX, deltaY) < 6) return;
    drag.moved = true;
    suppressLauncherClickRef.current = true;
    const button = launcherRef.current;
    if (!button) return;
    const x = Math.min(window.innerWidth - button.offsetWidth - 8, Math.max(8, drag.originX + deltaX));
    const y = Math.min(window.innerHeight - button.offsetHeight - 8, Math.max(8, drag.originY + deltaY));
    drag.lastPosition = { x: Math.max(8, x), y: Math.max(8, y) };
    setLauncherPosition(drag.lastPosition);
  }

  function moveLauncher(event) {
    if (event.pointerType === 'touch') return;
    updateLauncherDrag(event.pointerId, event.clientX, event.clientY);
  }

  function moveLauncherTouch(event) {
    const touch = event.changedTouches?.[0];
    if (touch) updateLauncherDrag('touch', touch.clientX, touch.clientY);
  }

  function persistLauncherDrag(pointerId) {
    const drag = launcherDragRef.current;
    if (!drag || drag.pointerId !== pointerId) return;
    launcherDragRef.current = null;
    if (drag.moved && drag.lastPosition) {
      setLauncherPosition(drag.lastPosition);
      try { window.localStorage.setItem('path28-assistant-launcher-position-v1', JSON.stringify(drag.lastPosition)); } catch {}
    }
  }

  function finishLauncherDrag(event) {
    if (event.pointerType === 'touch') return;
    persistLauncherDrag(event.pointerId);
  }

  function finishLauncherTouch() {
    persistLauncherDrag('touch');
  }

  async function openAssistantDialog() {
    if (dialogOpen || dialogLoading) return;
    if (AssistantDialog) {
      setDialogOpen(true);
      return;
    }
    setDialogLoading(true);
    try {
      const module = await import('./GlobalAssistantDialog.jsx');
      setAssistantDialog(() => module.default);
      setDialogOpen(true);
    } catch (error) {
      console.error('Assistant dialog could not be loaded', error);
    } finally {
      setDialogLoading(false);
    }
  }

  function handleLauncherClick() {
    if (suppressLauncherClickRef.current) {
      suppressLauncherClickRef.current = false;
      return;
    }
    void openAssistantDialog();
  }

  const handleDialogOpenChange = useCallback((nextOpen) => {
    if (!nextOpen) setDialogOpen(false);
    onOpenChange?.(nextOpen);
  }, [onOpenChange]);

  if (!visible || screen === 'bookReader') return null;

  return (
    <>
      <button
        ref={launcherRef}
        className={`globalAssistantLauncher globalAssistantLauncherDraggable${launcherPosition ? ' globalAssistantLauncherPositioned' : ''}`}
        type="button"
        style={launcherPosition ? { left: launcherPosition.x, top: launcherPosition.y, right: 'auto', bottom: 'auto' } : undefined}
        onPointerDown={startLauncherDrag}
        onPointerMove={moveLauncher}
        onPointerUp={finishLauncherDrag}
        onPointerCancel={finishLauncherDrag}
        onTouchStart={startLauncherTouch}
        onTouchMove={moveLauncherTouch}
        onTouchEnd={finishLauncherTouch}
        onTouchCancel={finishLauncherTouch}
        draggable={false}
        onClick={handleLauncherClick}
        aria-label="باز کردن دستیار مسیر۲۸"
        aria-description="برای جابه‌جایی، دکمه را بکشید؛ برای باز کردن، یک‌بار لمس کنید."
        aria-haspopup="dialog"
        aria-expanded={dialogOpen}
        aria-busy={dialogLoading}
      >
        <AppIcon name="message" size={20} />
        <span>دستیار</span>
      </button>
      {dialogOpen && AssistantDialog && (
        <Suspense fallback={null}>
          <AssistantDialog
            {...props}
            initialOpen={false}
            openRequestId={1}
            externalLauncherRef={launcherRef}
            onOpenChange={handleDialogOpenChange}
          />
        </Suspense>
      )}
    </>
  );
}
