export type UpdaterState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'dev-mode'
  | 'error';

export interface UpdaterStatusPayload {
  state: UpdaterState;
  version?: string;
  releaseNotes?: string;
  percent?: number;
  bytesPerSecond?: number;
  transferred?: number;
  total?: number;
  message?: string;
}

export interface CutFlowDesktopAPI {
  isElectron: boolean;
  platform: string;
  getVersion: () => Promise<string>;
  getPathForFile?: (file: File) => string;
  openExternalFile?: (payload: {
    filePath?: string;
    fileName?: string;
    bytes?: Uint8Array;
  }) => Promise<{ ok: boolean; error?: string }>;
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  onMaximizedChanged: (callback: (isMaximized: boolean) => void) => () => void;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  installUpdate: () => Promise<void>;
  onUpdaterStatus: (callback: (payload: UpdaterStatusPayload) => void) => () => void;
}

declare global {
  interface Window {
    cutflowDesktop?: CutFlowDesktopAPI;
  }
}
