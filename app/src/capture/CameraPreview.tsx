import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { Icon } from '../ui/icons';
import { CAMERA_FAILURE_MESSAGES } from './camera';
import type { useCamera } from './useCamera';

const BUTTON = 'rounded-lg px-4 py-2.5 text-sm font-medium transition-colors';

export function CameraPreview({
  camera,
  videoRef,
  overlay,
  badges,
  controls,
  onStart,
  maxHeight = '58vh',
}: {
  camera: ReturnType<typeof useCamera>;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Drawn over the live video, e.g. the outline of a detected card. */
  overlay?: ReactNode;
  /** Drawn over the camera whether it runs or not, e.g. the card counter. */
  badges?: ReactNode;
  /** More buttons beside Stop camera while the camera runs. */
  controls?: ReactNode;
  /** Called inside the Start camera tap, e.g. to unlock sound. */
  onStart?: () => void;
  /** The tallest the running camera may be, as a CSS length: the scanner leaves room for what it shows around it. */
  maxHeight?: string;
}) {
  const { state, start, stop, torch, setTorchOn } = camera;
  const stream = state.status === 'live' ? state.stream : null;
  // The camera's own shape, once it reports it; 3:4 until then.
  const [videoSize, setVideoSize] = useState({ width: 3, height: 4 });
  const measure = () => {
    const video = videoRef.current;
    if (video?.videoWidth && video.videoHeight) setVideoSize({ width: video.videoWidth, height: video.videoHeight });
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.srcObject = stream;
    return () => {
      video.srcObject = null;
    };
  }, [stream, videoRef]);

  return (
    <section aria-label="Camera" className="flex flex-col gap-3">
      {/*
        Short until the camera runs, so whatever is below (a photo's result) stays in view. Then
        exactly the camera's picture, uncropped: what the scanner reads is what the user sees, so a
        card that looks whole on screen is whole in the frame (a portrait 1080p picture shown in a
        3:4 box hid its top and bottom).
      */}
      <div
        className={`relative mx-auto overflow-hidden rounded-[1.375rem] bg-black ${stream ? 'max-w-full' : 'h-72 w-full'}`}
        style={
          stream
            ? { aspectRatio: `${videoSize.width} / ${videoSize.height}`, height: 'auto', maxHeight, width: `min(100%, calc(${maxHeight} * ${videoSize.width / videoSize.height}))` }
            : undefined
        }
      >
        <video
          ref={videoRef}
          data-testid="camera-video"
          autoPlay
          muted
          playsInline
          onLoadedMetadata={measure}
          onResize={measure}
          className={`h-full w-full object-contain ${stream ? '' : 'hidden'}`}
        />
        {stream && overlay}
        {badges}
        {stream && torch.supported && (
          <button
            type="button"
            aria-label="Flashlight"
            aria-pressed={torch.on}
            onClick={() => void setTorchOn(!torch.on)}
            className={`absolute right-3 bottom-3 flex size-12 items-center justify-center rounded-full transition-colors ${
              torch.on ? 'bg-amber-300 text-zinc-950' : 'bg-black/70 text-white hover:bg-black/80'
            }`}
          >
            <Icon name="flashlight" />
          </button>
        )}
        {!stream && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 pt-20 text-center">
            {state.status === 'failed' ? (
              <p role="alert" className="max-w-sm text-sm text-amber-300">
                {CAMERA_FAILURE_MESSAGES[state.failure]}
              </p>
            ) : (
              <p className="max-w-sm text-sm text-zinc-400">
                Video stays on this device. Nothing is uploaded.
              </p>
            )}
            <button
              type="button"
              onClick={() => {
                onStart?.();
                void start();
              }}
              disabled={state.status === 'requesting'}
              className={`${BUTTON} min-h-12 bg-accent px-6 text-base font-semibold text-accent-ink hover:bg-accent-strong disabled:opacity-60`}
            >
              {state.status === 'requesting'
                ? 'Waiting for permission…'
                : state.status === 'failed'
                  ? 'Try again'
                  : 'Start camera'}
            </button>
          </div>
        )}
      </div>
      {stream && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={stop} className="min-h-10 rounded-full bg-zinc-800 px-4 text-sm font-medium text-zinc-100 hover:bg-zinc-700">
            Stop camera
          </button>
          {controls}
        </div>
      )}
    </section>
  );
}
