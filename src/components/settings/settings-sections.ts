import {
  Coins,
  History,
  CreditCard,
  FileText,
  Inbox,
  KeyRound,
  LayoutGrid,
  MessagesSquare,
  Palette,
  PlugZap,
  RadioTower,
  Shield,
  Sparkles,
  Tags,
  User,
  UsersRound,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * Settings information architecture for the redesigned page.
 *
 * The flat tab strip became a grouped left rail with a new Overview
 * landing. The URL query param stays `?tab=` (deep-linkable, and it
 * keeps the existing links in sidebar.tsx / header.tsx working) — we
 * just map the old values onto the new sections.
 */
export const SETTINGS_SECTIONS = [
  'overview',
  'profile',
  'security',
  'appearance',
  'channels',
  'whatsapp',
  'social',
  'templates',
  'quick-replies',
  'inbox',
  'fields',
  'deals',
  'members',
  'billing',
  'claude',
  'api',
  'activity',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_SECTION: SettingsSection = 'overview';

/** Rail grouping. `adminOnly` items are hidden for non-admins. */
export interface SectionMeta {
  id: SettingsSection;
  label: string;
  icon: LucideIcon;
  group: 'top' | 'account' | 'channels' | 'chat' | 'workspace';
  /** Reached from another section; the rail highlights that one instead. */
  parent?: SettingsSection;
  /** Only for the people who run this install; clients never see it. */
  platformOnly?: boolean;
}

export const SECTION_META: Record<SettingsSection, SectionMeta> = {
  overview: { id: 'overview', label: 'Overview', icon: LayoutGrid, group: 'top' },
  profile: { id: 'profile', label: 'Your profile', icon: User, group: 'account' },
  security: { id: 'security', label: 'Login & security', icon: Shield, group: 'account' },
  appearance: { id: 'appearance', label: 'Appearance', icon: Palette, group: 'account' },
  channels: { id: 'channels', label: 'Manage channels', icon: RadioTower, group: 'channels' },
  whatsapp: { id: 'whatsapp', label: 'WhatsApp', icon: PlugZap, group: 'channels', parent: 'channels' },
  social: { id: 'social', label: 'Facebook & Instagram', icon: MessagesSquare, group: 'channels', parent: 'channels' },
  templates: { id: 'templates', label: 'Templates', icon: FileText, group: 'channels' },
  'quick-replies': { id: 'quick-replies', label: 'Quick replies', icon: Zap, group: 'chat' },
  inbox: { id: 'inbox', label: 'Inbox', icon: Inbox, group: 'chat' },
  fields: { id: 'fields', label: 'Fields & tags', icon: Tags, group: 'chat' },
  deals: { id: 'deals', label: 'Deals & currency', icon: Coins, group: 'workspace' },
  members: { id: 'members', label: 'Team members', icon: UsersRound, group: 'workspace' },
  billing: { id: 'billing', label: 'Plan & billing', icon: CreditCard, group: 'workspace' },
  claude: { id: 'claude', label: 'Connect to Claude', icon: Sparkles, group: 'workspace', platformOnly: true },
  api: { id: 'api', label: 'API keys', icon: KeyRound, group: 'workspace' },
  activity: { id: 'activity', label: 'Activity log', icon: History, group: 'workspace' },
};

export const RAIL_GROUPS: { label: string | null; group: SectionMeta['group'] }[] = [
  { label: 'Account', group: 'account' },
  { label: 'Channels', group: 'channels' },
  { label: 'Chat', group: 'chat' },
  { label: 'Workspace', group: 'workspace' },
];

function isSection(value: string | null): value is SettingsSection {
  return !!value && (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

/**
 * Resolve a raw `?tab=` value to a section. Legacy tabs from the old
 * flat layout collapse onto their new home (Tags + Custom fields → the
 * merged "Fields & tags" section). Anything unknown falls back to the
 * Overview landing.
 */
export function resolveSection(raw: string | null): SettingsSection {
  if (raw === 'tags' || raw === 'custom-fields') return 'fields';
  if (isSection(raw)) return raw;
  return DEFAULT_SECTION;
}
