import { RSSHUB_TARGETS, type RssHubTarget, type FollowingWithChannels } from "@/lib/db/schema/followings"
import { stripPlatformSuffix } from "@/lib/following/name"
import {
  rsshubCategoryOf,
  rsshubSourceDef,
  splitSourceFields,
  type RsshubSourceCategory,
} from "@/lib/following/rsshub-sources"

export const RSSHUB_FORM_TYPES = RSSHUB_TARGETS

export const CATEGORY_FORM_PREFIX = "cat:"

export interface FollowingFormState {
  name: string
  type: string
  source: string
  channelIds: string[]
  notify: boolean
  includePrerelease: boolean
  digestEnabled: boolean
}

export function isRsshubFormType(type: string): boolean {
  return (RSSHUB_FORM_TYPES as readonly string[]).includes(type)
}

export function formTypeValue(type: string): string {
  const category = rsshubCategoryOf(type as RssHubTarget)
  return category ? `${CATEGORY_FORM_PREFIX}${category}` : type
}

export function defaultFieldValues(target: RssHubTarget): string[] {
  const def = rsshubSourceDef(target)
  return (def?.fields ?? []).map((f) => f.options?.[0]?.value ?? "")
}

export function emptyFollowingForm(): FollowingFormState {
  return { name: "", type: "github", source: "", channelIds: [], notify: true, includePrerelease: false, digestEnabled: false }
}

export interface FollowingFormSeed {
  form: FollowingFormState
  category: RsshubSourceCategory | ""
  fieldValues: string[]
  nameSeed: string
}

export function followingFormFromRow(f: FollowingWithChannels): FollowingFormSeed {
  const displayName = stripPlatformSuffix(f.name)
  const target = f.type === "rsshub" ? (f.rsshubTarget ?? "telegram") : null
  const def = target ? rsshubSourceDef(target as RssHubTarget) : undefined
  return {
    form: {
      name: displayName,
      type: target ?? f.type,
      source: f.sourceLabel,
      channelIds: (f.channels ?? []).map((c) => c.id),
      notify: f.notify,
      includePrerelease: f.includePrerelease,
      digestEnabled: f.digestEnabled,
    },
    category: def ? def.category : "",
    fieldValues: def ? splitSourceFields(def, f.sourceLabel) : [],
    nameSeed: displayName,
  }
}

export function createFollowingSeed(): FollowingFormSeed {
  return { form: emptyFollowingForm(), category: "", fieldValues: [], nameSeed: "" }
}
