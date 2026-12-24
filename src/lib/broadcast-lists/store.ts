import type { SupabaseClient } from '@supabase/supabase-js';

import { isUniqueViolation, normalizeKey } from '@/lib/contacts/dedupe';
import {
  assignImportedContactTags,
  resolveImportTagIds,
} from '@/lib/contacts/resolve-import-tags';
import { chunk, fetchAllInChunks, fetchAllPages } from '@/lib/supabase/paged-query';
import type { BroadcastList, Contact } from '@/types';
import { listNameKey, type ImportRow } from './import-sheet';

const WRITE_CHUNK = 200;

type ListRow = Omit<BroadcastList, 'member_count'> & {
  broadcast_list_members: { count: number }[];
};

export async function fetchBroadcastLists(
  db: SupabaseClient,
): Promise<BroadcastList[]> {
  const rows = await fetchAllPages<ListRow>((from, to) =>
    db
      .from('broadcast_lists')
      .select('id, name, created_at, updated_at, broadcast_list_members(count)')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to),
  );
  return rows.map(({ broadcast_list_members, ...list }) => ({
    ...list,
    member_count: broadcast_list_members?.[0]?.count ?? 0,
  }));
}

export class DuplicateListNameError extends Error {}

export async function createBroadcastList(
  db: SupabaseClient,
  input: { accountId: string; userId: string; name: string },
): Promise<BroadcastList> {
  const { data, error } = await db
    .from('broadcast_lists')
    .insert({
      account_id: input.accountId,
      created_by: input.userId,
      name: input.name.trim(),
    })
    .select('id, name, created_at, updated_at')
    .single();
  if (isUniqueViolation(error)) throw new DuplicateListNameError(input.name);
  if (error) throw new Error(error.message);
  return { ...(data as Omit<BroadcastList, 'member_count'>), member_count: 0 };
}

export async function renameBroadcastList(
  db: SupabaseClient,
  id: string,
  name: string,
): Promise<void> {
  const { error } = await db
    .from('broadcast_lists')
    .update({ name: name.trim() })
    .eq('id', id);
  if (isUniqueViolation(error)) throw new DuplicateListNameError(name);
  if (error) throw new Error(error.message);
}

