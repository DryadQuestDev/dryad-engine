// ── Koi-Koi Plugin Types ──

/** The four ranks the rules know: their points are fixed (20, 10, 5, 1); a deck names them. */
type KoikoiRank = 'bright' | 'animal' | 'ribbon' | 'chaff';

/** 'p' = the player, 'a' = the opponent. */
type KoikoiSide = 'p' | 'a';

/** A suit of a deck: four cards share it, and a card takes another of its suit. */
type KoikoiSuit = {
    id: string;
    name?: string;
    /** Drawn on cards without a picture: an emoji or a short word. */
    symbol?: string;
    /** The suit's stripe on its cards. */
    color?: string;
};

/** A Decks tab entry: the names a game gives to the fixed rules. */
type KoikoiDeck = {
    id: string;
    name?: string;
    suits?: KoikoiSuit[];
    bright_name?: string;
    bright_symbol?: string;
    animal_name?: string;
    animal_symbol?: string;
    ribbon_name?: string;
    ribbon_symbol?: string;
    chaff_name?: string;
    chaff_symbol?: string;
    /** The button that ends the hand and scores; default "Stop". */
    stop_label?: string;
    /** The button that plays on for more; default "Koi-Koi". */
    continue_label?: string;
    /** What the deck calls its scoring sets, for the tray; default "Sets". */
    sets_label?: string;
    /** The dealt wins: all four cards of a suit, and four pairs. */
    four_of_a_suit_name?: string;
    four_pairs_name?: string;
    card_back?: string;
};

/** A Cards tab entry. */
type KoikoiCard = {
    id: string;
    deck: string;
    suit: string;
    rank: KoikoiRank;
    name?: string;
    /** The card's picture; empty = drawn with its symbols. */
    image?: string;
    /** A small symbol drawn on the card without a picture. */
    symbol?: string;
    /** Tags count sets can count or skip (rain, poetry…). */
    tags?: string[];
    /** It also counts as a card of this rank (the sake cup counts as chaff too). */
    also_rank?: KoikoiRank | '';
};

/** A Sets tab entry: one scoring set. */
type KoikoiSet = {
    id: string;
    deck: string;
    name?: string;
    points: number;
    /** count: N cards of a rank or tag; all: every listed card. */
    kind: 'count' | 'all';
    rank?: KoikoiRank;
    tag?: string;
    min?: number;
    per_extra?: number;
    exclude_tag?: string;
    require_tag?: string;
    cards?: string[];
    /** Sets this one drops when both are made. */
    replaces?: string[];
    /** Default true: listed in the progress tray. */
    in_tray?: boolean;
};

/** An Opponents tab entry. */
type KoikoiOpponent = {
    id: string;
    name?: string;
    /** Empty = the Config tab's deck. */
    deck?: string;
    /** A character template whose face shows at the table. */
    character?: string;
    /** A picture in place of the character's face. */
    image?: string;
    /** She stops once her sets are worth this much; 1 = at once. */
    stop_at?: number;
    /** Ranks or tags she chases. */
    prefers?: string[];
    /** Percent of plays she makes at random. */
    mistakes?: number;
};

/** The Config tab. */
type KoikoiConfig = {
    deck?: string;
    hands_per_match?: number;
    continue_rule?: 'every_new_set' | 'once_per_hand';
    double_at?: number;
    double_after_continue?: boolean;
    dealer_point?: number;
    dealt_wins?: boolean;
    dealt_points?: number;
    unlock_items?: string[];
    coach_first_match?: boolean;
    background?: string;
    sound_play?: string;
    sound_take?: string;
    sound_set?: string;
    sound_win?: string;
    sound_lose?: string;
};

/** The rules a match plays by, from the Config tab. */
type KoikoiRules = {
    handsPerMatch: number;
    continueRule: 'every_new_set' | 'once_per_hand';
    doubleAt: number;
    doubleAfterContinue: boolean;
    dealerPoint: number;
    dealtWins: boolean;
    dealtPoints: number;
};

type KoikoiScoredSet = { id: string; name: string; points: number };
type KoikoiScore = { sets: KoikoiScoredSet[]; total: number };

type KoikoiPhase = 'idle' | 'play' | 'flip' | 'pick' | 'decide' | 'hand-over' | 'match-over';

type KoikoiHandEnd = {
    handNo: number;
    winner: KoikoiSide;
    points: number;
    /** stop: the winner stopped; out: the cards ran out (the dealer's point); dealt: a dealt win; forced: the debug tab. */
    reason: 'stop' | 'out' | 'dealt' | 'forced';
    sets: KoikoiScoredSet[];
    dealt: string | null;
    /** worth: 7 or more; continued: the loser had played on. */
    doubled: string[];
};

type KoikoiMatchState = {
    handNo: number;
    hands: number;
    dealer: KoikoiSide;
    turn: KoikoiSide;
    phase: KoikoiPhase;
    hand: Record<KoikoiSide, string[]>;
    table: string[];
    deck: string[];
    pile: Record<KoikoiSide, string[]>;
    continued: Record<KoikoiSide, number>;
    best: Record<KoikoiSide, number>;
    totals: Record<KoikoiSide, number>;
    /** The card just flipped: waiting for a pick, or laid on the table. */
    flipped: string | null;
    last: KoikoiHandEnd | null;
    result: KoikoiOutcome | null;
};

