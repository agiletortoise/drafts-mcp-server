import { executeAppleScript, escapeAppleScriptString, parseAppleScriptList } from './applescript.js';

/**
 * Flag colors, indexed by Drafts' numeric `flag type` value (0-6).
 */
export const FLAG_TYPE_COLORS = ['Orange', 'Red', 'Purple', 'Blue', 'Yellow', 'Green', 'Gray'] as const;

export type FlagColor = typeof FLAG_TYPE_COLORS[number];

/** Default flag type used by Drafts (Orange) */
export const DEFAULT_FLAG_TYPE = 0;

/**
 * Get the color name for a numeric flag type. Unknown values fall back to the default.
 */
export function flagTypeToColor(flagType: number): FlagColor {
  return FLAG_TYPE_COLORS[flagType] ?? FLAG_TYPE_COLORS[DEFAULT_FLAG_TYPE];
}

/**
 * Resolve a flag type given as a number (0-6), a numeric string ("3"), or a color name
 * (case-insensitive, "grey" accepted). Throws on anything else.
 */
export function resolveFlagType(value: number | string): number {
  if (typeof value === 'number') {
    if (Number.isInteger(value) && value >= 0 && value < FLAG_TYPE_COLORS.length) {
      return value;
    }
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      return resolveFlagType(parseInt(trimmed, 10));
    }
    const normalized = trimmed.toLowerCase() === 'grey' ? 'gray' : trimmed.toLowerCase();
    const idx = FLAG_TYPE_COLORS.findIndex(c => c.toLowerCase() === normalized);
    if (idx !== -1) {
      return idx;
    }
  }
  const options = FLAG_TYPE_COLORS.map((c, i) => `${i}=${c}`).join(', ');
  throw new Error(`Invalid flag type "${value}". Use a number 0-6 or a color name (${options}).`);
}

export interface Workspace {
  name: string;
  uuid?: string;
}

export interface DraftSummary {
  id: string;
  title: string;
  flagged: boolean;
  /** Numeric flag type (0-6) */
  flagType: number;
  /** Color name for flagType, as shown in the Drafts UI */
  flagColor: FlagColor;
  folder: 'inbox' | 'archive' | 'trash';
  tags: string[];
  /** Comma-separated string of tag names */
  tagNames: string;
  /** ISO 8601 date string */
  creationDate: string;
  /** ISO 8601 date string */
  modificationDate: string;
  permalink: string;
}

export interface Draft extends DraftSummary {
  content: string;
  /** Query tag names string */
  queryTagNames: string;
  /** ISO 8601 date string */
  accessDate: string;
  creationLatitude: number;
  creationLongitude: number;
  modificationLatitude: number;
  modificationLongitude: number;
}

export interface Action {
  name: string;
  uuid?: string;
}

export interface Tag {
  name: string;
  drafts?: DraftSummary[];
}

export interface DraftFilter {
  query?: string;
  folder?: 'inbox' | 'archive' | 'trash';
  tag?: string;
  flagged?: boolean;
  createdAfter?: string;
  createdBefore?: string;
  modifiedAfter?: string;
  modifiedBefore?: string;
}

/**
 * List all workspaces in Drafts
 */
export async function listWorkspaces(): Promise<Workspace[]> {
  const script = `
    tell application "Drafts"
      set workspaceList to {}
      repeat with w in workspaces
        set end of workspaceList to name of w
      end repeat
      return workspaceList
    end tell
  `;

  const result = await executeAppleScript(script);
  const names = parseAppleScriptList(result);

  return names.map(name => ({ name }));
}

/**
 * Get the current workspace
 */
export async function getCurrentWorkspace(): Promise<Workspace> {
  const script = `
    tell application "Drafts"
      set w to current workspace
      return name of w
    end tell
  `;

  const result = await executeAppleScript(script);
  return { name: result };
}

/**
 * Get the current draft
 */
