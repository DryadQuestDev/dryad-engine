// ── Fishing Plugin Types ──

/** How a rarity fights (fishing-sim.mjs RARITY). */
type FishRarity = {
    /** Pull strength. */
    s: number;
    /** Shadow length, 1 = a common fish. */
    size: number;
    /** Seconds between thrashes [min, max]. */
    every: [number, number];
    /** Thrash length in seconds [min, max]. */
    len: [number, number];
    /** Nibbles before the bite [min, max]. */
    nib: [number, number];
};

/** One of a spot's fish, with its item rarity. */
/** junk: the item's fishing_junk trait; it comes up limp. */
type FishingCatchEntry = { id: string; weight: number; rarity: string; junk?: boolean };

/** A Spots tab entry: one fishing spot. */
type FishingSpot = {
    id: string;
    name?: string;
    /** Asset id of the background; empty = the room's default asset. */
    background?: string;
    /** The water's outline: x1, y1, x2, y2… in fractions of the background (0–1). */
    water_area?: number[];
    /** Pool entry id rolled once, on the first visit, in weight mode: each fish picks one row by its weight. */
    pool?: string;
    /** How many fish the pool rolls, at least and at most; empty = the Config tab's. */
    fish_min?: number;
    fish_max?: number;
    /** Pool entry id rolled once in chance mode on top of the pool: guaranteed (chance 100) or lucky extras. */
    bonus_pool?: string;
};

/** The Config tab. */
type FishingConfig = {
    /** How many fish a spot's pool rolls, at least and at most, unless the spot sets its own. Default 3 to 5. */
    fish_min?: number;
    fish_max?: number;
    /** Default true. */
    rod_required?: boolean;
    /** Empty = the plugin's fishing_rod. */
    rods?: string[];
    /** Default true: every cast uses one bait. */
    bait_required?: boolean;
    /** In the order they are used. Empty = the plugin's fishing_bait. */
    bait?: string[];
    coach_first_fish?: boolean;
    /** The fishing screen's rod picture: butt bottom-right, tip top-left, trimmed. Empty = the drawn rod. */
    rod_image?: string;
    /** The fishing screen's bobber picture: upright, centred, trimmed. Empty = the drawn bobber. */
    bobber_image?: string;
    sound_cast?: string;
    sound_splash?: string;
    sound_bite?: string;
    sound_reel?: string;
    sound_snap?: string;
    sound_catch?: string;
};

type FishingStartOptions = {
    /** Spots tab id. */
    spot: string;
    /** Move a running scene on when the screen closes, as the fish action does. */
    resume?: boolean;
};

/** Fish hooked at a spot, and how many it gives. */
/** A fished spot: the fish still there (escapes included), the ones landed there, and how many escapes there were. */
type FishingSpotUse = { stock: string[]; caught: string[]; lost: number };

/** What fishing_end reports. */
type FishingResult = {
    /** Item ids caught, in order. */
    caught: string[];
    /** Fish hooked and lost. */
    lost: number;
    /** Fish the spot still has. */
    fishLeft: number;
    /** Bait used up, one per cast. */
    baitUsed: number;
};

/** The open session (fishing-session.mjs). */
type FishingSession = {
    spot: string;
    coach: boolean;
    polygon: [number, number][];
    background: string;
    imageWidth: number;
    imageHeight: number;
    /** The spot's fish when the screen opened. */
    stock: FishingCatchEntry[];
    /** Fish the spot ever had: still there and landed. */
    maxFish: number;
    /** Every cast uses a bait (false when the game needs none). */
    bait: boolean;
    baitUsed: number;
    caught: string[];
    lost: number;
    sceneId: string | null;
    prev: { disableSaves: any; blockInventory: any; hideEvents: any; gameState: any };
};

type FishingHooks = {
    land(id: string): { item: Item | null; isNew: boolean };
    lose(id: string, reason: 'snap' | 'escape'): void;
    hooked(id: string): void;
    coached(): void;
    end(): void;
    hasBait(): boolean;
    useBait(): boolean;
    baitCount(): number;
    baitImage(): string;
    /** Every fish landed at the open spot, this visit and before. */
    spotCaught(): string[];
};

type FishingSimOptions = {
    polygon: [number, number][];
    /** Background width / height. */
    aspect: number;
    /** The spot's fish, in the order they may swim in. */
    stock: FishingCatchEntry[];
    /** Every cast calls use(); with none left (has() false) the session ends. Null = no bait. */
    bait?: { has(): boolean; use(): boolean } | null;
    coach?: boolean;
    rand?: () => number;
    onEvent?: (type: string, data: any) => void;
};

type FishingSimState = {
    phase: 'aim' | 'flying' | 'wait' | 'bite' | 'reel' | 'msg' | 'card' | 'done';
    stock: FishingCatchEntry[];
    fishLeft: number;
    caught: string[];
    lost: number;
    shadows: any[];
    bob: [number, number] | null;
    fly: { t: number } | null;
    waitT: number;
    target: any;
    biteT: number;
    hooked: any;
    holding: boolean;
    frozen: boolean;
    paused: boolean;
    msgT: number;
    t: number;
    hint: string;
    hintNow: boolean;
    coach: boolean;
    view: { l: number; t: number; r: number; b: number } | null;
    shore: [number, number];
};

type FishingService = {
    /** Open the fishing screen. Resolves false when it did not open (no such spot, fished out, no rod or bait, a listener said no). */
    start(opts: FishingStartOptions): Promise<boolean>;
    isActive(): boolean;
    /** Stop fishing as the ✕ does: a fish on the line is lost. */
    stop(): void;
    /** Fish the spot has left, or null when it was never fished. */
    getFishLeft(spot: string): number | null;
    getSpots(): Record<string, FishingSpotUse>;
    /** Roll a never-fished spot's pool now, as its first visit does. Returns its fish, or null for an unknown spot or one with no pool. */
    rollSpot(spot: string): string[] | null;
    /** Land one fish of the spot with no fight (unset = the next one): it leaves the spot, fires fish_caught and goes into the bag, and leaves the water too while the screen is open there. Null when the spot has no such fish or it is on the hook. */
    catchFish(spot: string, itemId?: string): Item | null;
    /** Forget a spot: the next visit rolls its pool again. */
    resetSpot(spot: string): void;
    /** True when the party carries one of the Config tab's rods, or the tab names none. */
    hasRod(): boolean;
    /** True when the party carries bait, or the game needs none. */
    hasBait(): boolean;
    /** Bait the party carries, all kinds together. */
    getBaitCount(): number;
    getSpot(id: string): FishingSpot | null;
};

// ── Service overloads (declaration merging) ──
interface Game {
    getService(id: 'fishing'): FishingService;
}

// ── Emitter overloads ──
interface GameEvents {
    /** Before the fishing screen opens; return false to keep it closed. */
    fishing_start: (spot: string) => boolean | void;
    /** A fish took the hook. */
    fish_hooked: (itemId: string, spot: string) => void;
    /** A fish was landed, before it goes into the bag; return false to keep it out. */
    fish_caught: (item: Item, spot: string) => boolean | void;
    /** A hooked fish got away. */
    fish_lost: (itemId: string, spot: string, reason: 'snap' | 'escape') => void;
    /** After the screen closed and the game state came back. */
    fishing_end: (spot: string, result: FishingResult) => void;
}