export async function deleteBroadcastList(
  db: SupabaseClient,
  id: string,
): Promise<void> {
  const { error } = await db.from('broadcast_lists').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export type ListMember = Pick<
  Contact,
  'id' | 'name' | 'phone' | 'opted_out_at'
>;

export async function fetchListMembers(
  db: SupabaseClient,
  listId: string,
): Promise<ListMember[]> {
  const rows = await fetchAllPages<{ contact: ListMember | null }>(
    (from, to) =>
      db
        .from('broadcast_list_members')
        .select('contact:contacts(id, name, phone, opted_out_at)')
        .eq('list_id', listId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to) as unknown as PromiseLike<{
        data: { contact: ListMember | null }[] | null;
        error: { message: string } | null;
      }>,
  );
  return rows.flatMap((row) => (row.contact ? [row.contact] : []));
}

/** Adds customers to a list. Anyone already on it is left alone. */
export async function addListMembers(
  db: SupabaseClient,
  listId: string,
  contactIds: readonly string[],
): Promise<void> {
  for (const slice of chunk(contactIds, WRITE_CHUNK)) {
    const { error } = await db.from('broadcast_list_members').upsert(
      slice.map((contact_id) => ({ list_id: listId, contact_id })),
      { onConflict: 'list_id,contact_id', ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  }
}

export async function removeListMember(
  db: SupabaseClient,
  listId: string,
  contactId: string,
): Promise<void> {
  const { error } = await db
    .from('broadcast_list_members')
    .delete()
    .eq('list_id', listId)
    .eq('contact_id', contactId);
  if (error) throw new Error(error.message);
}

export interface ImportOutcome {
  /** The lists that received customers, in file order. */
  lists: { id: string; name: string; added: number }[];
  /** Customers that did not exist in the CRM before. */
  created: number;
  /** Customers found by phone number and reused. */
  existing: number;
  /** Tags or custom fields could not all be saved. */
  detailsFailed: boolean;
  /** Tag names skipped because this role can't create tags. */
  skippedTags: string[];
}

async function findByPhone(
  db: SupabaseClient,
  accountId: string,
  keys: readonly string[],
): Promise<Map<string, string>> {
  const rows = await fetchAllInChunks<
    { id: string; phone_normalized: string },
    string
  >(keys, (slice, from, to) =>
    db
      .from('contacts')
      .select('id, phone_normalized')
      .eq('account_id', accountId)
      .in('phone_normalized', slice)
      .order('id')
      .range(from, to),
  );
  return new Map(rows.map((row) => [row.phone_normalized, row.id]));
}

/**
 * Saves imported rows: finds or creates each customer, creates missing
 * lists, puts the customers on them, then adds tags and custom fields.
 *
 * Existing customers keep their name, email and company. An old sheet
 * must not overwrite what the team has corrected since.
 */
export async function importIntoLists(
  db: SupabaseClient,
  input: {
    accountId: string;
    userId: string;
    rows: readonly ImportRow[];
    canCreateTags: boolean;
  },
): Promise<ImportOutcome> {
  const { accountId, userId, rows } = input;
  const keys = rows.map((row) => normalizeKey(row.phone));
  const idByPhone = await findByPhone(db, accountId, keys);
  const existing = idByPhone.size;

  const missing = rows.filter((row) => !idByPhone.has(normalizeKey(row.phone)));
  for (const slice of chunk(missing, WRITE_CHUNK)) {
    const { data, error } = await db
      .from('contacts')
      .insert(
        slice.map((row) => ({
          account_id: accountId,
          user_id: userId,
          phone: row.phone,
          name: row.name ?? null,
          email: row.email ?? null,
          company: row.company ?? null,
        })),
      )
      .select('id, phone');
    if (isUniqueViolation(error)) {
      // One of these wrote in while we were importing. The insert is all
      // or nothing, so save this slice one at a time.
      for (const row of slice) {
        const { error: rowError } = await db.from('contacts').insert({
          account_id: accountId,
          user_id: userId,
          phone: row.phone,
          name: row.name ?? null,
          email: row.email ?? null,
          company: row.company ?? null,
        });
        if (rowError && !isUniqueViolation(rowError)) {
          throw new Error(rowError.message);
        }
      }
      const found = await findByPhone(
        db,
        accountId,
        slice.map((row) => normalizeKey(row.phone)),
      );
      for (const [phone, id] of found) idByPhone.set(phone, id);
      continue;
    }
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { id: string; phone: string }[]) {
      idByPhone.set(normalizeKey(row.phone), row.id);
    }
  }

  // Group the customers by list, keeping the file's order.
  const byList = new Map<string, { name: string; ids: Set<string> }>();
  for (const row of rows) {
    const id = idByPhone.get(normalizeKey(row.phone));
    if (!id) continue;
    for (const name of row.lists) {
      const key = listNameKey(name);
      const group = byList.get(key) ?? { name: name.trim(), ids: new Set() };
      group.ids.add(id);
      byList.set(key, group);
    }
  }
  const known = new Map(
    (await fetchBroadcastLists(db)).map((list) => [listNameKey(list.name), list]),
  );
  const lists: ImportOutcome['lists'] = [];
  for (const [key, group] of byList) {
    const list =
      known.get(key) ??
      (await createBroadcastList(db, { accountId, userId, name: group.name }));
    await addListMembers(db, list.id, [...group.ids]);
    lists.push({ id: list.id, name: list.name, added: group.ids.size });
  }

  // The customers are on their lists by now, so a problem with the extras
  // is reported instead of failing the import.
  let detailsFailed = false;
  let skippedTags: string[] = [];
  try {
    const tagged = rows.flatMap((row) => {
      const contactId = idByPhone.get(normalizeKey(row.phone));
      return contactId && row.tagNames.length > 0
        ? [{ contactId, tagNames: row.tagNames }]
        : [];
    });
    if (tagged.length > 0) {
      const { tagIdByKey, skippedNames } = await resolveImportTagIds(db, {
        accountId,
        userId,
        tagNames: tagged.flatMap((row) => row.tagNames),
        canCreateTags: input.canCreateTags,
      });
      skippedTags = skippedNames;
      await assignImportedContactTags(db, tagged, tagIdByKey);
    }
    const values = rows.flatMap((row) => {
      const contact_id = idByPhone.get(normalizeKey(row.phone));
      return contact_id
        ? Object.entries(row.custom).map(([custom_field_id, value]) => ({
            contact_id,
            custom_field_id,
            value,
          }))
        : [];
    });
    for (const slice of chunk(values, WRITE_CHUNK)) {
      const { error } = await db
        .from('contact_custom_values')
        .upsert(slice, { onConflict: 'contact_id,custom_field_id' });
      if (error) throw new Error(error.message);
    }
  } catch (err) {
    console.error('[broadcast-lists] saving imported details failed:', err);
    detailsFailed = true;
  }

  return {
    lists,
    created: idByPhone.size - existing,
    existing,
    detailsFailed,
    skippedTags,
  };
}
