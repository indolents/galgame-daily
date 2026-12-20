import type {WishState} from './wishlist';
import type {HubState} from './galgame';
export type JobStatus = 'queued' | 'running' | 'paused' | 'completed' | 'partial' | 'failed' | 'cancelled';
export interface Favorite { id: string; title: string; forum: string; url: string; }
export interface Reply { id: string; author: string; avatar: string; html: string; time: string; }
export interface Floor { id: string; number: number; author: string; authorId: string; avatar: string; html: string; time: string; isOp: boolean; replyCount: number; replies: Reply[]; }
export interface Post extends Favorite { author: string; savedAt: string; updatedAt: string; pageCount: number; completedPages: number[]; floors: Floor[]; warnings: string[]; complete: boolean; cover?: string; }
export interface Job { id: string; tool: string; postId: string; title: string; forum?: string; status: JobStatus; phase: string; progress: number; pages: number; page: number; error?: string; createdAt: string; updatedAt: string; }
export interface Settings { scene: string; appearance: 'auto' | 'light' | 'dark'; birthday: string; fontSize: number; imageFit: 'contain' | 'cover'; requestDelay: number; }
export interface Scene { id: string; name: string; image: string; kind: 'season' | 'festival' | 'custom'; calendar?: 'solar' | 'lunar'; month?: number; day?: number; before?: number; after?: number; priority?: number; nightImage?: string; }
export interface TrackerConfig { enabled:boolean; intervalMinutes:number; initialDays:number; dailyTokens:number; model:string; dshPath:string; titlePrompt:string; contentPrompt:string; includePinned:boolean; }
export interface TrackerRecommendation { id:string;title:string;createdAt:number;category:string;summary:string;reason:string;reportedAt:number;floorCount:number;filtered:number;readAt?:number;deletedAt?:number; }
export interface TrackerState { config:TrackerConfig;running:boolean;phase:string;lastError:string;checkpoint:number;ranges:{from:number;to:number}[];scan:{from:number;to:number;page:number;discovered:number}|null;pending:number;errors:{id:string;title:string;error:string}[];recommendations:TrackerRecommendation[];recentSkipped:{id:string;title:string;reason:string}[];usage:number;uncertainCall:boolean;pendingCall?:{stage:string;title:string;failed:boolean;reason?:string;startedAt:number};scanFinishedAt?:number;lastFinishedAt?:number;connection?:{ok:boolean;version:string;at:string}; }
export interface AppState { settings: Settings; favorites: Favorite[]; favoritesSyncedAt?: string; posts: Omit<Post, 'floors'>[]; jobs: Job[]; account: { loggedIn: boolean; name?: string }; scenes: Scene[]; activeScene: string; activeAppearance: 'light' | 'dark'; dataPath: string; tools: ToolManifest[]; version: string; syncing?: boolean; syncProgress?: {page:number;pages:number;count:number}; tracker?:TrackerState; galgameHub?:HubState; wishlist?:WishState; windowActive?:boolean; }
export interface NavigationItem { id: string; name: string; icon: string; }
export interface ToolManifest { id: string; name: string; version: string; icon: string; description: string; pages: NavigationItem[]; }
export interface ToolboxBridge {
  state(): Promise<AppState>;
  command<T = unknown>(tool: string, action: string, payload?: unknown): Promise<T>;
  settings(value: Partial<Settings>): Promise<Settings>;
  readPost(id: string): Promise<Post>;
  login(): Promise<void>;
  logout(): Promise<void>;
  openExternal(url: string): Promise<void>;
  openData(): Promise<void>;
  importTheme(): Promise<{ cancelled?: boolean; name?: string }>;
  exportPost(id: string): Promise<{ cancelled?: boolean; path?: string }>;
  subscribe(listener: () => void): () => void;
}
declare global { interface Window { toolbox: ToolboxBridge; } }
