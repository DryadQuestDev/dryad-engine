import { computed as vueComputed } from "vue";
import { Dungeon } from "./dungeon";
import { gameLogger } from "../../utils/logger";
import { Game } from "../../../game/game";
import { DungeonLine } from "../../systems/dungeonSystem";
import { DungeonRoom } from "./dungeonRoom";
import { DungeonEncounter } from "./dungeonEncounter";
import { DungeonConfigObject, type DungeonType } from "../../../schemas/dungeonConfigSchema";
import { getImageDimensions } from "../../../utility/functions";
import { DungeonEncounterObject } from "../../../schemas/dungeonEncounterSchema";
import { DungeonEvent } from "./dungeonEvent";
import { DungeonConfigParsed } from "../../../editor/editor";


export class DungeonFabric {
    dungeonLines!: Map<string, DungeonLine>;
    dungeonConfig!: DungeonConfigParsed;



    public createDungeon(dungeonId: string): Dungeon {
        let game = Game.getInstance();

        let dungeon = new Dungeon();

        dungeon.id = dungeonId;

        this.dungeonLines = game.dungeonSystem.dungeonLines.get(dungeon.id)!;
        if (!this.dungeonLines) {
            throw new Error(`Dungeon Lines not found for dungeon ${dungeon.id}`);
        }

        // set dungeon config
        this.dungeonConfig = this.dungeonLines.get('_config_')?.params as DungeonConfigParsed;

        dungeon.dungeon_type = (this.dungeonConfig.dungeon_type as DungeonType) || 'map';
        dungeon.map_zoom = this.dungeonConfig.map_zoom || 2.3;
        dungeon.resident_slots = (this.dungeonConfig.resident_slots || []).map(entry => entry?.slot).filter((slot): slot is string => !!slot);
        dungeon.player_slot = this.dungeonConfig.player_slot || '';
        // Room pictures were measured when the content was parsed: a room is laid out at once.
        for (const [image, size] of Object.entries(this.dungeonConfig.picture_sizes ?? {})) {
            game.dungeonSystem.screenPictureSizes.set(image, size);
        }
        dungeon.image = this.dungeonConfig.image || '';
        dungeon.image_scaling = this.dungeonConfig.image_scaling || 1;

        // Default assets apply to any dungeon type (staged at event start).
        dungeon.default_assets = this.dungeonConfig.default_assets || [];
        dungeon.default_sounds = this.dungeonConfig.default_sounds || [];

        if (this.dungeonConfig.dungeon_type === 'map') {
            dungeon.padding = this.dungeonConfig.padding || 0;
            dungeon.fog_default = this.dungeonConfig.fog_default || 0;
            dungeon.fog_shadow_coef = this.dungeonConfig.fog_shadow_coef || 0;
        } else {
            dungeon.indent = this.dungeonConfig.indent || 0;
            dungeon.fog_default = 0;
            dungeon.fog_shadow_coef = 0;
        }

        dungeon.music = this.dungeonConfig.music || '';
        dungeon.actions = this.dungeonConfig.actions || {};
        dungeon.traits = this.dungeonConfig.traits || {};


        // TODO: move assets load later to when entering Adventure Screen, not when creating a dungeon
        // including map and its dimensions
        // assets load


        this.loadAssets(dungeon); // very important to load assets before showing the map. TODO: fix it later.


        dungeon.rooms = this.createDungeonRooms(dungeonId);
        dungeon.encounters = this.createDungeonEncounters(dungeon);

        this.initDungeonLines(dungeon);

        // Debug: console.log(dungeon.encounters);
        // Debug: console.log(this.dungeonConfig);


        gameLogger.info(`Triggering dungeon_create for: ${dungeon.id}`);
        if (dungeon.actions?.dungeon_create) {
            game.logicSystem.resolveActions(dungeon.actions.dungeon_create);
        }
        game.trigger('dungeon_create', dungeon);
        return dungeon;
    }

