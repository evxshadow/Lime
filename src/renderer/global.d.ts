import type { LimeApi } from '../shared/ipc';

declare global {
  interface Window {
    lime: LimeApi;
  }
}

export {};
