import jsQR from "jsqr";

export type Watching = {
  readonly show: (video: HTMLVideoElement) => void;
  readonly seen: (video: HTMLVideoElement) => string | null;
  readonly stop: () => void;
};

export type Opened =
  | { readonly kind: "open"; readonly watching: Watching }
  | { readonly kind: "refused" }
  | { readonly kind: "missing" };

export type Camera = { readonly open: () => Promise<Opened> };

export const NO_CAMERA: Camera = { open: async () => ({ kind: "missing" }) };

export type CameraPage = {
  readonly isSecureContext: boolean;
  readonly navigator: Navigator;
};

const REFUSALS: ReadonlySet<string> = new Set([
  "NotAllowedError",
  "SecurityError",
]);

const FRAME_MOST = 640;

const seenIn = (
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
): string | null => {
  const { videoWidth, videoHeight } = video;
  if (videoWidth === 0 || videoHeight === 0) return null;
  const scale = Math.min(1, FRAME_MOST / Math.max(videoWidth, videoHeight));
  const width = Math.round(videoWidth * scale);
  const height = Math.round(videoHeight * scale);
  canvas.width = width;
  canvas.height = height;
  const drawn = canvas.getContext("2d", { willReadFrequently: true });
  if (drawn === null) return null;
  drawn.drawImage(video, 0, 0, width, height);
  return (
    jsQR(drawn.getImageData(0, 0, width, height).data, width, height, {
      inversionAttempts: "attemptBoth",
    })?.data ?? null
  );
};

const watchingOf = (stream: MediaStream): Watching => {
  let canvas: HTMLCanvasElement | null = null;
  return {
    show: (video) => {
      video.srcObject = stream;
    },
    seen: (video) => {
      canvas ??= video.ownerDocument.createElement("canvas");
      return seenIn(canvas, video);
    },
    stop: () => stream.getTracks().forEach((track) => track.stop()),
  };
};

export const pageCamera = (page: CameraPage): Camera => ({
  open: async () => {
    const media = page.isSecureContext
      ? page.navigator.mediaDevices
      : undefined;
    if (media === undefined || typeof media.getUserMedia !== "function")
      return { kind: "missing" };
    try {
      return {
        kind: "open",
        watching: watchingOf(
          await media.getUserMedia({
            video: { facingMode: "environment" },
            audio: false,
          }),
        ),
      };
    } catch (error) {
      return error instanceof Error && REFUSALS.has(error.name)
        ? { kind: "refused" }
        : { kind: "missing" };
    }
  },
});
