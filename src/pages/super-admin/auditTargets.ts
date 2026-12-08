import { useQuery } from '@tanstack/react-query';
import type { Person } from '../../models/domain';
import type { MonitoringRecord } from '../../services/api/monitoring';
import { accountsApi } from '../../services/api/accounts';
import { organizationsApi } from '../../services/api/organizations';
import { configurationsApi } from '../../services/api/configurations';
import { packagesApi } from '../../services/api/packages';
import { linksApi } from '../../services/api/links';
import { configName } from '../../constants/configLabels';

type Resolver = (actor: Person, id: string, signal?: AbortSignal) => Promise<string>;

// Audit rows only carry the table and the record id. These read the record's name so the log says
// "Tài khoản · Nguyễn Văn A" instead of just "Tài khoản". Tables without a readable name (face
// photos, emergency contacts…) stay as their type.
const resolvers: Record<string, Resolver> = {
  users: async (actor, id, signal) => (await accountsApi.detail(actor, id, signal)).fullName,
  organizations: async (actor, id, signal) =>
    (await organizationsApi.detail(actor, id, signal)).name,
  system_configurations: async (actor, id, signal) =>
    configName((await configurationsApi.detail(actor, id, signal)).configKey),
  license_packages: async (actor, id, signal) => (await packagesApi.detail(actor, id, signal)).name,
  caregiver_links: async (actor, id, signal) => {
    const link = await linksApi.detail(actor, id, signal);
    return `${link.caregiverFullName} → ${link.viuFullName}`;
  },
};
const keyOf = (row: MonitoringRecord) => `${row.targetTable}:${row.targetRecordId}`;

/** Names of the records the audit rows on screen point to; a missing record keeps no name. */
export function useAuditTargetNames(actor: Person, rows: MonitoringRecord[], enabled: boolean) {
  const wanted = [
    ...new Set(
      rows.filter((row) => row.targetRecordId && resolvers[String(row.targetTable)]).map(keyOf),
    ),
  ].sort();
  const names = useQuery({
    queryKey: ['audit-target-names', actor.id, wanted],
    queryFn: async ({ signal }) => {
      const found = await Promise.allSettled(
        wanted.map(async (key) => {
          const [table, id] = key.split(':');
          return [key, await resolvers[table](actor, id, signal)] as const;
        }),
      );
      return new Map(
        found.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
      );
    },
    enabled: enabled && wanted.length > 0,
    staleTime: 5 * 60000,
    retry: false,
  });
  return (row: MonitoringRecord) => names.data?.get(keyOf(row)) ?? '';
}