    private loadAssets(dungeon: Dungeon) {

        const width = this.dungeonConfig.map_width ?? 0;
        const height = this.dungeonConfig.map_height ?? 0;
        const scale = dungeon.image_scaling;

        dungeon.widthBackground = (width * scale);
        dungeon.heightBackground = (height * scale);

        dungeon.widthBackgroundWithPadding = dungeon.widthBackground + (dungeon.padding) * 2;
        dungeon.heightBackgroundWithPadding = dungeon.heightBackground + (dungeon.padding) * 2;

        if (this.dungeonConfig.fog_image) {
            dungeon.fog_image = this.dungeonConfig.fog_image;
        } else {
            dungeon.fog_image = 'assets/engine_assets/ui/fog.png';
        }

        // load fog image
        //await getImageDimensions(dungeon.fog_image);

        // TODO: load encounters images
    }

    private createDungeonRooms(dungeonId: string): Map<string, DungeonRoom> {
        let game = Game.getInstance();
        //let roomsObjects = await game.coreSystem.fetchArrayFile<DungeonRoomObject>("rooms", dungeonId);
        let roomsObjects = Array.from(game.dungeonSystem.dungeonRooms.get(dungeonId)?.values() || []);
        let rooms: Map<string, DungeonRoom> = new Map();

        for (let roomObject of roomsObjects) {

            // create room
            let room = new DungeonRoom();
            room.id = roomObject.id;
            room.name = roomObject.name || '';
            room.travelTo = (roomObject.travel_to || []).filter(Boolean);
            room.x = roomObject.x ?? 0;
            room.y = roomObject.y ?? 0;
            room.setXY(room.x, room.y, this.dungeonConfig?.padding || 0);
            room.movementEncounter = new DungeonEncounter();
            rooms.set(room.id, room);

            // set fog
            room.setFog(roomObject.fog, this.dungeonConfig?.fog_default || 0, this.dungeonConfig?.fog_shadow_coef || 0, this.dungeonConfig?.padding || 0);
            room.fogMaskShadowNeighbor = roomObject.fog?.neighbor_shadow ?? false;

            // set default assets
            room.defaultAssets = roomObject.default_assets || [];
            room.defaultSounds = roomObject.default_sounds || [];
            room.image = roomObject.image || '';

            // set actions
            room.actions = roomObject.actions || {};

            // lock
            room.key = roomObject.key ?? '';
            room.keyConsume = !!roomObject.key_consume;
        }

        for (let roomObject of roomsObjects) {
            let room = rooms.get(roomObject.id)!;

            // set doors
            if (roomObject.doors) {
                for (let door of roomObject.doors) {
                    let neighborRoom = rooms.get(door)!;
                    //const direction = room.getDirection(neighborRoom);
                    const angle = room.getAngle(neighborRoom);
                    room.neighborsWithDirection.push({ room: neighborRoom, angle: angle });
                    room.neighbors.push(neighborRoom);
                }
            }
        }
        return rooms;
    }


    private createDungeonEncounters(dungeon: Dungeon): Map<string, DungeonEncounter> {
        let game = Game.getInstance();
        let encountersObjects = Array.from(game.dungeonSystem.dungeonEncounters.get(dungeon.id)?.values() || []);
        let encounters: Map<string, DungeonEncounter> = new Map();
        for (let encounterObject of encountersObjects) {
            let encounter = new DungeonEncounter();
            encounter.id = encounterObject.id;
            //console.log("encounterObject.id", encounterObject.id);

            let roomId = encounterObject.id.split('.')[0];

            // A bad id must not kill the whole dungeon — name the culprit and skip it.
            let room: DungeonRoom | null = null;
            try {
                room = dungeon.getRoomById(roomId);
            } catch {
                // fall through to the error below
            }
            if (!room) {
                gameLogger.error(
                    `Encounter "${encounterObject.id}" in dungeon "${dungeon.id}" names room "${roomId}", ` +
                    `which does not exist. Encounter ids must be "room_id.encounter_id" (e.g. "room1.${encounterObject.id.split('.').pop()}"). Skipping it.`,
                );
                continue;
            }
            encounter.room = room;
            encounter.x = encounterObject.x ?? 0;
            encounter.y = encounterObject.y ?? 0;
            encounter.z = encounterObject.z ?? 25;
            encounter.scale = encounterObject.scale ?? 1;
            encounter.rotation = encounterObject.rotation ?? 0;
            encounter.cssClass = encounterObject.css_class ?? '';
            encounter.image = encounterObject.image ?? '';
            encounter.type = encounterObject.type ?? 'encounter';
            // Debug: console.warn(encounterObject.image);


            encounter.polygon = encounterObject.polygon ?? '';

            if (encounterObject.type === 'collectable') {
                let collectItem = encounterObject.collect_item ?? '';
                if (encounterObject.collect_pool) {
                    // Random gather spot: ask listeners (e.g. the experience plugin) for the item.
                    // Must happen before initCollectable, which derives prose/icon/choice from it.
                    const request = { dungeonId: dungeon.id, encounterId: encounter.id, pool: encounterObject.collect_pool, itemId: null as string | null };
                    game.trigger('collectable_resolve', request);
                    if (request.itemId) {
                        collectItem = request.itemId;
                    } else {
                        gameLogger.error(`Collectable "${encounter.id}" in dungeon "${dungeon.id}" asked gather table "${encounterObject.collect_pool}" but no collectable_resolve listener supplied an item — treating it as a plain encounter.`);
                        collectItem = '';
                    }
                }
                if (collectItem) {
                    const quantity = encounterObject.collect_quantity ?? 1;
                    encounter.collectSpec = collectItem + (quantity > 1 ? '#' + quantity : '');
                    encounter.regrowTurns = encounterObject.regrow ?? 0;
                } else if (!encounterObject.collect_pool) {
                    gameLogger.error(`Collectable encounter "${encounterObject.id}" in dungeon "${dungeon.id}" has no collect_item — treating it as a plain encounter.`);
                }
            }

            encounter.init();
            encounters.set(encounter.id, encounter);
        }
        return encounters;
    }

