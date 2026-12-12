import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, Smartphone, X } from 'lucide-react';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (file: File) => void;
}

export function CameraCaptureModal({ isOpen, onClose, onCapture }: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCameraError(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Live camera preview is unavailable in this browser context (HTTPS or localhost required). Use Native Camera below.',
        );
        return;
      }

      setIsStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (err) {
        const message =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access or use Native Camera below.'
            : 'Unable to access camera stream. Use Native Camera below to take a photo.';
        setCameraError(message);
      } finally {
        setIsStarting(false);
      }
    },
    [stopStream],
  );

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setCapturedFile(null);
      setCameraError(null);
      return;
    }
    if (!capturedFile) {
      void startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [isOpen, facingMode, capturedFile, startCamera, stopStream]);

  useEffect(() => {
    if (!capturedFile) {
      setCapturedPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(capturedFile);
    setCapturedPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [capturedFile]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  function handleSnapFrame() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const file = new File([blob], `camera_capture_${stamp}.jpg`, { type: 'image/jpeg' });
        stopStream();
        setCapturedFile(file);
      },
      'image/jpeg',
      0.92,
    );
  }

  function handleConfirm() {
    if (!capturedFile) return;
    onCapture(capturedFile);
    setCapturedFile(null);
    onClose();
  }

  function handleNativeFile(file: File | null) {
    if (!file) return;
    stopStream();
    onCapture(file);
    setCapturedFile(null);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ms-panel w-full max-w-lg p-4 flex flex-col gap-3 border-[var(--ms-border-strong)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--ms-border-subtle)] pb-2.5">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-sky-400" />
            <h2 id="camera-modal-title" className="text-sm font-semibold text-[#efece3]">
              Camera Capture
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ms-btn-ghost p-1"
            aria-label="Close camera capture"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleNativeFile(e.target.files?.[0] ?? null)}
        />

        <div className="relative aspect-[4/3] w-full overflow-hidden rounded border border-[var(--ms-border-strong)] bg-black flex items-center justify-center">
          {capturedPreviewUrl ? (
            <img
              src={capturedPreviewUrl}
              alt="Captured preview"
              className="h-full w-full object-contain"
            />
          ) : cameraError ? (
            <div className="p-4 text-center text-xs text-amber-200 max-w-xs leading-relaxed">
              {cameraError}
            </div>
          ) : (
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className="h-full w-full object-contain"
            />
          )}

          {isStarting && !capturedPreviewUrl && !cameraError && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs font-mono text-slate-300">
              Starting camera…
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {capturedFile ? (
            <>
              <button
                type="button"
                onClick={() => setCapturedFile(null)}
                className="ms-btn-secondary text-xs py-2 px-3"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Retake</span>
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="ms-btn-primary text-xs py-2 px-4 flex-1 sm:flex-none"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Use Photo ({(capturedFile.size / 1024).toFixed(0)} KB)</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                  }
                  disabled={Boolean(cameraError) || isStarting}
                  className="ms-btn-secondary text-xs py-2 px-2.5"
                  title="Switch front/rear camera"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Flip</span>
                </button>
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="ms-btn-secondary text-xs py-2 px-2.5"
                  title="Open device native camera app (mobile/PWA)"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Native Camera</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleSnapFrame}
                disabled={Boolean(cameraError) || isStarting}
                className="ms-btn-primary text-xs py-2 px-4"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Capture Photo</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