export async function getCurrentDraft(): Promise<Draft | null> {
  const script = `
    ${formatDateToISOScript}
    tell application "Drafts"
      try
        set theDraft to current draft
        set props to "ID:" & id of theDraft
        set props to props & "<<SEP>>TITLE:" & title of theDraft
        set props to props & "<<SEP>>CONTENT:" & content of theDraft
        set props to props & "<<SEP>>FLAGGED:" & flagged of theDraft
        set props to props & "<<SEP>>FLAG_TYPE:" & (flag type of theDraft)
        set props to props & "<<SEP>>FOLDER:" & folder of theDraft
        set props to props & "<<SEP>>TAGS:" & ((tag list of theDraft) as string)
        set props to props & "<<SEP>>TAG_NAMES:" & tag names of theDraft
        set props to props & "<<SEP>>QUERY_TAG_NAMES:" & query tag names of theDraft
        set props to props & "<<SEP>>CREATED:" & my formatDateToISO(creation date of theDraft)
        set props to props & "<<SEP>>MODIFIED:" & my formatDateToISO(modification date of theDraft)
        set props to props & "<<SEP>>ACCESSED:" & my formatDateToISO(access date of theDraft)
        set props to props & "<<SEP>>PERMALINK:" & permalink of theDraft
        set props to props & "<<SEP>>CREATION_LAT:" & creation latitude of theDraft
        set props to props & "<<SEP>>CREATION_LON:" & creation longitude of theDraft
        set props to props & "<<SEP>>MODIFICATION_LAT:" & modification latitude of theDraft
        set props to props & "<<SEP>>MODIFICATION_LON:" & modification longitude of theDraft
        return props
      on error errMsg
        return "NOT_FOUND:" & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);

  if (result.startsWith('NOT_FOUND:')) {
    return null;
  }

  return parseSingleDraft(result);
}

/**
 * Get drafts from a specific workspace
 */
export async function getWorkspaceDrafts(
  workspaceName: string,
  folder?: 'inbox' | 'archive' | 'trash'
): Promise<DraftSummary[]> {
  const escapedWorkspace = escapeAppleScriptString(workspaceName);

  const script = `
    ${formatDateToISOScript}
    tell application "Drafts"
      set targetWorkspace to workspace "${escapedWorkspace}"

      ${folder
        ? `set matchingDrafts to every draft of targetWorkspace whose folder is ${folder}`
        : `set matchingDrafts to every draft of targetWorkspace`
      }

      set results to ""
      repeat with d in matchingDrafts
        set theDraft to contents of d
        ${summaryPropsScript}
        set results to results & props & "<<END>>"
      end repeat

      return results
    end tell
  `;

  const result = await executeAppleScript(script);
  return parseSummaryList(result);
}

/**
 * AppleScript helper function to format a date as ISO 8601 (locale-independent)
 */
const formatDateToISOScript = `
on formatDateToISO(theDate)
  set y to year of theDate
  set m to month of theDate as integer
  set d to day of theDate
  set h to hours of theDate
  set min to minutes of theDate
  set s to seconds of theDate

  set mStr to text -2 thru -1 of ("0" & m)
  set dStr to text -2 thru -1 of ("0" & d)
  set hStr to text -2 thru -1 of ("0" & h)
  set minStr to text -2 thru -1 of ("0" & min)
  set sStr to text -2 thru -1 of ("0" & s)

  return (y as string) & "-" & mStr & "-" & dStr & "T" & hStr & ":" & minStr & ":" & sStr & "Z"
end formatDateToISO
`;

/**
 * AppleScript snippet to collect summary properties (no content, no geo coordinates).
 * Assumes `theDraft` is already set in the calling scope.
 */
const summaryPropsScript = `set props to "ID:" & id of theDraft
        set props to props & "<<SEP>>TITLE:" & title of theDraft
        set props to props & "<<SEP>>FLAGGED:" & flagged of theDraft
        set props to props & "<<SEP>>FLAG_TYPE:" & (flag type of theDraft)
        set props to props & "<<SEP>>FOLDER:" & folder of theDraft
        set props to props & "<<SEP>>TAGS:" & ((tag list of theDraft) as string)
        set props to props & "<<SEP>>TAG_NAMES:" & tag names of theDraft
        set props to props & "<<SEP>>CREATED:" & my formatDateToISO(creation date of theDraft)
        set props to props & "<<SEP>>MODIFIED:" & my formatDateToISO(modification date of theDraft)
        set props to props & "<<SEP>>PERMALINK:" & permalink of theDraft`;

/**
 * Generate AppleScript code to create a date from ISO string (locale-independent)
 * Returns AppleScript code that constructs a date object programmatically
 */
function isoDateToAppleScriptDate(isoDate: string, varName: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  return `set ${varName} to current date
set year of ${varName} to ${year}
set month of ${varName} to ${month}
set day of ${varName} to ${day}
set hours of ${varName} to 0
set minutes of ${varName} to 0
set seconds of ${varName} to 0`;
}

/**
 * Get drafts with flexible filtering
 */
export async function getDrafts(filter: DraftFilter): Promise<DraftSummary[]> {
  const conditions: string[] = [];
  const dateSetup: string[] = [];

  if (filter.query) {
    const escapedQuery = escapeAppleScriptString(filter.query);
    conditions.push(`content contains "${escapedQuery}"`);
  }

  if (filter.folder) {
    conditions.push(`folder is ${filter.folder}`);
  }

  if (filter.tag) {
    const escapedTag = escapeAppleScriptString(filter.tag);
    conditions.push(`query tag names contains "#${escapedTag}#"`);
  }

  if (filter.flagged !== undefined) {
    conditions.push(`flagged is ${filter.flagged}`);
  }

  if (filter.createdAfter) {
    dateSetup.push(isoDateToAppleScriptDate(filter.createdAfter, 'createdAfterDate'));
    conditions.push(`creation date > createdAfterDate`);
  }

  if (filter.createdBefore) {
    dateSetup.push(isoDateToAppleScriptDate(filter.createdBefore, 'createdBeforeDate'));
    conditions.push(`creation date < createdBeforeDate`);
  }

  if (filter.modifiedAfter) {
    dateSetup.push(isoDateToAppleScriptDate(filter.modifiedAfter, 'modifiedAfterDate'));
    conditions.push(`modification date > modifiedAfterDate`);
  }

  if (filter.modifiedBefore) {
    dateSetup.push(isoDateToAppleScriptDate(filter.modifiedBefore, 'modifiedBeforeDate'));
    conditions.push(`modification date < modifiedBeforeDate`);
  }

  const whereClause = conditions.length > 0
    ? `whose ${conditions.join(' and ')}`
    : '';

  const script = `
    ${formatDateToISOScript}
    tell application "Drafts"
      ${dateSetup.join('\n      ')}
      set matchingDrafts to every draft ${whereClause}

      set results to ""
      repeat with d in matchingDrafts
        set theDraft to contents of d
        ${summaryPropsScript}
        set results to results & props & "<<END>>"
      end repeat

      return results
    end tell
  `;

  const result = await executeAppleScript(script);
  return parseSummaryList(result);
}

/**
 * Create a new draft
 */
export async function createDraft(
  content: string,
  tags?: string[],
  flagged?: boolean,
  flagType?: number | string
): Promise<string> {
  const resolvedFlagType = flagType !== undefined ? resolveFlagType(flagType) : undefined;
  // Setting a flag type implies the draft should be flagged
  const shouldFlag = flagged === true || resolvedFlagType !== undefined;
  const escapedContent = escapeAppleScriptString(content);
  const tagList = tags && tags.length > 0 
    ? `{${tags.map(t => `"${escapeAppleScriptString(t)}"`).join(', ')}}` 
    : '{}';

  const script = `
    tell application "Drafts"
      set newDraft to make new draft with properties {content:"${escapedContent}"}
      ${tags && tags.length > 0 ? `set tag list of newDraft to ${tagList}` : ''}
      ${shouldFlag ? `set flagged of newDraft to true` : ''}
      ${resolvedFlagType !== undefined ? `set flag type of newDraft to ${resolvedFlagType}` : ''}
      set theUUID to id of newDraft
      return theUUID
    end tell
  `;

  return await executeAppleScript(script);
}

/**
 * Get a specific draft by UUID
 */
export async function getDraft(uuid: string): Promise<Draft | null> {
  const escapedUuid = escapeAppleScriptString(uuid);

  const script = `
    ${formatDateToISOScript}
    tell application "Drafts"
      try
        set theDraft to draft id "${escapedUuid}"
        set props to "ID:" & id of theDraft
        set props to props & "<<SEP>>TITLE:" & title of theDraft
        set props to props & "<<SEP>>CONTENT:" & content of theDraft
        set props to props & "<<SEP>>FLAGGED:" & flagged of theDraft
        set props to props & "<<SEP>>FLAG_TYPE:" & (flag type of theDraft)
        set props to props & "<<SEP>>FOLDER:" & folder of theDraft
        set props to props & "<<SEP>>TAGS:" & ((tag list of theDraft) as string)
        set props to props & "<<SEP>>TAG_NAMES:" & tag names of theDraft
        set props to props & "<<SEP>>QUERY_TAG_NAMES:" & query tag names of theDraft
        set props to props & "<<SEP>>CREATED:" & my formatDateToISO(creation date of theDraft)
        set props to props & "<<SEP>>MODIFIED:" & my formatDateToISO(modification date of theDraft)
        set props to props & "<<SEP>>ACCESSED:" & my formatDateToISO(access date of theDraft)
        set props to props & "<<SEP>>PERMALINK:" & permalink of theDraft
        set props to props & "<<SEP>>CREATION_LAT:" & creation latitude of theDraft
        set props to props & "<<SEP>>CREATION_LON:" & creation longitude of theDraft
        set props to props & "<<SEP>>MODIFICATION_LAT:" & modification latitude of theDraft
        set props to props & "<<SEP>>MODIFICATION_LON:" & modification longitude of theDraft
        return props
      on error errMsg
        return "NOT_FOUND:" & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);

  if (result.startsWith('NOT_FOUND:')) {
    console.error('getDraft error:', result);
    return null;
  }

  return parseSingleDraft(result);
}