    private initDungeonLines(dungeon: Dungeon) {
        let game = Game.getInstance();
        let dungeonLines = this.dungeonLines;

        let choicesLines: DungeonLine[] = [];
        let encounterOrder: string[] = [];
        for (let [id, line] of dungeonLines) {
            let firstChar = id.charAt(0);
            let params = line.params;
            let parts = id.split(".");
            switch (firstChar) {
                case '#': {
                    // events
                    // a talk event waits for a click on its character, not for the room
                    if (params && (params.if || params.ifOr) && !params.talk) {
                        let roomIds: string[] = [];
                        let repeatable = params.repeat || false;
                        let mainRoom = parts[0].substring(1);
                        roomIds.push(mainRoom);

                        if (params.rooms) {
                            let paramsRooms = params.rooms.split(",").map((x: string) => x.trim());
                            roomIds.push(...paramsRooms);
                        }

                        let event = new DungeonEvent();
                        event.id = line.id;
                        event.repeatable = repeatable;
                        event.object = params;
                        for (let roomId of roomIds) {
                            try {
                                let room = dungeon.getRoomById(roomId);
                                if (room) {
                                    room.events.push(event);
                                }
                            } catch (e) {
                                gameLogger.error(`Error setting event ${event.id} for room ${roomId}: ${e}`);
                            }
                        }
                    }
                } break;
                case '@': {
                    // encounters
                    let encounterId = line.id.substring(1);
                    let encounter: DungeonEncounter | undefined = undefined;
                    let roomId = parts[0].substring(1);

                    // description
                    if (parts[1] === "description") {
                        encounter = new DungeonEncounter();
                        encounter.id = encounterId;
                        try {
                            dungeon.getRoomById(roomId)!.descriptionEncounter = encounter;
                        } catch (e) {
                            gameLogger.warn(`Error setting description room for ${encounterId}: ${e}`);
                        }
                    } else {
                        encounter = dungeon.encounters.get(encounterId);

                        // For text-based dungeons, create encounters on-the-fly from dungeon lines
                        if (!encounter && dungeon.dungeon_type === 'text') {
                            encounter = new DungeonEncounter();
                            encounter.id = encounterId;
                            encounter.room = dungeon.getRoomById(roomId)!;
                            encounter.init();
                            dungeon.encounters.set(encounterId, encounter);
                        }

                        // Collect encounter IDs in dungeonLines order
                        if (encounter && !encounterOrder.includes(encounterId)) {
                            encounterOrder.push(encounterId);
                        }
                    }


                    if (encounter) {
                        encounter.rawContent = line.val;
                        if (params) {
                            // Debug: console.warn("ENCOUNTER PARAMS");
                            // Debug: console.warn(params);
                            let ifClause = game.logicSystem.buildComputed(params);

                            if (params.discover) {
                                encounter.discoverSpec = params.discover;
                                let encounterKey = encounter.id;
                                let dungeonKey = dungeon.id;
                                // Hidden until the party meets the threshold, which latches it
                                // for good. `if` keeps evaluating alongside, so the encounter can
                                // still hide again for other reasons (defeated, quest done…) —
                                // it just never re-hides because the stat that revealed it dropped.
                                encounter.isVisible = vueComputed(
                                    () => game.dungeonSystem.isEncounterDiscovered(encounterKey, dungeonKey) && ifClause.value,
                                );
                            } else {
                                encounter.isVisible = ifClause;
                            }

                            if (params.rooms) {
                                let extraRooms = params.rooms.split(",").map((x: string) => x.trim()).filter(Boolean);
                                encounter.additionalRoomIds.push(...extraRooms);
                            }

                            if (typeof params.title === 'string') {
                                encounter.title = params.title;
                            }
                        }
                    }
                } break;

                case '!': {
                    choicesLines.push(line);
                } break;
            }
        }

        // Rebuild encounters Map in dungeonLines order
        let sortedEncounters = new Map<string, DungeonEncounter>();
        for (let encounterId of encounterOrder) {
            sortedEncounters.set(encounterId, dungeon.encounters.get(encounterId)!);
        }
        // Add any encounters not in dungeonLines (shouldn't happen, but safe)
        for (let [id, encounter] of dungeon.encounters) {
            if (!sortedEncounters.has(id)) {
                sortedEncounters.set(id, encounter);
            }
        }
        dungeon.encounters = sortedEncounters;

        // init !choices
        for (let [id, encounter] of dungeon.encounters) {
            this.initChoices(encounter, choicesLines, dungeon);
        }

        for (let [id, room] of dungeon.rooms) {
            if (!room.descriptionEncounter) {
                // an empty room only leads to others: the player is never in it, so it has nothing to describe
                if (room.travelTo.length) continue;
                gameLogger.error(`Room '${id}' in dungeon '${dungeon.id}' has no entry in content document. Synchronize content in the editor via Dungeons -> Config.`);
                continue;
            }
            this.initChoices(room.descriptionEncounter, choicesLines, dungeon);
        }

        // Collectables last, so the collected-latch wraps whatever visibility an
        // optional @ line built, and the synthesized choice lands after authored ones.
        for (let [, encounter] of dungeon.encounters) {
            this.initCollectable(encounter, dungeon);
        }

    }

