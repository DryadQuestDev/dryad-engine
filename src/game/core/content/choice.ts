import { ComputedRef } from "vue";
import { Game } from "../../game";
import { devLogOn, devLogChoice } from "../../utils/devLog";
import { Global } from "../../../global/global";

interface ChoiceRequirement {
  isMet: () => boolean;
  hint?: () => string;
}

export class Choice {

  public id: string = "";
  public name: string = "";

  /**
   * Engine-authored label, as a locale key rather than a resolved string. The Dungeon a fabric
   * builds and the choices parked in `eventChoices` outlive a language switch, so a name resolved
   * at creation time would stay in the old language until the dungeon or the scene is re-entered.
   * `nameComputed` resolves this instead, inside the computed, where it tracks the locale map.
   */
  public nameKey?: string;
  public nameParams?: Record<string, string | number>;

  public params: Record<string, any> = {};

  /**
   * Where the story resumes after this choice's delayed action finishes (battle, exchange…).
   * Set on `~` branch choices that carry a delayed action: without it the resume falls
   * through to the row's FIRST branch instead of the one the player actually took.
   */
  public resumeSceneId?: string;

  public isVisible: ComputedRef<boolean>; //  if
  public isAvailable: ComputedRef<boolean>; // active

  /**
   * The `active` condition on its own, apart from the requirements, so `lockedHint` can tell what
   * locks the choice. Unset when nothing built one (the choice has no `active` lock of its own).
   */
  public activeCheck?: () => boolean;

  /** Added with `addRequirement`; `isAvailable` ANDs them onto the `active` condition. */
  private requirements: ChoiceRequirement[] = [];

  /**
   * Item menu only: locale string id shown when the player clicks this choice while it is grayed
   * out (e.g. "recipe_already_learned"). Without one the generic "items_no_use" shows.
   */
  public unavailableNotificationId?: string;

  /**
   * A synthetic `delayed_action` continue: its actions run ONCE and the story is expected to
   * move on afterwards (a battle, an overlay, a reward popup). Anything that parks the scene
   * on a popup instead of navigating leaves this choice live underneath, so without the latch
   * a repeated advance re-fires it — unlimited XP from a held Space bar.
   * Ordinary `>` choices are deliberately repeatable (one that doesn't navigate fires its
   * actions and stays on the paragraph), so they never set this.
   */
  public oneShot: boolean = false;

  private spent: boolean = false;

  public nameComputed: ComputedRef<string>;

  /**
   * Extra CSS class(es) on the choice's whole row — its number, hover arrow and label — where
   * `nameComputed` only reaches the label. A choice modifier sets it; a computed keeps it live.
   */
  public className?: ComputedRef<string> | string;


  public isChoiceAvailable(): boolean {
    // Handle both ComputedRef (from creation) and primitive boolean (Vue unwrapped)
    return typeof this.isAvailable === 'boolean'
      ? this.isAvailable
      : this.isAvailable.value;
  }

  /**
   * Lock the choice until `isMet` passes, on top of its `active` condition and any other
   * requirement. `hint` explains it when the player picks the locked choice; it is read at that
   * moment, so it can quote live numbers. Call it from a choice modifier: `isAvailable` reads the
   * list when it evaluates, and a requirement added after the choice is first shown is missed
   * until something the computed tracks changes.
   */
  public addRequirement(isMet: () => boolean, hint?: () => string): void {
    this.requirements.push({ isMet, hint });
  }

  /** Whether every requirement added with `addRequirement` is met. */
  public requirementsMet(): boolean {
    return this.requirements.every((req) => req.isMet());
  }

  /**
   * Why the choice is locked, as text for a notice: its `active_hint` param when it has one,
   * else the hints of the unmet requirements, one per line. Empty when neither its `active`
   * condition nor a requirement is what locks it (a gallery replay's lock).
   */
  public lockedHint(): string {
    const activeFails = this.activeCheck ? !this.activeCheck() : false;
    const unmet = this.requirements.filter((req) => !req.isMet());
    if (!activeFails && !unmet.length) {
      return '';
    }
    if (this.params.active_hint) {
      return String(this.params.active_hint);
    }
    return unmet.map((req) => req.hint?.() || '').filter(Boolean).join('<br>');
  }

  /**
   * Notify the player why the choice is locked, if `lockedHint` has a reason. A notice already
   * on screen is not repeated, so mashing the choice's number key stacks nothing.
   */
  public notifyLocked(): void {
    const hint = this.lockedHint();
    if (!hint) {
      return;
    }
    const game = Game.getInstance();
    const message = game.resolveString(hint, true).output;
    if (Global.getInstance().notifications.value.some((n) => n.message === message)) {
      return;
    }
    game.showNotification(message);
  }

  public isChoiceVisible(): boolean {
    // Same hazard as isChoiceAvailable: reached through Vue's reactive proxy the ref is
    // already unwrapped, reached raw it is a ComputedRef — and a ComputedRef is a truthy
    // object, so a bare `&& choice.isVisible` would always pass.
    return typeof this.isVisible === 'boolean'
      ? this.isVisible
      : this.isVisible?.value ?? true;
  }



  public do() {
    if (!this.isChoiceAvailable()) {
      this.notifyLocked();
      return;
    }

    if (this.oneShot && this.spent) {
      return;
    }
    // Latched before the actions run: one of them may synchronously reach back into the UI.
    this.spent = true;

    // `{no_visited: true}` keeps a choice off the visited list — it never dims, for options meant
    // to be picked again and again (a stroke-the-statues sequence puzzle).
    if (this.id && !this.params.no_visited) {
      Game.getInstance().dungeonSystem.usedDungeonData.value.addVisitedChoice(this.id);
    }
    if (this.resumeSceneId) {
      Game.getInstance().dungeonSystem.noteBranchResume(this.resumeSceneId);
    }

    // Logged before the actions run: a choice that moves the story plays the next paragraph inside
    // resolveActions, and that paragraph logs itself, so a later log line lands after it.
    if (this.name || this.nameKey) {
      // Same proxy hazard as isChoiceAvailable: the views call do() on the reactive proxy, where
      // nameComputed is already unwrapped to the resolved string and `.value` is undefined.
      const label = typeof this.nameComputed === 'string'
        ? this.nameComputed
        : this.nameComputed?.value;
      Game.getInstance().dungeonSystem.addLog(label || this.name, true);
      if (devLogOn) devLogChoice(this.id, label || this.name);
    }

    // Before the actions: they may play the next paragraph, which replaces the menu the pick came from.
    Game.getInstance().scenePointSystem.onChoicePicked(this);

    // A held-back flow (flow_advance_before) moved nothing, so a one-shot continue stays live.
    if (!Game.getInstance().logicSystem.resolveActions(this.params)) {
      this.spent = false;
    }
  }

  public setParams(params: Record<string, any> | undefined) {
    this.params = params || {};
  }





}