/**
 * Update a draft's content
 */
export async function updateDraft(uuid: string, content: string): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);
  const escapedContent = escapeAppleScriptString(content);

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        set content of targetDraft to "${escapedContent}"
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Add tags to a draft
 */
export async function addTagsToDraft(uuid: string, tags: string[]): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);
  const tagList = `{${tags.map(t => `"${escapeAppleScriptString(t)}"`).join(', ')}}`;

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        set currentTags to tag list of targetDraft
        set tag list of targetDraft to currentTags & ${tagList}
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Remove tags from a draft
 */
export async function removeTagsFromDraft(uuid: string, tags: string[]): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);
  const tagsToRemove = tags.map(t => `"${escapeAppleScriptString(t)}"`).join(', ');

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        set tagsToRemove to {${tagsToRemove}}
        set currentTags to tag list of targetDraft
        set newTags to {}
        repeat with t in currentTags
          set tagName to contents of t
          if tagsToRemove does not contain tagName then
            set end of newTags to tagName
          end if
        end repeat
        set tag list of targetDraft to newTags
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Run an action on a draft
 */
export async function runAction(
  draftUuid: string,
  actionName: string
): Promise<boolean> {
  const escapedDraftUuid = escapeAppleScriptString(draftUuid);
  const escapedActionName = escapeAppleScriptString(actionName);

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedDraftUuid}"
        set targetAction to action "${escapedActionName}"
        perform action targetAction on draft targetDraft
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * List available actions
 */