type KoikoiOutcome = 'won' | 'lost' | 'draw';

type KoikoiEvent =
    | { type: 'deal'; handNo: number; dealer: KoikoiSide }
    | { type: 'play' | 'flip'; who: KoikoiSide; card: string; took: string[] | null }
    | { type: 'sets'; who: KoikoiSide; sets: KoikoiScoredSet[]; total: number }
    | { type: 'continue'; who: KoikoiSide; total: number }
    | ({ type: 'hand-end' } & KoikoiHandEnd)
    | { type: 'match-end'; result: KoikoiOutcome; totals: Record<KoikoiSide, number>; forfeit?: boolean };

/** A card played from a hand or flipped from the deck. */
type KoikoiMoveEvent = Extract<KoikoiEvent, { type: 'play' | 'flip' }>;

type KoikoiMatchOptions = {
    cards: KoikoiCard[];
    sets: KoikoiSet[];
    rules?: Partial<KoikoiRules>;
    rng?: () => number;
    firstDealer?: KoikoiSide;
    onEvent?: (e: KoikoiEvent) => void;
};

type KoikoiMatch = {
    state: KoikoiMatchState;
    rules: KoikoiRules;
    score: (pile: string[]) => KoikoiScore;
    matches: (id: string) => string[];
    stopValue: () => { sets: KoikoiScoredSet[]; total: number; points: number; doubled: string[] };
    start: () => boolean;
    deal: () => boolean;
    play: (id: string, target?: string) => boolean;
    flip: () => boolean;
    pick: (target: string) => boolean;
    decide: (choice: 'stop' | 'continue') => boolean;
    forceHand: (winner: KoikoiSide, points?: number) => boolean;
    forfeit: () => boolean;
    card: (id: string) => KoikoiCard | undefined;
};

/** How the screen animates one move: where a card new to the screen comes from, what it passes over, and timing. */
type KoikoiMovePlan = {
    origin?: (id: string) => DOMRect | null;
    via?: (id: string) => DOMRect | null;
    /** Fraction of the move a taken card waits before it follows to the pile. */
    hold?: (id: string) => number;
    delay?: (id: string) => number;
    duration?: (id: string) => number;
    /** Also fly the opponent's card backs out of the deck (a deal). */
    backs?: boolean;
    backDelay?: (i: number) => number;
};

/** Saved per opponent. */
type KoikoiRecord = { played: number; won: number; lost: number; drawn: number; last: KoikoiOutcome | '' };

/** What koikoi_end reports. */
type KoikoiResult = {
    result: KoikoiOutcome;
    player: number;
    opponent: number;
    hands: number;
    forfeit: boolean;
};

/** The open match, shared by main.mjs, the screen and the debug tab. Transient: saves are off while it is open. */
type KoikoiSession = {
    opponent: KoikoiOpponent;
    /** Her name and picture at the table. */
    name: string;
    image: string;
    deck: KoikoiDeck;
    cards: KoikoiCard[];
    sets: KoikoiSet[];
    rules: KoikoiRules;
    coach: boolean;
    background: string;
    sceneId: string | null;
    prev: { disableSaves: any; blockInventory: any; hideEvents: any; gameState: any; showCharacterList: any };
};

type KoikoiHooks = {
    end: (result: KoikoiResult) => void;
    event: (e: KoikoiEvent) => void;
    coached: () => void;
    sound: (key: 'play' | 'take' | 'set' | 'win' | 'lose') => void;
};

type KoikoiScreenHandle = {
    match: KoikoiMatch;
    /** End the hand now with this winner: the debug tab's win and lose. */
    force: (winner: KoikoiSide) => void;
    leave: () => void;
    reveal: (on: boolean) => void;
    revealed: () => boolean;
};

type KoikoiStartOptions = {
    opponent: string;
    /** Let the scene that opened it go on when the match closes. */
    resume?: boolean;
};

type KoikoiService = {
    /** Open a match against an opponent; false when it did not open. */
    start(opts: KoikoiStartOptions): Promise<boolean>;
    isActive(): boolean;
    /** Leave the open match: it counts as a loss. */
    stop(): void;
    getRecord(opponent: string): KoikoiRecord;
    getRecords(): Record<string, KoikoiRecord>;
    /** Forget one opponent's record, or all with no id. */
    resetRecord(opponent?: string): void;
    getOpponent(id: string): KoikoiOpponent | null;
    /** The deck, its cards and sets: the Config tab's, or the one named. */
    getDeck(id?: string): { deck: KoikoiDeck | null; cards: KoikoiCard[]; sets: KoikoiSet[] };
    /** Score a pile of card ids with a deck's sets. */
    score(pile: string[], deckId?: string): KoikoiScore;
    /** The deck's problems, [] when it can be played. */
    checkDeck(id?: string): string[];
};

interface Game {
    getService(id: 'koikoi'): KoikoiService;
}