    /**
     * Wire a `type: 'collectable'` encounter: hidden while collected, a synthesized
     * Collect choice, and an item-derived description when no @ line authored one.
     */
    private initCollectable(encounter: DungeonEncounter, dungeon: Dungeon) {
        if (!encounter.collectSpec) {
            return;
        }
        let game = Game.getInstance();
        let encounterId = encounter.id;
        let dungeonId = dungeon.id;

        // The latch composes over the @ line's if:/discover: (or the default true).
        let baseVisible = encounter.isVisible;
        encounter.isVisible = vueComputed(() => {
            if (game.dungeonSystem.isEncounterCollected(encounterId, dungeonId)) {
                return false;
            }
            return typeof baseVisible === 'boolean' ? baseVisible : baseVisible?.value ?? true;
        });

        let itemId = encounter.collectSpec.split('#')[0];
        let template = game.itemSystem.itemTemplatesMap.get(itemId);
        if (!template) {
            gameLogger.error(`Collectable "${encounterId}" grants unknown item "${itemId}".`);
        }
        let traits = template?.traits as Record<string, any> | undefined;

        if (!encounter.rawContent && template) {
            // Only the item is recorded: DungeonEncounter words the sentence on read, because the
            // fabric runs once per dungeon enter and would otherwise freeze it in that language.
            encounter.collectDescriptionItemId = itemId;
        } else if (encounter.rawContent && template) {
            // Authored @ lines refer to the granted item via |title| / |description| — these are
            // not registry placeholders, they only exist on collectables. Substitute them here,
            // where the item is known (matters for collect_pool spots, whose item is per-save).
            encounter.rawContent = encounter.rawContent
                .replace(/\|title\|/g, `<b>${game.itemSystem.getItemNameHtml(itemId)}</b>`)
                .replace(/\|description\|/g, String(traits?.description || ''));
        }

        // No sprite assigned (manually or via encounters_default)? Use the item's icon.
        if (!encounter.image && traits?.image) {
            encounter.image = traits.image;
            encounter.usesItemIcon = true;
        }

        // The author may have written their own {collect: ...} choice, for a custom label or a mark.
        let hasCollectChoice = encounter.choices.some(choice => choice.params && choice.params.collect);
        if (!hasCollectChoice) {
            let params: Record<string, any> = {
                collect: { spec: encounter.collectSpec, encounter: encounterId },
            };
            encounter.choices.push(game.logicSystem.createCustomChoice({
                id: `!${encounterId}.collect`,
                nameKey: 'collect',
                params: params,
            }));
        }
    }

