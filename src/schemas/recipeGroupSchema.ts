import { Schema, SchemaToType } from '../utility/schema';

export const RecipeGroupSchema = {
  uid: { type: 'uid', required: true, tooltip: 'Unique identifier for the recipe group.' },
  id: { type: 'string', required: true, tooltip: 'Group ID used to reference this group from an inventory.' },
  name: { type: 'string', tooltip: 'Group name, e.g. "Cooking" or "Alchemy".' },
  description: { type: 'htmlarea', tooltip: 'What this group of recipes is for.' },
  button_name: { type: 'string', tooltip: 'Label of the craft button at every station that lists this group, e.g. "Brew" or "Cook". Empty = the engine\'s "Craft". A station\'s own `interactive` overrides it.' },
  button_class: { type: 'string', tooltip: 'CSS class on that button, for styling it per group (`.apply-button.brew { … }`). Empty = `craft`.' },
  icon: { type: 'file', fileType: 'image', tooltip: 'Glyph before a {loot} choice that opens a station with this group. Only its shape counts: it is painted in the choice\'s text colour. Empty = the engine\'s hammer.' },
  tags: { type: 'string[]', tooltip: 'Used for categorizing and filtering.' },
} as const satisfies Schema;

export type RecipeGroupObject = SchemaToType<typeof RecipeGroupSchema>;
