export interface PitchRecordingSession {
  stream: MediaStream;
  recorder: MediaRecorder;
  mimeType: string;
  extension: 'mp4' | 'webm';
  stop: () => void;
}

export function selectSupportedRecorderMimeType(): {
  mimeType: string;
  extension: 'mp4' | 'webm';
} {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm' };
  }

  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
  ];

  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }

  return { mimeType: '', extension: 'webm' };
}

export function triggerVideoDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function startTabPitchCapture(callbacks: {
  onSaved: (filename: string) => void;
  onUserEndedShare: () => void;
  onError: (message: string) => void;
}): Promise<PitchRecordingSession | null> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getDisplayMedia !== 'function'
  ) {
    callbacks.onError(
      'Tab video capture is not supported in this browser environment.'
    );
    return null;
  }

  let stream: MediaStream | null = null;
  try {
    const constraints: DisplayMediaStreamOptions & {
      preferCurrentTab?: boolean;
      selfBrowserSurface?: string;
    } = {
      video: {
        displaySurface: 'browser',
        frameRate: { ideal: 30, max: 60 },
      } as MediaTrackConstraints,
      audio: true,
      preferCurrentTab: true,
      selfBrowserSurface: 'include',
    };

    try {
      stream = await navigator.mediaDevices.getDisplayMedia(constraints);
    } catch (err) {
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotSupportedError' || errName === 'TypeError') {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: 'browser', frameRate: 30 } as MediaTrackConstraints,
          audio: false,
        });
      } else {
        throw err;
      }
    }
  } catch (err) {
    const errName = err instanceof DOMException ? err.name : '';
    if (errName === 'NotAllowedError' || errName === 'AbortError') {
      callbacks.onError(
        'Screen capture was cancelled or blocked by browser/iframe permissions.'
      );
    } else {
      callbacks.onError(
        'Unable to start screen recording. Try opening the app in a full browser tab.'
      );
    }
    return null;
  }

  if (typeof MediaRecorder === 'undefined') {
    stream.getTracks().forEach((t) => t.stop());
    callbacks.onError('MediaRecorder API is unavailable in this browser.');
    return null;
  }

  const { mimeType, extension } = selectSupportedRecorderMimeType();
  const chunks: BlobPart[] = [];

  let recorder: MediaRecorder;
  try {
    recorder = mimeType
      ? new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: 4_500_000,
        })
      : new MediaRecorder(stream);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  let savedTriggered = false;
  let tracksStopped = false;

  const cleanupTracks = () => {
    if (tracksStopped) return;
    tracksStopped = true;
    stream?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // Ignore already-stopped track errors
      }
    });
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  recorder.onerror = () => {
    cleanupTracks();
    callbacks.onError('Recording encountered a stream encoding error.');
  };

  recorder.onstop = () => {
    cleanupTracks();
    if (savedTriggered) return;
    savedTriggered = true;

    const actualType = recorder.mimeType || mimeType || 'video/webm';
    const finalExt = actualType.includes('mp4') ? 'mp4' : extension;
    const filename = `AresNav-v2-NASA-Demo.${finalExt}`;

    if (chunks.length > 0) {
      const blob = new Blob(chunks, { type: actualType });
      triggerVideoDownload(blob, filename);
      callbacks.onSaved(filename);
    } else {
      callbacks.onError('No video frames were captured.');
    }
  };

  const videoTrack = stream.getVideoTracks()[0];
  if (videoTrack) {
    videoTrack.addEventListener('ended', () => {
      callbacks.onUserEndedShare();
    });
  }

  recorder.start(250);

  const stop = () => {
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        cleanupTracks();
      }
    } else {
      cleanupTracks();
    }
  };

  return {
    stream,
    recorder,
    mimeType: recorder.mimeType || mimeType,
    extension,
    stop,
  };
}