export async function listActions(): Promise<Action[]> {
  const script = `
    tell application "Drafts"
      set actionList to {}
      repeat with a in actions
        set end of actionList to name of a
      end repeat
      return actionList
    end tell
  `;

  const result = await executeAppleScript(script);
  const names = parseAppleScriptList(result);

  return names.map(name => ({ name }));
}

/**
 * List all tags
 */
export async function listTags(): Promise<Tag[]> {
  const script = `
    tell application "Drafts"
      set tagList to {}
      repeat with t in tags
        set end of tagList to name of t
      end repeat
      return tagList
    end tell
  `;

  const result = await executeAppleScript(script);
  const names = parseAppleScriptList(result);

  return names.map(name => ({ name }));
}

/**
 * Get a tag with its drafts
 */
export async function getTag(tagName: string): Promise<Tag> {
  const escapedTagName = escapeAppleScriptString(tagName);

  const script = `
    ${formatDateToISOScript}
    tell application "Drafts"
      set t to tag "${escapedTagName}"
      set draftList to drafts of t
      set results to ""
      repeat with d in draftList
        set theDraft to contents of d
        ${summaryPropsScript}
        set results to results & props & "<<END>>"
      end repeat
      return results
    end tell
  `;

  const result = await executeAppleScript(script);
  const draftSummaries = parseSummaryList(result);

  return { name: tagName, drafts: draftSummaries };
}

