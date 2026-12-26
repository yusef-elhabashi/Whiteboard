import type { WhiteboardApi } from '../shared/types';
declare global {
  interface Window { api: WhiteboardApi }
}
export {};
