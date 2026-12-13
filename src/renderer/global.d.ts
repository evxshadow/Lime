import type { LimeApi } from '../shared/ipc';

declare global {
  interface Window {
    lime: LimeApi;
  }
}

declare module '*.png' {
  const src: string;
  export default src;
}

declare module '*.jpg' {
  const src: string;
  export default src;
}

declare module '*.webp' {
  const src: string;
  export default src;
}

export {};