/**
 * Search for drafts
 */
export async function searchDrafts(query: string): Promise<DraftSummary[]> {
  const escapedQuery = escapeAppleScriptString(query);

  const script = `
    ${formatDateToISOScript}
    tell application "Drafts"
      set searchResults to every draft whose content contains "${escapedQuery}"
      set results to ""
      repeat with d in searchResults
        set theDraft to contents of d
        ${summaryPropsScript}
        set results to results & props & "<<END>>"
      end repeat
      return results
    end tell
  `;

  const result = await executeAppleScript(script);
  return parseSummaryList(result);
}

/**
 * Flag or unflag a draft, optionally changing its flag type (color).
 * The flag type is stored independently of the flagged state, so it can be
 * set while unflagging too (it will apply the next time the draft is flagged).
 */
export async function setDraftFlagged(
  uuid: string,
  flagged: boolean,
  flagType?: number | string
): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);
  const resolvedFlagType = flagType !== undefined ? resolveFlagType(flagType) : undefined;

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        ${resolvedFlagType !== undefined ? `set flag type of targetDraft to ${resolvedFlagType}` : ''}
        set flagged of targetDraft to ${flagged}
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Archive a draft
 */
export async function archiveDraft(uuid: string): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        set folder of targetDraft to archive
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Move a draft to inbox
 */
export async function inboxDraft(uuid: string): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        set folder of targetDraft to inbox
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Trash a draft
 */
export async function trashDraft(uuid: string): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);

  const script = `
    tell application "Drafts"
      try
        set targetDraft to draft id "${escapedUuid}"
        set folder of targetDraft to trash
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Open a draft in the Drafts editor
 */
export async function openDraft(uuid: string): Promise<boolean> {
  const escapedUuid = escapeAppleScriptString(uuid);

  const script = `
    tell application "Drafts"
      try
        activate
        set targetDraft to draft id "${escapedUuid}"
        open targetDraft
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

/**
 * Open a workspace by name in Drafts
 */
export async function openWorkspace(name: string): Promise<boolean> {
  const escapedName = escapeAppleScriptString(name);

  const script = `
    tell application "Drafts"
      try
        activate
        open workspace "${escapedName}"
        return "SUCCESS"
      on error errMsg
        return "ERROR: " & errMsg
      end try
    end tell
  `;

  const result = await executeAppleScript(script);
  return result === 'SUCCESS';
}

// Helper functions for parsing AppleScript output

/**
 * Parse date string from AppleScript (already in ISO 8601 format from formatDateToISO)
 */