    private initChoices(encounter: DungeonEncounter, choicesLines: DungeonLine[], dungeon: Dungeon) {
        if (!encounter) return;
        let game = Game.getInstance();
        let dungeonId = dungeon.id;
        let parts = encounter.id.split(".");
        let pattern = "^!" + parts[0] + "\\." + parts[1] + "\\.";
        // Debug: console.warn(encounter.id);
        // Debug: console.warn(pattern);
        let re = new RegExp(pattern);
        for (let line of choicesLines) {

            if (re.test(line.id)) {
                // Debug: console.warn(line.id);

                // Extract/format the choice name
                let choiceName: string;
                let matchTitle = line.val.match(/__Default__:(.*)/);
                if (matchTitle) {
                    let fName = matchTitle[1].split(".")[0];
                    // An encounters_default id is game-authored, so its label belongs to the game's
                    // locale. Title-casing the id is only a last resort and only ever yields English.
                    const authored = game.getLine(`encounter_default.${fName}`);
                    if (authored && authored !== `[encounter_default.${fName}]`) {
                        choiceName = authored;
                    } else {
                        let partsName = fName.split("_");
                        for (let i = 0; i < partsName.length; i++) {
                            partsName[i] = partsName[i].charAt(0).toUpperCase() + partsName[i].slice(1);
                        }
                        choiceName = partsName.join(" ");
                    }
                } else {
                    choiceName = line.val;
                }

                // Build params object
                let params = line.params ? JSON.parse(JSON.stringify(line.params)) : {};

                // ^pool refs are placement-scoped: redirect the choice's own copy to a unique
                // per-placement inventory id (dungeon.room.encounter.choice). The raw ref stays
                // in dungeonLines; the redirect is also recorded on the dungeon so consumers
                // (e.g. the experience plugin) can instantiate without re-scanning the content.
                // A `title` beside the ref names that placement's inventory ("Shelf", "Drawers"); it is
                // data for the instance, not an action, so it leaves the choice's params.
                const poolTitle = typeof params.title === "string" ? params.title : undefined;
                for (let key of ["loot", "trade"] as const) {
                    let ref = params[key];
                    if (typeof ref === "string" && ref.startsWith("^")) {
                        let instanceId = "^" + dungeonId + "." + line.id.slice(1);
                        params[key] = instanceId;
                        if (!dungeon.pooledInventories.some(entry => entry.id === instanceId)) {
                            dungeon.pooledInventories.push({ id: instanceId, pool: ref.slice(1), type: key, ...(poolTitle ? { title: poolTitle } : {}) });
                        }
                        delete params.title;
                    }
                }

                // add default action
                let eventDelayed = game.logicSystem.getDelayedActions(params);
                if (!Object.keys(eventDelayed).length) {
                    let choiceParts = line.id.split(".");
                    let sceneId = "#" + choiceParts[0].slice(1) + "." + choiceParts[1] + "~" + choiceParts[2] + ".1.1.1";
                    let sceneLine = game.dungeonSystem.getLineByDungeonId(sceneId, dungeonId);
                    if (sceneLine) {
                        params["scene"] = sceneId;
                    }
                }

                // Create choice using createCustomChoice
                let choice = game.logicSystem.createCustomChoice({
                    id: line.id,
                    name: choiceName,
                    params: params
                });

                encounter.choices.push(choice);
            }
        }
    }










}