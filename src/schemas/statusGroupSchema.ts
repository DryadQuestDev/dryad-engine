import { Schema, SchemaToType } from '../utility/schema';

/**
 * A mutual-exclusion group of statuses. Every status picks at most one group through its
 * `group_id` field; applying a status removes any other status of the same group first, so
 * ranked variants replace each other. The group's name is shown on the status card.
 */
export const StatusGroupSchema = {
    uid: { type: 'uid', required: true, tooltip: 'Unique identifier for the status group.' },
    id: { type: 'string', required: true, tooltip: 'Group ID. Statuses reference it through their group_id field.' },
    name: { type: 'string', tooltip: 'Group name shown on the status card, e.g. "Well Fed".' },
    description: { type: 'textarea', tooltip: 'What belongs in this group (inside Editor).' },
    tags: { type: 'string[]', tooltip: 'Used for categorizing and filtering.' },
} as const satisfies Schema;

export type StatusGroupObject = SchemaToType<typeof StatusGroupSchema>;