function parseAppleScriptDate(dateStr: string): string {
  // Dates are now returned in ISO format from AppleScript: "2025-11-10T07:56:32Z"
  return dateStr;
}

function parseFlagTypeProps(raw: string | undefined): { flagType: number; flagColor: FlagColor } {
  const parsed = parseInt(raw ?? '', 10);
  const flagType = Number.isInteger(parsed) && parsed >= 0 && parsed < FLAG_TYPE_COLORS.length
    ? parsed
    : DEFAULT_FLAG_TYPE;
  return { flagType, flagColor: flagTypeToColor(flagType) };
}

function parseSummaryProperties(propsStr: string): DraftSummary {
  const props: Record<string, string> = {};
  const parts = propsStr.split('<<SEP>>');

  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    if (colonIdx !== -1) {
      const key = part.substring(0, colonIdx);
      const value = part.substring(colonIdx + 1);
      props[key] = value;
    }
  }

  return {
    id: props['ID'] || '',
    title: props['TITLE'] || '',
    flagged: props['FLAGGED'] === 'true',
    ...parseFlagTypeProps(props['FLAG_TYPE']),
    folder: (props['FOLDER'] || 'inbox') as 'inbox' | 'archive' | 'trash',
    tags: props['TAGS'] ? props['TAGS'].split(', ').filter(t => t) : [],
    tagNames: props['TAG_NAMES'] || '',
    creationDate: props['CREATED'] ? parseAppleScriptDate(props['CREATED']) : '',
    modificationDate: props['MODIFIED'] ? parseAppleScriptDate(props['MODIFIED']) : '',
    permalink: props['PERMALINK'] || '',
  };
}

function parseSummaryList(output: string): DraftSummary[] {
  if (!output || output.trim() === '') {
    return [];
  }

  return output.split('<<END>>').filter(e => e.trim() !== '').map(parseSummaryProperties);
}

function parseDraftProperties(propsStr: string): Draft {
  const props: Record<string, string> = {};
  const parts = propsStr.split('<<SEP>>');

  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    if (colonIdx !== -1) {
      const key = part.substring(0, colonIdx);
      const value = part.substring(colonIdx + 1);
      props[key] = value;
    }
  }

  return {
    id: props['ID'] || '',
    title: props['TITLE'] || '',
    content: props['CONTENT'] || '',
    flagged: props['FLAGGED'] === 'true',
    ...parseFlagTypeProps(props['FLAG_TYPE']),
    folder: (props['FOLDER'] || 'inbox') as 'inbox' | 'archive' | 'trash',
    tags: props['TAGS'] ? props['TAGS'].split(', ').filter(t => t) : [],
    tagNames: props['TAG_NAMES'] || '',
    queryTagNames: props['QUERY_TAG_NAMES'] || '',
    creationDate: props['CREATED'] ? parseAppleScriptDate(props['CREATED']) : '',
    modificationDate: props['MODIFIED'] ? parseAppleScriptDate(props['MODIFIED']) : '',
    accessDate: props['ACCESSED'] ? parseAppleScriptDate(props['ACCESSED']) : '',
    permalink: props['PERMALINK'] || '',
    creationLatitude: parseFloat(props['CREATION_LAT']) || 0,
    creationLongitude: parseFloat(props['CREATION_LON']) || 0,
    modificationLatitude: parseFloat(props['MODIFICATION_LAT']) || 0,
    modificationLongitude: parseFloat(props['MODIFICATION_LON']) || 0,
  };
}

function parseDraftsList(output: string): Draft[] {
  const drafts: Draft[] = [];

  if (!output || output.trim() === '') {
    return drafts;
  }

  const entries = output.split('<<END>>').filter(e => e.trim() !== '');

  for (const entry of entries) {
    drafts.push(parseDraftProperties(entry));
  }

  return drafts;
}

function parseSingleDraft(output: string): Draft {
  return parseDraftProperties(output);
}
